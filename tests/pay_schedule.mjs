// الخطوة DE (قرار المالك 24 ديسمبر): 300 فأقل دفعة واحدة، والأكثر على الشهور، ومسؤولة الفوترة تعدّل المبالغ
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
import { payAuto, payEven, payPlan, checkSchedule, firstDue, addMonth, dueAmountAt, payChunk } from '../src/pay_schedule.js';
const { ok, failed } = reporter(), A = a => a.map(x => `${x.due.slice(0, 7)}:${x.amount}`).join(' ');
ok(A(payAuto(290, '2026-12-27', 250)) === '2026-12:290' && A(payAuto(300, '2026-12-27', 250)) === '2026-12:300', '300 ريال فأقل دفعة واحدة');
ok(A(payAuto(440, '2026-12-27', 250)) === '2026-12:250 2027-01:190' && A(payAuto(790, '2026-12-27', 250)) === '2026-12:250 2027-01:250 2027-02:290', 'أكثر من 300 على الشهور والباقي أخيرًا');
ok(A(payAuto(400, '2026-12-27', payChunk(400))) === '2026-12:400' && payChunk(0) === 250 && firstDue('2026-12-28') === '2027-01-27' && firstDue('2026-12-27') === '2026-12-27' && addMonth('2026-11-27', 2) === '2027-01-27', 'القسط والمواعيد');
ok(A(payEven(1000, '2026-12-27', 3)) === '2026-12:333 2027-01:333 2027-02:334', 'التوزيع المتساوي مجموعه المتبقي');
const S = { base:690, rows:[{ due:'2026-12-27', amount:600 }, { due:'2027-01-27', amount:400 }] }, P = { installment_amount:250 };
ok(A(payPlan({ total:1690, paid_amount:1390, pay_schedule:S }, P, '2026-12-24')) === '2027-01:300', 'المدفوع يُسقط الدفعات بالترتيب');
ok(A(payPlan({ total:1590, paid_amount:690, pay_schedule:S }, P, '2026-12-24')) === '2026-12:600 2027-01:300', 'الخصم يُنقص آخر دفعة');
ok(A(payPlan({ total:2190, paid_amount:690, pay_schedule:S }, P, '2026-12-24')) === '2026-12:600 2027-01:400 2027-02:250 2027-03:250', 'الزيادة بعد الترقية تُضاف بعد آخر شهر');
ok(dueAmountAt(S.rows, '2027-01-27') === 1000 && !payPlan({ total:690, paid_amount:690 }, P, '2026-12-24').length, 'المستحق حتى تاريخه');
const bad = r => { try { checkSchedule(r, 1000, '2026-12-24'); return false; } catch { return true; } };
ok(bad([]) && bad([{ due:'2026-12-27', amount:900 }]) && bad([{ due:'2026-12-27', amount:500 }, { due:'2026-12-27', amount:500 }]) && bad([{ due:'2026-11-27', amount:1000 }]) && !bad(S.rows), 'التحقق: المجموع والتكرار والماضي');

const { server, origin: U } = serveDist(); const b = await chromium.launch(); const p = await (await b.newContext({ viewport:{ width:1366, height:900 } })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(U + 'admin/#admin'); await p.waitForSelector('#lf'); await p.fill('[name=p]', '1234'); await p.click('#lfGo'); await p.waitForTimeout(1200);
const seed = await p.evaluate(() => { const S = window.__SAMA__.LocalStore, D = S.data, g = D.plans.find(x => x.tier === 'gold' && x.mode === 'in_person'), s = D.subscriptions.find(x => x.status === 'active' && !D.trainees.find(t => t.id === x.trainee_id)?.is_test);
  s.plan_id = g.id; D.orders = (D.orders || []).filter(o => o.subscription_id !== s.id); D.orders.push({ id:'ord-sc', number:'SAMA-2026-009902', trainee_id:s.trainee_id, kind:'plan', subscription_id:s.id, title:'باقة', total:1690, paid_amount:690, due_now:0, approval:'approved', payment:'confirmed', events:[], created_at:'2026-10-06T08:00:00Z' });
  D.admins = D.admins || [{ id:'demo-admin', email:'a@d.l', active:true, self:true }]; const a = D.admins.find(x => x.id === 'demo-admin'); a.role = 'finance'; a.name = 'مسؤولة الفوترة'; S.save(); return { sid:s.id, end:s.end_date, start:s.start_date }; });
await p.goto(U + 'admin/#admin-billing'); await p.reload(); await p.waitForTimeout(1500);
const row = () => p.$eval('#bgT tr[data-bgid="ord-sc"]', r => r.textContent);
await p.click('[data-bgop="ord-sc"]'); await p.waitForSelector('[data-sched]');
ok(await p.$$eval('[data-sc]', r => r.length) === 4 && await p.isEnabled('#scSave'), 'المتبقي 1000 يُعرض أربع دفعات');
await p.fill('[data-sca="0"]', '400'); ok(!(await p.isEnabled('#scSave')) && /زائد/.test(await p.textContent('#scSum')), 'لا حفظ والمجموع لا يساوي المتبقي');
await p.click('[data-scx="3"]'); await p.fill('[data-sca="1"]', '350'); ok(await p.isEnabled('#scSave') && /مطابق/.test(await p.textContent('#scSum')), 'مبالغ مختلفة لكل شهر');
if(process.env.SHOT){ await p.$eval('[data-sched]', e => e.scrollIntoView({ block:'center' })); await p.waitForTimeout(400); await p.screenshot({ path:process.env.SHOT + '/pay-schedule.png' }); }
await p.click('#scSave'); await p.waitForTimeout(1200);
let o = await p.evaluate(() => window.__SAMA__.LocalStore.data.orders.find(x => x.id === 'ord-sc'));
ok(o.pay_schedule.rows.map(x => x.amount).join() === '400,350,250' && o.events.some(e => e.action === 'schedule'), 'حُفظ التوزيع وسُجّل في العمليات');
await p.click('#scAuto'); await p.selectOption('#sc-n', '2'); ok(await p.$$eval('[data-sca]', r => r.map(x => x.value).join()) === '500,500', 'التوزيع المتساوي');
await p.evaluate(() => window.__SAMA__.LocalStore.receivePayment('ord-sc', { lines:[{ method:'cash', amount:400 }] })); await p.reload(); await p.waitForTimeout(1500);
const L = s => s.replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)); ok(/350/.test(L(await row())), 'بعد الاستلام ينتقل القسط القادم للدفعة التالية');
const s2 = await p.evaluate(id => { const s = window.__SAMA__.LocalStore.data.subscriptions.find(x => x.id === id); return [s.start_date, s.end_date]; }, seed.sid);
ok(s2[0] === seed.start && s2[1] === seed.end, 'مدة الباقة لم تتغير');
ok(!errs.length, 'بلا أخطاء صفحة ' + errs.join('|')); await b.close(); server.close(); process.exit(failed() ? 1 : 0);
