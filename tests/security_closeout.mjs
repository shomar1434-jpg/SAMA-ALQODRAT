// الخطوة DS: منع التضمين في كل الصفحات، ورفض كلمات المرور المسرّبة، وقفل تخمين كلمة المرور الحالية
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { serveDist, reporter } from './_server.mjs';
import { leaked } from '../src/pw_leak.js';
const { server, origin: U } = serveDist();
const { ok, failed } = reporter();
// (1) المطابقة: لا يخرج من الجهاز إلا أول 5 أحرف من البصمة
const sha = createHash('sha1').update('Password1').digest('hex').toUpperCase(); let asked = '';
const fake = async u => { asked = u; return { ok: true, text: async () => `0000000000000000000000000000000000A:3\r\n${sha.slice(5)}:99\r\n` }; };
ok(await leaked('Password1', fake) === true, 'كلمة مسرّبة تُكتشف');
ok(asked.endsWith('/range/' + sha.slice(0, 5)) && !asked.includes(sha.slice(5)), 'يُرسل أول 5 أحرف من البصمة فقط');
ok(await leaked('Zq8-nakhla-oud-41', fake) === false, 'كلمة غير مسرّبة تمر');
ok(await leaked('x1234567', async () => ({ ok: true, text: async () => createHash('sha1').update('x1234567').digest('hex').toUpperCase().slice(5) + ':0' })) === false, 'صفوف الحشو (العدد 0) لا تُحتسب');
ok(await leaked('Password1', async () => { throw new Error('offline'); }) === false, 'تعطّل الخدمة لا يمنع الحفظ');
// (2) لا صفحة تعمل داخل إطار من موقع آخر
const host = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(`<iframe src="${decodeURIComponent(q.url.slice(2))}" width="900" height="700"></iframe>`); }).listen(0);
const b = await chromium.launch(); const ctx = await b.newContext(); const csp = [];
for (const path of ['', 'admin/', 'student/', 'teacher/', 'guardian/']) {
  const p = await ctx.newPage(); await p.goto(`http://localhost:${host.address().port}/?${encodeURIComponent(U + path)}`);
  const f = p.frames().find(x => x.url().startsWith(U)); await f.waitForSelector('#fgOut', { timeout: 8000 }).catch(() => {});
  ok(await f.evaluate(() => !!document.querySelector('#fgOut') && !document.querySelector('#app')), `الصفحة «/${path}» لا تعمل داخل إطار`);
  await p.close();
  const d = await ctx.newPage(); d.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text()); });
  await d.goto(U + path); await d.waitForTimeout(700); ok(await d.evaluate(() => !!document.querySelector('#app') && !document.querySelector('#fgOut')), `وتعمل مفتوحة مباشرة «/${path}»`);
  await d.close();
}
ok(!csp.length, 'لا مخالفات لسياسة المحتوى: ' + csp.slice(0, 2).join(' | '));
await b.close(); host.close(); server.close();
if (failed()) process.exit(1);
console.log('PASS security_closeout');
