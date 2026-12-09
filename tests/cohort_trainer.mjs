// الخطوة P: الإدارة تسند الدفعة لمدرب مسجّل، فيرى كشفها وحضورها في بوابته، ويظهر اسمه في بوابة المتدرب
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
const { server, origin: U } = serveDist();
const { ok, failed } = reporter();
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const data = () => p.evaluate(() => JSON.parse(localStorage.getItem('sama_qudrat_v4')));
const text = async s => ((await p.textContent(s).catch(() => '')) || '').trim();
const login = async (role, phone) => { await p.goto(U + role + '/'); await p.waitForTimeout(700);
  if (await p.$('#logoutBtn:not([hidden])')) { await p.click('#logoutBtn'); await p.waitForTimeout(400); }
  await p.fill('#pl-phone', phone); await p.click('#plB'); await p.waitForTimeout(300); await p.fill('#pl-code', '1234'); await p.click('#plB'); await p.waitForTimeout(900); };

await p.goto(U); await p.waitForTimeout(800);
let D = await data();
const kid = D.trainees.find(t => t.phone === '0550000003');                       // متدرب برنامج تدريبي تجريبي
// البيانات التجريبية عشوائية: قد يكون للمتدرب تسجيل سابق في دفعة مؤرشفة لا تظهر في «النشطة» ولا يُعدَّل مدربها، فنختار تسجيله في دفعة غير مؤرشفة
const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);   // توقيت الرياض
const liveEnr = d => { const arch = id => { const c = d.cohorts.find(x => x.id === id); return !c || !!c.archived_at || (c.end_date && c.end_date < today); };
  const es = d.enrollments.filter(e => e.trainee_id === kid.id && e.status !== 'ملغى'); return es.find(e => !arch(e.cohort_id)) || es[0]; };
const enr = liveEnr(D), co = D.cohorts.find(c => c.id === enr.cohort_id);
const T = D.teachers.find(t => t.phone === '0501000003');

// مدرب جديد للبرامج فقط (بلا مقررات)، ثم إسناد الدفعة
await p.goto(U + 'admin/#admin-users'); await p.waitForTimeout(900);
if (await p.$('[name=p]')) { await p.fill('[name=p]', '1234'); await p.click('#lf button'); await p.waitForTimeout(1200); }
await p.click('#tAdd'); await p.waitForTimeout(300); await p.check('#tf [name=kind][value=programs]'); await p.fill('#tf-name', 'سلطان فهد علي الدوسري'); await p.fill('#tf-phone', '0501000077'); await p.click('#tfS'); await p.waitForTimeout(800);
D = await data(); const PT = D.teachers.find(t => t.phone === '0501000077');
ok(PT && PT.active !== false && !PT.subjects.length, 'إضافة مدرب برامج بلا مقررات');
await p.goto(U + 'admin/#admin-cohorts'); await p.waitForSelector('[data-ec], [data-cv]', { timeout: 15000 }).catch(() => {});
{ const D2 = await data(); const e2 = liveEnr(D2); if (e2) co.id = e2.cohort_id; }   // المعرّفات كما في الصفحة الآن
// فتح نموذج الدفعة بانتظار العناصر لا بمهلة ثابتة (CI أبطأ)
for (let i = 0; i < 20 && !(await p.$('#cm [name=teacher_id]')); i++) {
  await p.evaluate(id => { const b = document.querySelector(`[data-ec="${id}"]`); if (b) b.click(); else document.querySelector(`[data-cv="${id}"]`)?.click(); }, co.id);
  await p.waitForTimeout(500);
}
if (!(await p.$('#cm [name=teacher_id]'))) console.log('DEBUG cohort', co.id, await p.$$eval('[data-ec],[data-cv]', a => a.map(x => (x.dataset.ec || x.dataset.cv)).slice(0, 12)).catch(() => []), await p.url());
ok(await p.$('#cm [name=teacher_id]'), 'نموذج الدفعة فيه قائمة المدربين المسجلين');
await p.selectOption('#cm [name=teacher_id]', PT.id); await p.waitForTimeout(100);
ok(await p.inputValue('#cm [name=trainer]') === 'سلطان فهد علي الدوسري', 'اختيار المدرب يملأ اسمه في الكشوف');
await p.click('#cm button.pri'); await p.waitForTimeout(900);
D = await data();
ok(D.cohorts.find(c => c.id === co.id).teacher_id === PT.id, 'حفظ ربط المدرب بالدفعة');

// بوابة المدرب: دفعته وكشفها
await login('teacher', '0501000077');
const body = await text('#app');
ok(/الدفعة/.test(body) && body.includes(kid.full_name) && !/كشف اليوم/.test(body), 'مدرب البرامج يرى دفعته وكشفها مباشرة دون تبويبات الباقات');
ok(!body.includes(kid.national_id) && !body.includes(kid.phone), 'الكشف بلا السجل المدني والجوال');
const scope = await p.evaluate(async () => (await window.__SAMA__?.Store?.portalData?.('teacher')) || null).catch(() => null);
ok(!scope || (scope.cohort_trainees.every(t => !t.phone && !t.national_id) && scope.cohorts.length === 1), 'بيانات المدرب محصورة بدفعته وأسماء متدربيها');

// مدرب باقات لا دفعة له: لا يرى تبويب الدفعات
await login('teacher', T.phone);
ok(!(await p.$('[data-tt="cohorts"]')) && await p.$('[data-tt="today"]'), 'مدرب الباقات بلا دفعات لا يرى تبويب الدفعات');

// المتدرب يرى اسم مدربه
await login('student', kid.phone);
ok(/المدرب: سلطان فهد علي الدوسري/.test(await text('#app')), 'المتدرب يرى اسم مدرب دفعته');

ok(!errs.length, 'لا أخطاء في الصفحات' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close();
if (failed()) process.exit(1);
