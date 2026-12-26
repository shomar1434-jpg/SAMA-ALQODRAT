// الخطوة DM: القوائم الطويلة تُرسم 50 صفًا، والبقية بزر؛ والبحث والعدد والتصدير على القائمة كاملة
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
import { pageOf, ROWS } from '../src/rows.js';
const { ok, failed } = reporter();
const L = Array.from({ length:120 }, (_, i) => i);
ok(pageOf('x', L, 'a').length === ROWS && pageOf('x', L.slice(0, 30), 'b').length === 30, 'أول 50 صفًا، والقائمة القصيرة كاملة');
const { server, origin } = serveDist(), b = await chromium.launch(), p = await b.newPage({ viewport:{ width:390, height:800 } }), errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(origin + 'admin/#admin'); await p.waitForSelector('#pinF, #loginF, form'); await p.locator('input[type=password], input[inputmode=numeric]').first().fill('1234'); await p.keyboard.press('Enter'); await p.waitForSelector('.side', { state:'attached' });
/* بيانات وهمية كثيرة */
await p.evaluate(() => { const S = window.__SAMA__.LocalStore, D = S.data, t0 = D.trainees[0], base = D.subscriptions[0], pl = D.plans.find(x => x.mode === 'in_person');
  for(let i = 0; i < 460; i++){ const id = 'big-' + i, name = `متدرب ${['سالم', 'خالد', 'فهد', 'ناصر'][i % 4]} الاختباري ${String.fromCharCode(1575 + i % 20)}${String.fromCharCode(1587 + i % 15)}`, sid = 'bs-' + i, at = new Date(Date.now() - i * 60000).toISOString();
    D.trainees.push({ ...t0, id, full_name:i === 455 ? 'يونس الأخير البعيد' : name, national_id:'1' + String(100000000 + i), phone:'05' + String(70000000 + i), guardian_phone:'05' + String(80000000 + i), imported:true, import_notes:[{ text:'ملاحظة', done:false }], created_at:at });
    D.subscriptions.push({ ...base, id:sid, trainee_id:id, plan_id:pl.id, section:'boys', status:'active', ref:'R' + i, created_at:at });
    D.orders.push({ ...(D.orders[0] || {}), id:'bo-' + i, number:'SAMA-2099-' + String(i).padStart(6, '0'), kind:'plan', subscription_id:sid, enrollment_ids:[], trainee_id:id, title:'باقة', total:1000, due_now:100, paid_amount:0, opening:0, approval:'pending_review', payment:'unpaid', provisional:false, cancelled_at:null, claim:null, refunded:0, events:[], created_at:at });
    D.invoices.push({ id:'bi-' + i, number:'INV-2099-' + String(i).padStart(6, '0'), order_id:'bo-' + i, order_number:'', customer_name:name, customer_nid:'', customer_phone:'', kind:'plan', service:'باقة', purchase_date:at.slice(0, 10), issue_date:new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10), total:1000, paid:100, remaining:900, method:'cash', status:'issued', doc_type:'invoice', created_at:at, lines:[] });
    (D.audit_logs = D.audit_logs || []).push({ id:'ba-' + i, at, actor:'demo-admin', actor_role:'owner', actor_name:'المالك', action:'trainees.update', entity:id, detail:{} }); }
  S.save(); });
const PAGES = [['admin-qudurat', 'subs'], ['admin-trainees', 'trainees'], ['admin-data', 'data'], ['admin-access', 'access'], ['admin-orders', 'orders'], ['admin-invoices', 'pays'], ['admin-billing', 'billing'], ['admin-absence', 'absence']];
for(const [h, k] of PAGES){
  await p.goto('about:blank'); await p.goto(origin + 'admin/#' + h); const box = p.locator(`[data-rows="${k}"]`);
  if(!await box.waitFor({ timeout:8000 }).then(() => 1).catch(() => 0)){ ok(false, `${h}: ذيل القائمة لا يظهر`); continue; }
  const rows = () => p.evaluate(k => document.querySelector(`[data-rows="${k}"]`).closest('.card, .tbw').querySelectorAll('tbody tr').length, k), a = await rows();
  await box.locator('[data-more="50"]').scrollIntoViewIfNeeded(); const y = await p.evaluate(() => scrollY); await box.locator('[data-more="50"]').click(); const c = await rows(), y2 = await p.evaluate(() => scrollY);
  const foc = await p.evaluate(k => [...document.querySelector(`[data-rows="${k}"]`).closest('.card, .tbw').querySelectorAll('tbody tr')].indexOf(document.activeElement), k);
  ok(a === 50 && c === 100 && Math.abs(y - y2) < 4 && foc === 50, `${h}: 50 ثم 100، والتمرير ثابت، والتركيز على أول صف جديد (${a}/${c}، ${y}→${y2}، ${foc})`);
  await p.locator(`[data-rows="${k}"] [data-more="all"]`).click(); const all = await rows(); ok(all > 400 || k === 'absence' && all > 100, `${h}: «عرض الكل» يعرض القائمة كاملة (${all})`);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${h}: لا تمرير أفقي على الجوال`);
}
/* البحث يصل إلى من هو خارج المعروض، والعدد يعود إلى 50 */
await p.goto('about:blank'); await p.goto(origin + 'admin/#admin-access'); await p.waitForSelector('[data-rows="access"]'); ok(!(await p.innerText('#acList')).includes('يونس الأخير'), 'الاسم الأخير خارج أول 50');
await p.locator('[data-more="50"]').click(); await p.fill('#ac-q', 'يونس الأخير'); await p.waitForTimeout(500); ok((await p.innerText('#acList')).includes('يونس الأخير') && !await p.locator('[data-rows="access"]').count(), 'البحث في القائمة كاملة يجده');
await p.fill('#ac-q', ''); await p.waitForTimeout(500); ok(await p.locator('#acList tbody tr').count() === 50, 'تغيير التصفية يعيد العدد إلى 50');
/* الأرشيف من الخادم على دفعات */
await p.goto('about:blank'); await p.goto(origin + 'admin/#admin-audit'); await p.waitForSelector('#auMore'); const n1 = await p.locator('#auList tbody tr').count(); await p.locator('#auMore').click(); await p.waitForFunction(() => document.querySelectorAll('#auList tbody tr').length > 50);
ok(n1 === 50 && await p.locator('#auList tbody tr').count() === 100, 'أرشيف الحركات: 50 في كل طلب');
ok(!errs.length, 'لا أخطاء في الصفحة ' + errs.slice(0, 2).join(' | '));
await b.close(); server.close(); process.exit(failed() ? 1 : 0);
