// الخطوة CV (طلب المالك 16 ديسمبر): تصنيف الاشتراك في «تفعيل الأجهزة»، وترتيب المشتركين بالأقرب انتهاءً
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
const { server, origin: U } = serveDist();
const { ok, failed } = reporter();
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
const login = async h => { await p.goto(U + 'admin/#' + h); await p.reload(); await p.waitForTimeout(600);
  if (await p.$('[name=p]')) { await p.fill('[name=p]', '1234'); await p.click('#lf button'); await p.waitForTimeout(1200); } };

// بيانات: اشتراك منتهٍ لمتدرب واحد، وبقية الاشتراكات سارية
await login('admin-access'); await p.waitForSelector('#ac-q');
const ended = await p.evaluate(() => { const D = window.__SAMA__.LocalStore.data;
  const phones = {}; D.trainees.forEach(t => { phones[t.phone] = (phones[t.phone] || 0) + 1; });
  const s = D.subscriptions.find(x => ['pending', 'active'].includes(x.status) && phones[D.trainees.find(t => t.id === x.trainee_id).phone] === 1 && D.subscriptions.filter(y => y.trainee_id === x.trainee_id).length === 1);
  const d = k => new Date(Date.now() - k * 864e5).toISOString().slice(0, 10); s.status = 'ended'; s.start_date = d(40); s.end_date = d(5);   // حديث: الأقدم من 90 يومًا يُحذف آليًا (بيانات مؤرشفة)
  window.__SAMA__.LocalStore.save(); return D.trainees.find(t => t.id === s.trainee_id).full_name; });
await p.evaluate(() => { location.hash = '#admin'; }); await p.waitForTimeout(500); await p.evaluate(() => { location.hash = '#admin-access'; }); await p.waitForSelector('#ac-sub'); await p.waitForTimeout(400);
const names = async () => { let m; while((m = await p.$('[data-rows="access"] [data-more]'))) await m.click();   // القائمة على دفعات (الخطوة DM)
  return p.$$eval('#acList tbody tr td:first-child', x => x.map(td => td.textContent)); };
const all = await names();
ok(all.some(n => n.includes(ended)), 'كل الاشتراكات: يظهر صاحب الاشتراك المنتهي');
await p.selectOption('#ac-sub', 'live'); await p.waitForTimeout(300);
const live = await names();
ok(live.length > 0 && !live.some(n => n.includes(ended)) && live.every(n => /اشتراك سارٍ/.test(n)), 'السارية: بلا المنتهي، وكلها «اشتراك سارٍ»');
await p.selectOption('#ac-sub', 'ended'); await p.waitForTimeout(300);
const end = await names();
ok(end.length >= 1 && end.some(n => n.includes(ended)) && end.every(n => /اشتراك منتهٍ/.test(n)), 'المنتهية: صاحب الاشتراك المنتهي وحده');
const ar = String(end.length).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
ok(((await p.textContent('.ord-amt')) || '').replace(/\s+/g, '').startsWith('الحسابات' + ar), 'الأعداد تتبع تصنيف الاشتراك');
await p.click('[data-ar=teacher]'); await p.waitForTimeout(300);
ok(!(await p.$('#ac-sub')), 'لا تصنيف اشتراك في تبويب المدربين');

// ترتيب المشتركين
await p.evaluate(() => { location.hash = '#admin-qudurat'; }); await p.waitForSelector('#qsort');
ok((await p.$$eval('#qsort option', x => x.map(o => o.textContent))).join('|') === 'الترتيب: الاسم (هجائي)|الترتيب: الأقرب انتهاءً أولًا', 'قائمة الترتيب المنسدلة بالخيارين');
await p.selectOption('#qst', 'all'); await p.waitForTimeout(400);
await p.selectOption('#qsort', 'end'); await p.waitForTimeout(400);
const ends = await p.$$eval('#qBody tbody tr[data-subend]', rows => rows.map(r => r.dataset.subend || null));
const dated = ends.filter(Boolean), firstNull = ends.indexOf(null);
ok(dated.length > 1 && dated.every((d, i) => i === 0 || dated[i - 1] <= d), 'الأقرب انتهاءً أولًا ثم الأبعد');
ok(firstNull === -1 || ends.slice(firstNull).every(x => x === null), 'من بلا تاريخ نهاية (بانتظار أول حضور) في الآخر');
ok((await p.$eval('#qsort', s => s.value)) === 'end', 'الترتيب يبقى بعد إعادة العرض');
await p.selectOption('#qsort', 'name'); await p.waitForTimeout(400);
const nm = await p.$$eval('#qBody tbody tr[data-subend] td:first-child b', x => x.map(td => td.textContent.trim()));
ok(nm.every((n, i) => i === 0 || nm[i - 1].localeCompare(n, 'ar') <= 0), 'الترتيب الهجائي يعود عند اختياره');
ok(!errs.length, 'بلا أخطاء في الصفحة' + (errs.length ? ': ' + errs[0] : ''));
await b.close(); server.close(); process.exit(failed() ? 1 : 0);
