// الخطوة DC (طلب المالك 24 ديسمبر): المصروفات بنوعها ووقتها وسببها، و«أخرى» بنوع مكتوب يُحفظ، ورسوم الشهادات المتغيرة،
// والبرامج دفعة كاملة بلا أقساط، والتقارير المالية (الإيرادات مقابل المصروفات، النوع، الطريقة، المتأخرات).
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
import { checkExpense, checkCertFee, financeReport, expenseTypes, expenseRows, rDate } from '../src/ledger_logic.js';
import { gridRows } from '../src/billing_grid_logic.js';
import { canSeePage } from '../src/admin_logic.js';
const { ok, failed } = reporter();

// ---------- منطق خالص ----------
const NOW = '2026-12-24T09:00:00.000Z';
const bad = f => { try { checkExpense(f, NOW); return ''; } catch(e){ return e.message; } };
ok(/نوع/.test(bad({ amount:10, reason:'سبب كاف' })) && /مبلغ/.test(bad({ type:'إيجار', amount:0, reason:'سبب كاف' })) && /لماذا/.test(bad({ type:'إيجار', amount:10, reason:'' })), 'النوع والمبلغ والسبب إلزامية');
ok(/المستقبل/.test(bad({ type:'إيجار', amount:10, reason:'سبب كاف', spent_at:'2026-12-25T09:00:00Z' })), 'لا تاريخ صرف في المستقبل');
ok(/نوع/.test(bad({ type:'أخرى', other_type:'', amount:10, reason:'سبب كاف' })), '«أخرى» تحتاج نوعًا مكتوبًا');
const ce = checkExpense({ type:'أخرى', other_type:' اشتراك برنامج تصميم ', amount:'١٢٠'.replace(/[١٢٠]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)), reason:'اشتراك شهري', method:'pos' }, NOW);
ok(ce.type === 'اشتراك برنامج تصميم' && ce.amount === 120 && ce.method === 'pos' && ce.link_kind === 'general' && ce.link_id === null, '«أخرى» تُحفظ بالنوع المكتوب');
ok(/بيان/.test((() => { try { checkCertFee({ trainee_id:'t', label:'', amount:50 }); } catch(e){ return e.message; } })()) && checkCertFee({ trainee_id:'t', label:'إفادة حضور', amount:'75' }).amount === 75, 'رسوم الشهادة: البيان والمبلغ المتغير');
ok(expenseTypes({ expense_types:[{ name:'إيجار' }, { name:'اشتراك برنامج تصميم' }] }).slice(-2).join('|') === 'اشتراك برنامج تصميم|أخرى', 'الأنواع المكتوبة تظهر قبل «أخرى»');

const D = { plans:[{ id:'pg', name:'الذهبية', mode:'in_person', reg_fee:690, installments:4, installment_amount:250 }],
  trainees:[{ id:'t1', full_name:'أحمد', phone:'0551112233' }, { id:'t2', full_name:'سارة', phone:'0551112244' }, { id:'tt', full_name:'تجريبي', is_test:true }],
  subscriptions:[{ id:'s1', trainee_id:'t1', plan_id:'pg', status:'active', start_date:'2026-10-06' }],
  programs:[{ id:'pr1', name:'الإسعافات الأولية' }], cohorts:[{ id:'c1', program_id:'pr1', number:2 }], enrollments:[{ id:'e1', trainee_id:'t2', cohort_id:'c1' }],
  orders:[{ id:'o1', kind:'plan', approval:'approved', trainee_id:'t1', subscription_id:'s1', total:1690, paid_amount:690, created_at:'2026-08-01T10:00:00Z' },
    { id:'o2', kind:'program', approval:'approved', trainee_id:'t2', enrollment_ids:['e1'], title:'الإسعافات الأولية', total:300, paid_amount:0, created_at:'2026-12-10T10:00:00Z' },
    { id:'o3', kind:'certificate', approval:'approved', trainee_id:'t2', title:'رسوم إصدار شهادة: إفادة حضور', total:75, paid_amount:75, created_at:'2026-12-20T10:00:00Z' }],
  invoices:[{ id:'i1', order_id:'o1', status:'issued', doc_type:'invoice', paid:690, lines:[{ method:'transfer', amount:400 }, { method:'cash', amount:290 }], created_at:'2026-12-02T10:00:00Z' },
    { id:'i2', order_id:'o3', status:'issued', doc_type:'invoice', paid:75, method:'cash', created_at:'2026-12-20T10:00:00Z' },
    { id:'i3', order_id:'o1', status:'issued', doc_type:'refund', paid:40, method:'cash', created_at:'2026-12-21T10:00:00Z' },
    { id:'i4', order_id:'o1', status:'void', doc_type:'invoice', paid:999, created_at:'2026-12-05T10:00:00Z' }],
  expenses:[{ id:'x1', type:'إيجار', amount:500, method:'transfer', link_kind:'general', status:'active', spent_at:'2026-12-01T08:00:00Z', reason:'إيجار ديسمبر' },
    { id:'x2', type:'أجور مدربين', amount:200, method:'cash', link_kind:'cohort', link_id:'c1', status:'active', spent_at:'2026-12-15T08:00:00Z', reason:'مدرب الدفعة' },
    { id:'x3', type:'تسويق', amount:100, method:'cash', link_kind:'plan', link_id:'pg', status:'void', void_reason:'مكرر', spent_at:'2026-12-16T08:00:00Z', reason:'إعلان' }] };
const R = financeReport(D, { from:'2026-12-01', to:'2026-12-31' }, '2026-12-24');
const B = Object.fromEntries(R.buckets.map(b => [b.key, b]));
ok(R.income === 725 && R.expense === 700 && R.net === 25, 'الإجماليات: المحصّل بعد الاسترداد − المصروفات (الملغى والفاتورة الملغاة خارجها)');
ok(B.plan.income === 690 && B.plan.refund === 40 && B.certificate.income === 75 && B.program.expense === 200 && B.general.expense === 500 && B.plan.expense === 0, 'كل بند: الباقات، الشهادات، البرامج، العامة');
const M = Object.fromEntries(R.methods.map(m => [m.key, m]));
ok(M.transfer.in === 400 && M.transfer.out === 500 && M.cash.in === 365 && M.cash.out === 240, 'التدفق النقدي حسب الطريقة (سطور الفاتورة المتعددة)');
ok(R.types.length === 2 && R.types[0].type === 'إيجار', 'المصروفات حسب النوع من الأعلى');
ok(R.aging.find(a => a.key === 'a30').amount === 300 && R.aging.find(a => a.key === 'a91').amount === 1000 && R.receivable === 1300 && R.overdue === 1000, 'أعمار المتأخرات بعمر الطلب');
ok(R.months.length === 1 && R.months[0].month === '2026-12' && R.months[0].net === 25, 'الحركة الشهرية');
ok(rDate('2026-12-31T22:30:00Z') === '2027-01-01', 'تاريخ الصرف بتوقيت الرياض');
ok(expenseRows(D, { status:'void' }).length === 1 && expenseRows(D, {}).length === 2, 'سجل المصروفات: السارية والملغاة');
const G = gridRows(D, '2026-12-24'), gp = G.find(r => r.id === 'o2'), gc = G.find(r => r.id === 'o3');
ok(gp && gp.kind === 'program' && gp.inst_left === 1 && gp.inst_amount === 300 && gp.next_due === '' && /دفعة 2/.test(gp.plan_name), 'البرنامج في جدول الفوترة دفعة كاملة بلا موعد 27');
ok(gc && gc.kind === 'certificate' && gc.status === 'paid' && gc.plan_name === 'إفادة حضور', 'رسوم الشهادة في جدول الفوترة');
ok(canSeePage('finance', 'admin-expenses') && canSeePage('finance', 'admin-freports') && canSeePage('full', 'admin-expenses') && !canSeePage('staff', 'admin-expenses') && !canSeePage('staff', 'admin-freports'), 'المصروفات والتقارير: مسؤول الفوترة ومدير النظام، لا المسؤول العادي');

// ---------- المتصفح ----------
const { server, origin: U } = serveDist();
const b = await chromium.launch(); const ctx = await b.newContext({ viewport:{ width:1366, height:900 }, acceptDownloads:true }); const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const L = s => String(s).replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[٬,]/g, '');
const KEY = 'sama_qudrat_v4', get = () => p.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
await p.goto(U + 'admin/#admin'); await p.waitForSelector('#lf'); await p.fill('[name=p]', '1234'); await p.click('#lfGo'); await p.waitForTimeout(1200);
await p.evaluate(() => { const S = window.__SAMA__.LocalStore; S.data.admins = S.data.admins || [{ id:'demo-admin', email:'admin@demo.local', name:'مدير النظام', role:'owner', active:true, pending:false, self:true }]; const a = S.data.admins.find(x => x.id === 'demo-admin'); a.role = 'finance'; a.name = 'مسؤولة الفوترة'; S.save(); });
await p.goto(U + 'admin/#admin-expenses'); await p.reload(); await p.waitForTimeout(1500);
ok(await p.isVisible('#exNew') && /#admin-expenses$/.test(p.url()), 'مسؤول الفوترة يفتح المصروفات');

// مصروف بلا سبب مرفوض، ثم «أخرى» بنوع مكتوب
await p.click('#exNew'); await p.waitForSelector('#exF');
await p.selectOption('#ef-type', 'إيجار'); await p.fill('#ef-amt', '1500'); await p.click('#efS'); await p.waitForTimeout(300);
ok(/لماذا/.test(await p.textContent('#efE')), 'الحفظ بلا سبب مرفوض في الواجهة');
await p.selectOption('#ef-type', 'أخرى'); ok(await p.isVisible('#ef-other'), '«أخرى» تُظهر خانة النوع');
await p.fill('#ef-other', 'اشتراك برنامج تصميم'); await p.fill('#ef-why', 'اشتراك Canva لشهر ديسمبر لتصاميم الإعلانات'); await p.selectOption('#ef-m', 'pos');
await p.click('#efS'); await p.waitForTimeout(1000);
let Dd = await get(); const x1 = (Dd.expenses || []).find(e => e.type === 'اشتراك برنامج تصميم');
ok(x1 && x1.amount === 1500 && x1.method === 'pos' && /^EXP-\d{4}-000001$/.test(x1.number) && x1.created_by && x1.spent_at && /Canva/.test(x1.reason), 'المصروف بنوعه ووقته ورقمه وسببه ومنفّذه');
ok((Dd.expense_types || []).some(t => t.name === 'اشتراك برنامج تصميم' && !t.builtin), 'النوع المكتوب حُفظ للاستعمال لاحقًا');
ok(await p.isVisible(`tr[data-exid="${x1.id}"]`) && /1500/.test(L(await p.textContent('[data-extotal]'))), 'المصروف في السجل والإجمالي');
// النوع المحفوظ في القائمة
await p.click('#exNew'); await p.waitForSelector('#exF');
ok((await p.$$eval('#ef-type option', o => o.map(x => x.textContent))).includes('اشتراك برنامج تصميم'), 'النوع المحفوظ يظهر في القائمة');
await p.selectOption('#ef-type', 'كهرباء وماء'); await p.fill('#ef-amt', '320'); await p.fill('#ef-why', 'فاتورة الكهرباء لشهر نوفمبر');
await p.selectOption('#ef-lk', 'plan'); await p.click('#efS'); await p.waitForTimeout(1000);
Dd = await get(); const x2 = Dd.expenses.find(e => e.type === 'كهرباء وماء');
ok(x2 && x2.link_kind === 'plan' && x2.link_id, 'ربط المصروف بباقة');
// الإلغاء بسبب
await p.click(`[data-exv="${x2.id}"]`); await p.waitForSelector('#exCl');
await p.click('details summary'); await p.click('#xvGo'); await p.waitForTimeout(200);
ok(/سبب/.test(await p.textContent('#xvE')), 'الإلغاء بلا سبب مرفوض');
await p.fill('#xv-r', 'سُجّل مرتين'); await p.click('#xvGo'); await p.waitForTimeout(900);
Dd = await get(); const x2v = Dd.expenses.find(e => e.id === x2.id);
ok(x2v.status === 'void' && x2v.void_reason === 'سُجّل مرتين' && Dd.expenses.length === 2, 'الإلغاء يُبقي المصروف في السجل بسببه');
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#exX')]);
ok(/^sama-expenses-.*\.xlsx$/.test(dl.suggestedFilename()), 'تصدير المصروفات إلى Excel');

// رسوم شهادة من جدول الفوترة
const [tid, tname] = await p.evaluate(() => { const t = window.__SAMA__.LocalStore.data.trainees.find(x => !x.is_test); return [t.id, t.national_id]; });
await p.goto(U + 'admin/#admin-billing'); await p.waitForTimeout(1200);
await p.click('#bgCert'); await p.waitForSelector('#cfF');
await p.fill('#cf-q', tname); await p.waitForSelector(`#cf-t option[value="${tid}"]`, { state:'attached' });   // القائمة تعرض أول 200 اسم، والبحث يصل للجميع
await p.selectOption('#cf-t', tid); await p.fill('#cf-l', 'إفادة حضور برنامج الإسعافات الأولية'); await p.fill('#cf-a', '85'); await p.click('#cfS'); await p.waitForTimeout(1200);
Dd = await get(); const oc = Dd.orders.find(o => o.kind === 'certificate');
ok(oc && oc.total === 85 && oc.approval === 'approved' && /رسوم إصدار شهادة/.test(oc.title), 'رسوم الشهادة تنشئ طلبًا موافقًا عليه بالمبلغ المتغير');
ok(await p.isVisible('#bpGo, #rpGo, [data-pay], #bcPay, .modal'), 'نافذة الصف تُفتح للاستلام');
await p.keyboard.press('Escape'); await p.waitForTimeout(300); if (await p.$('.modal .x, #bcX')) { try { await p.click('#bcX'); } catch {} }
await p.goto(U + 'admin/#admin-billing'); await p.reload(); await p.waitForTimeout(1200);
await p.selectOption('#bg-k', 'certificate'); await p.waitForTimeout(400);
ok(await p.isVisible(`#bgT tr[data-bgid="${oc.id}"] [data-kind="certificate"]`) && await p.$$eval('#bgT tbody tr', r => r.length) === 1, 'تصفية الجدول برسوم الشهادات');

// التقارير المالية
await p.goto(U + 'admin/#admin-freports'); await p.waitForTimeout(1200);
ok(await p.isVisible('#frB') && await p.isVisible('tr[data-frb="general"]') && await p.isVisible('tr[data-frb="certificate"]'), 'التقرير: البنود');
ok(/1500/.test(L(await p.textContent('#frT'))) && /اشتراك برنامج تصميم/.test(await p.textContent('#frT')) && !/كهرباء/.test(await p.textContent('#frT')), 'المصروفات حسب النوع (الملغى خارجها)');
ok(await p.isVisible('#frA tr[data-fra="a91"]'), 'أعمار المتأخرات');
const [dl2] = await Promise.all([p.waitForEvent('download'), p.click('#frX')]);
ok(/^sama-finance-.*\.xlsx$/.test(dl2.suggestedFilename()), 'تصدير التقرير المالي');
await p.click('#frP'); await p.waitForTimeout(500);
ok(/التقرير المالي/.test(await p.textContent('#printRoot')), 'طباعة التقرير A4');
await p.evaluate(() => { const r = document.querySelector('#printRoot'); if(r) r.innerHTML = ''; });

// المسؤول العادي لا يرى المصروفات
await p.evaluate(() => { const S = window.__SAMA__.LocalStore; S.data.admins.find(a => a.id === 'demo-admin').role = 'staff'; S.save(); });
await p.goto(U + 'admin/#admin-expenses'); await p.reload(); await p.waitForTimeout(1500); if (await p.$('#abaLater')) await p.click('#abaLater');
ok(!(await p.isVisible('#exNew')) && !(await p.isVisible('.side a[href="#admin-expenses"]')), 'المسؤول العادي لا يرى المصروفات');
ok(errs.length === 0, 'بلا أخطاء صفحة' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close(); process.exit(failed() ? 1 : 0);
