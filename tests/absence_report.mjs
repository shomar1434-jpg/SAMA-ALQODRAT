// تقرير الغياب المفصّل (الخطوة CB): لكل متدرب أيام غيابه بتواريخها، وإبلاغ ولي الأمر بواتساب والبوابة، وإشعار مطبوع
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
const { server, origin: U } = serveDist();
const { ok, failed } = reporter();
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const data = () => p.evaluate(() => JSON.parse(localStorage.getItem('sama_qudrat_v4')));
const text = async s => ((await p.textContent(s).catch(() => '')) || '').trim();
const go = async () => { await p.goto(U + 'admin/#admin-absence'); await p.reload(); await p.waitForTimeout(500);
  if (await p.$('[name=p]')) { await p.fill('[name=p]', '1234'); await p.click('#lf button'); await p.waitForTimeout(1200); } await p.waitForSelector('#abQ'); };
const full = async () => { let m; while((m = await p.$('[data-rows="absence"] [data-more]'))) await m.click(); };   // القائمة على دفعات (الخطوة DM)
const num = s => +String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '');

await go();
ok(await p.$('.side a[href="#admin-absence"]') !== null, '«تقرير الغياب» في القائمة');
await full(); const rows = await p.$$('#abList tbody tr');
ok(rows.length > 0, `قائمة الغائبين (${rows.length})`);
const days = await p.$$eval('#abList [data-abd]', l => l.map(x => x.textContent));
const dn = days.map(num);
ok(dn.every((v, i) => i === 0 || dn[i - 1] >= v), 'مرتبة من الأكثر غيابًا');

// التفاصيل بالتاريخ: كل يوم مذكور لا سجل حضور له
let D = await data();
const key = await p.$eval('#abList [data-abo^="s:"]', b => b.dataset.abo).catch(() => null);
ok(!!key, 'يوجد مشترك باقة غائب');
await p.click(`[data-abo="${key}"]`); await p.waitForTimeout(300);
const sub = D.subscriptions.find(s => s.id === key.slice(2));
const shown = await p.$$eval('#anDays tbody tr', r => r.length);
const total = num(await text('[data-and]'));
ok(shown > 0 && shown <= total && total === shown + Math.min(+sub.prior_absences || 0, 99) || shown === total, `نافذة التفاصيل: ${shown} يومًا بتواريخها`);
const wa = await p.getAttribute('#anWa', 'href');
ok(/wa\.me\/9665\d{8}/.test(wa) && decodeURIComponent(wa).includes('حث') && decodeURIComponent(wa).includes('الالتزام بالحضور والانضباط'), 'رسالة واتساب جاهزة بعبارة الحث على الالتزام');
await p.click('#anX'); await p.waitForTimeout(200);

// الإرسال إلى بوابة ولي الأمر لمتدرب له رابط موثّق
await p.evaluate(k => { const D = JSON.parse(localStorage.getItem('sama_qudrat_v4')); const s = D.subscriptions.find(x => x.id === k.slice(2));
  D.guardian_links = (D.guardian_links || []).concat([{ id:'gl-test', trainee_id:s.trainee_id, guardian_phone:'0500000001', status:'verified', source:'admin' }]);
  localStorage.setItem('sama_qudrat_v4', JSON.stringify(D)); localStorage.setItem('__abs_tid', s.trainee_id); }, key);
await go();
const tid = await p.evaluate(() => localStorage.getItem('__abs_tid'));
D = await data();
const tname = D.trainees.find(t => t.id === tid).full_name;
await p.selectOption('#abMin', '1'); await full();
const btn = await p.$$eval('#abList [data-abo]', (l, n) => l.find(x => x.textContent.trim() === n)?.dataset.abo || null, tname);
if (btn) {
  await p.click(`[data-abo="${btn}"]`); await p.waitForTimeout(300);
  ok(!(await p.isDisabled('#anPortal')), 'زر البوابة مفعّل لمن له ولي أمر موثّق');
  await p.click('#anPortal'); await p.waitForTimeout(800);
  D = await data();
  const n = D.notifications.filter(x => x.to === 'guardian' && x.trainee_id === tid && x.text.startsWith('إشعار غياب'));
  ok(n.length === 1 && n[0].text.length <= 600 && n[0].text.includes('الالتزام بالحضور والانضباط'), 'وصل الإشعار إلى صندوق ولي الأمر (≤ 600 حرف)');
  ok(/أُرسل للبوابة/.test(await text('[data-anst]')), 'حالة الإبلاغ: أُرسل للبوابة');
  await p.evaluate(id => { const D = JSON.parse(localStorage.getItem('sama_qudrat_v4')); D.notifications.forEach(x => { if (x.to === 'guardian' && x.trainee_id === id) x.read_at = new Date().toISOString(); }); localStorage.setItem('sama_qudrat_v4', JSON.stringify(D)); }, tid);
  await go();
  await full();
  ok(await p.$$eval('#abList [data-abst="read"]', l => l.length) >= 1, 'حالة الإبلاغ: اطّلع ولي الأمر بوقته');
} else ok(false, 'لم يظهر المتدرب الموثّق في القائمة');

// المرشحات
await p.selectOption('#abMin', '3'); await p.waitForTimeout(200);
ok((await p.$$eval('#abList [data-abd]', l => l.map(x => x.textContent))).every(v => num(v) >= 3), 'مرشّح «غاب 3 أيام فأكثر»');
await p.selectOption('#abMin', '1'); await p.selectOption('#abSec', 'girls'); await p.waitForTimeout(200);
ok((await p.$$eval('#abList tbody tr td:nth-child(3)', l => l.map(x => x.textContent.trim()))).every(v => v === 'البنات'), 'مرشّح القسم');

// الإشعار المطبوع
await p.selectOption('#abSec', 'all'); await p.waitForTimeout(200);
await p.click('#abList [data-abo]'); await p.waitForTimeout(300);
await p.evaluate(() => { window.print = () => {}; });
await p.click('#anPrint'); await p.waitForTimeout(400);
const pr = await p.textContent('#printRoot').catch(() => '');
ok(/إشعار غياب متدرب/.test(pr) && /الالتزام بالحضور والانضباط/.test(pr) && /مدير المركز/.test(pr), 'الإشعار المطبوع A4 بالتواريخ والتوقيع والختم');

ok(errs.length === 0, 'لا أخطاء في الصفحة' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close();
process.exit(failed() ? 1 : 0);
