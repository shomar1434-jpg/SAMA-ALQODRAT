// دليل الاستخدام: زر عائم أسفل يسار الشاشة في الإدارة وبوابتي المدرب والمتدرب، وصفحات الدليل وصورها
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
const { server, origin: U } = serveDist();
const { ok, failed } = reporter();
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const fab = async () => p.evaluate(() => { const a = document.querySelector('#guideFab'); if (!a || a.hidden) return null; const r = a.getBoundingClientRect(); return { href: a.getAttribute('href'), text: a.textContent.trim(), left: r.left, bottom: innerHeight - r.bottom, target: a.target }; });

await p.goto(U); await p.waitForTimeout(800);
ok(!(await fab()), 'لا زر دليل في الصفحة العامة');
await p.goto(U + 'admin/'); await p.waitForTimeout(800);
if (await p.$('[name=p]')) { await p.fill('[name=p]', '1234'); await p.click('#lf button'); await p.waitForTimeout(1200); }
let f = await fab();
ok(f && f.href === null && /دليل الاستخدام/.test(f.text) && f.left < 40 && f.bottom < 40, 'زر دليل الإدارة أسفل يسار الشاشة للمالك (زر لا رابط عام)');
const pub = await p.evaluate(async u => (await fetch(u + 'guide/admin.html')).status, U);
ok(pub === 404, 'دليل المالك ومدير النظام لم يعد صفحة عامة (' + pub + ')');
// المالك: نافذة فيها «فتح الدليل» و«تحديث ملف الدليل»؛ قبل الرفع لا دليل
await p.click('#guideFab'); await p.waitForSelector('#gdOpen');
await p.setInputFiles('#gdFile', { name: 'bad.html', mimeType: 'text/html', buffer: Buffer.from('<!DOCTYPE html><p>دليل المالك ومدير النظام</p><script>alert(1)</script>') });
await p.waitForTimeout(300);
ok(/شيفرة/.test(await p.textContent('#gdMsg')), 'يرفض ملفًا فيه شيفرة');
const GUIDE = '<!DOCTYPE html><html lang="ar"><head><title>دليل المالك ومدير النظام</title></head><body><h1 id="gdh">دليل المالك ومدير النظام</h1></body></html>';
await p.setInputFiles('#gdFile', { name: 'admin.html', mimeType: 'text/html', buffer: Buffer.from(GUIDE) });
await p.waitForTimeout(400);
ok(!(await p.$('#gdOpen')), 'رفع المالك ملف الدليل');
await p.click('#guideFab'); await p.waitForSelector('#gdOpen');
let [pop] = await Promise.all([p.context().waitForEvent('page'), p.click('#gdOpen')]);
await pop.waitForSelector('#gdh', { timeout: 5000 });
ok(/^blob:/.test(pop.url()), 'المالك يفتح الدليل من رابط مؤقت');
await pop.close();
const setRole = async role => { await p.evaluate(r => { const D = JSON.parse(localStorage.getItem('sama_qudrat_v4')); D.admins = D.admins || [{ id: 'demo-admin', email: 'admin@demo.local', name: 'مدير النظام', active: true, pending: false, self: true }]; D.admins.find(a => a.id === 'demo-admin').role = r; localStorage.setItem('sama_qudrat_v4', JSON.stringify(D)); }, role); await p.reload(); await p.waitForTimeout(1000); };
await setRole('full');
ok(await fab(), 'زر الدليل ظاهر لمدير النظام الكامل');
[pop] = await Promise.all([p.context().waitForEvent('page'), p.click('#guideFab')]);
await pop.waitForSelector('#gdh', { timeout: 5000 });
ok(true, 'مدير النظام الكامل يفتح الدليل مباشرة'); await pop.close();
await setRole('staff');
ok(!(await fab()), 'لا زر دليل للمسؤول العادي');
const denied = await p.evaluate(async () => { try { await window.__SAMA__.LocalStore.adminGuide(); return 'opened'; } catch (e) { return e.message; } });
ok(/للمالك ومدير النظام فقط/.test(denied), 'المسؤول العادي لا يقرأ الدليل حتى من الشيفرة (' + denied + ')');
await setRole('owner');
await p.goto(U + 'admin/#display'); await p.waitForTimeout(900);
ok(!(await fab()), 'لا يظهر الزر على شاشة القاعة');
const D = await p.evaluate(() => JSON.parse(localStorage.getItem('sama_qudrat_v4')));
const login = async (role, phone) => { await p.goto(U + role + '/'); await p.waitForTimeout(700); await p.fill('#pl-phone', phone); await p.click('#plB'); await p.waitForTimeout(300); await p.fill('#pl-code', '1234'); await p.click('#plB'); await p.waitForTimeout(900); };
await p.goto(U + 'teacher/'); await p.waitForTimeout(700); f = await fab();
ok(f && f.href === '../guide/trainer.html', 'زر دليل المدرب ظاهر حتى قبل الدخول');
await login('teacher', D.teachers[0].phone); f = await fab();
ok(f && f.href === '../guide/trainer.html', 'زر دليل المدرب بعد الدخول');
await p.goto(U + 'student/'); await p.waitForTimeout(700); f = await fab();
ok(f && f.href === '../guide/trainee.html', 'زر دليل المتدرب');
for (const g of ['trainer', 'trainee']) {
  await p.goto(U + 'guide/' + g + '.html'); await p.waitForLoadState('load');
  await p.evaluate(async () => { for (const i of document.images) { i.loading = 'eager'; } await Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))); });
  const r = await p.evaluate(() => ({ n: document.images.length, broken: [...document.images].filter(i => !i.naturalWidth).map(i => i.src), toc: [...document.querySelectorAll('nav.toc a')].every(a => document.querySelector(a.getAttribute('href'))), back: document.querySelector('.top a').getAttribute('href') }));
  ok(r.n >= 8 && !r.broken.length && r.toc, `دليل ${g}: ${r.n} صورة كلها تعمل والمحتويات مرتبطة` + (r.broken.length ? ' ' + r.broken.join(',') : ''));
  ok(/^\.\.\/(teacher|student)\/$/.test(r.back), `دليل ${g}: رابط العودة إلى المنصة`);
}
ok(!errs.length, 'لا أخطاء' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close();
if (failed()) process.exit(1);
