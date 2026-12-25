// الخطوة DD (طلب المالك 24 ديسمبر): «تأكد من الباقة» ملاحظة مراجعة تظهر لمسؤول الفوترة والمالك ومدير النظام، ولا تغيّر الاشتراك
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
import { withPlanAt, openReviews, checkReviewNote } from '../src/plan_review_logic.js';
import { subTags } from '../src/extension_logic.js';
const { ok, failed } = reporter();
ok(withPlanAt([{ id:'r', subscription_id:'s' }], [{ id:'s', plan_id:'p1' }], [])[0].plan_at === 'p1', 'الباقة وقت التسجيل');
ok(openReviews({ plan_reviews:[{ status:'open' }, { status:'kept' }] }).length === 1, 'المفتوحة فقط');
ok((() => { try { checkReviewNote(''); return false; } catch { return true; } })(), 'ملاحظة المراجعة إلزامية');
ok(subTags({ plan_reviews:[{ subscription_id:'s', status:'open', kind:'plan' }] }, { id:'s' }).some(t => t.key === 'review'), 'وسم «تأكد من الباقة» في المشتركين');

const { server, origin: U } = serveDist();
const b = await chromium.launch(); const p = await (await b.newContext({ viewport:{ width:1366, height:900 } })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(U + 'admin/#admin'); await p.waitForSelector('#lf'); await p.fill('[name=p]', '1234'); await p.click('#lfGo'); await p.waitForTimeout(1200);
const seed = await p.evaluate(() => { const S = window.__SAMA__.LocalStore, D = S.data;
  D.orders = D.orders || []; const s = D.subscriptions.find(x => x.status === 'active' && !D.trainees.find(t => t.id === x.trainee_id)?.is_test);
  let o = D.orders.find(x => x.subscription_id === s.id);
  if(!o){ o = { id:'ord-rv', number:'SAMA-2026-009901', trainee_id:s.trainee_id, kind:'plan', subscription_id:s.id, title:'باقة', total:1190, paid_amount:690, due_now:0, approval:'approved', payment:'confirmed', events:[], created_at:'2026-10-06T08:00:00Z' }; D.orders.push(o); }
  { const q = D.plans.find(x => x.id === s.plan_id); o.total = q.reg_fee + q.installments * q.installment_amount; o.discount = 0; o.discount_note = ''; o.cancelled_at = null; o.approval = 'approved'; o.paid_amount = Math.min(o.paid_amount || 0, o.total); }   // البيانات عشوائية: أمر الشراء مطابق للباقة
  D.plan_reviews = [{ id:'rv1', subscription_id:s.id, kind:'plan', file_value:'الباقة الذهبية', source:'ملخص المبالغ المتبقية ديسمبر 2026', note:'الكشف يذكر باقة غير باقة النظام', status:'open', plan_at:s.plan_id, created_at:new Date().toISOString() }];
  D.admins = D.admins || [{ id:'demo-admin', email:'a@d.l', name:'مسؤولة الفوترة', role:'finance', active:true, self:true }]; const a = D.admins.find(x => x.id === 'demo-admin'); a.role = 'finance'; a.name = 'مسؤولة الفوترة';
  S.save(); return { oid:o.id, sid:s.id, plan:s.plan_id, end:s.end_date }; });
await p.goto(U + 'admin/#admin-billing'); await p.reload(); await p.waitForTimeout(1500);
ok(await p.isVisible('[data-planrev-banner]') && /1/.test(await p.textContent('[data-planrev-banner]').then(t => t.replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)))), 'مسؤول الفوترة يرى تنبيه المراجعة');
ok(await p.isVisible(`#bgT tr[data-bgid="${seed.oid}"] [data-planrev="rv1"]`), 'وسم «تأكد من الباقة» على الصف');
await p.click('#bgRev'); await p.waitForTimeout(400);
ok(await p.$$eval('#bgT tbody tr', r => r.length) === 1, '«عرض صفوف المراجعة» يصفّي الجدول');
await p.click(`#bgT tr[data-bgid="${seed.oid}"] [data-bgop]`).catch(async () => { await p.click(`#bgT tr[data-bgid="${seed.oid}"] button`); });
await p.waitForSelector('[data-revbox="rv1"]');
ok(/الباقة الذهبية/.test(await p.textContent('[data-revbox="rv1"]')), 'البطاقة تعرض ما في الكشف وما في النظام');
await p.click('[data-revok="rv1"][data-dec="changed"]'); await p.waitForTimeout(300);
ok(/اكتب/.test(await p.textContent('#rv-e-rv1')), 'الإغلاق بلا ملاحظة مرفوض');
await p.fill('#rv-n-rv1', 'غُيّرت'); await p.click('[data-revok="rv1"][data-dec="changed"]'); await p.waitForTimeout(500);
ok(/لم تتغير الباقة/.test(await p.textContent('#omE')), '«غُيّرت» مرفوض ما دامت الباقة لم تتغير');
await p.fill('#rv-n-rv1', 'راجعت إيصال الاشتراك: الباقة صحيحة'); await p.click('[data-revok="rv1"][data-dec="kept"]'); await p.waitForTimeout(1200);
const after = await p.evaluate(sid => { const D = window.__SAMA__.LocalStore.data; return { r:D.plan_reviews[0], s:D.subscriptions.find(x => x.id === sid) }; }, seed.sid);
ok(after.r.status === 'kept' && after.r.resolved_by && /صحيحة/.test(after.r.resolve_note), 'الإغلاق بقراره ومنفّذه');
ok(after.s.plan_id === seed.plan && after.s.end_date === seed.end, 'الاشتراك والباقة والمدة لم تتغير');
await p.goto(U + 'admin/#admin-billing'); await p.reload(); await p.waitForTimeout(1200);
ok(!(await p.isVisible('[data-planrev-banner]')), 'التنبيه يختفي بعد إغلاق الملاحظات');
// المالك يرى الوسم في «المشتركون»
await p.evaluate(sid => { const S = window.__SAMA__.LocalStore, D = S.data; D.plan_reviews.push({ id:'rv2', subscription_id:sid, kind:'status', file_value:'قائم', source:'كشف', note:'', status:'open', plan_at:null, created_at:new Date().toISOString() });
  D.admins.find(x => x.id === 'demo-admin').role = 'owner'; S.save(); }, seed.sid);
await p.goto(U + 'admin/#admin-qudurat'); await p.reload(); await p.waitForTimeout(1500); if (await p.$('#abaLater')) await p.click('#abaLater');
const tab = await p.$('[data-qtab="subs"], [data-tab="subs"]'); if (tab) { await tab.click(); await p.waitForTimeout(500); }
ok(await p.isVisible('[data-subtag="review"]'), 'المالك يرى «تأكد من حالة الاشتراك» في المشتركين');
// «راجع المدفوعات» (الخطوة DF)
await p.evaluate(({ sid, oid }) => { const S = window.__SAMA__.LocalStore, D = S.data, o = D.orders.find(x => x.id === oid); D.orders = D.orders.filter(x => x.id === oid || x.subscription_id !== sid); Object.assign(o, { total:1690, paid_amount:690, approval:'approved', payment:'confirmed', cancelled_at:null });
  D.plan_reviews = [{ id:'rv3', subscription_id:sid, kind:'payment', file_value:'المتبقي 1690 ريالًا', source:'كشف', note:'النظام: مدفوع 690 والمتبقي 1000', status:'open', remaining_at:1000, created_at:new Date().toISOString() }]; S.save(); }, seed);
await p.goto(U + 'admin/#admin-billing'); await p.reload(); await p.waitForTimeout(1500); if (await p.$('#abaLater')) await p.click('#abaLater');
ok(/راجع المدفوعات/.test(await p.textContent(`#bgT tr[data-bgid="${seed.oid}"] [data-planrev="rv3"]`)), 'وسم «راجع المدفوعات» على الصف');
await p.click(`#bgT tr[data-bgid="${seed.oid}"] [data-bgop]`); await p.waitForSelector('[data-revbox="rv3"]');
ok(/المدفوع.*المتبقي/s.test(await p.textContent('[data-revbox="rv3"] dl')), 'البطاقة تقارن المدفوع والمتبقي بالكشف');
if (process.env.SHOT) { await p.waitForTimeout(500); await p.screenshot({ path:process.env.SHOT }); }
await p.fill('#rv-n-rv3', 'صُحّحت'); await p.click('[data-revok="rv3"][data-dec="changed"]'); await p.waitForTimeout(500);
ok(/لم تتغير المدفوعات/.test(await p.textContent('#omE')), '«صُحّحت المدفوعات» مرفوض ما دام المتبقي لم يتغير');
await p.fill('#rv-n-rv3', 'راجعت الإيصال'); await p.click('[data-revok="rv3"][data-dec="kept"]'); await p.waitForTimeout(1200);
ok(await p.evaluate(oid => { const D = window.__SAMA__.LocalStore.data; return D.plan_reviews[0].status === 'kept' && D.orders.find(o => o.id === oid).paid_amount === 690; }, seed.oid), 'الإغلاق لا يغيّر المبلغ');
// تصحيح الباقة وأمر الشراء من حساب مسؤولة الفوترة (الخطوة DH)
const fx = await p.evaluate(({ sid, oid }) => { const S = window.__SAMA__.LocalStore, D = S.data, o = D.orders.find(x => x.id === oid), s = D.subscriptions.find(x => x.id === sid), pl = t => D.plans.find(q => q.tier === t && q.mode === 'in_person');
  D.orders = [o]; D.subscriptions = D.subscriptions.filter(x => x.id === sid || x.trainee_id !== s.trainee_id); Object.assign(s, { plan_id:pl('basic').id, status:'active', start_date:'2026-10-06', end_date:'2027-03-01', extra_sessions:0, upgraded_at:null }); Object.assign(o, { total:1650, paid_amount:850, discount:0, discount_note:'', approval:'approved', payment:'confirmed', cancelled_at:null });
  D.plan_reviews = [{ id:'rv4', subscription_id:sid, kind:'plan', file_value:'الذهبية', source:'كشف', note:'', status:'open', plan_at:s.plan_id, created_at:new Date().toISOString() }]; D.admins.find(a => a.id === 'demo-admin').role = 'finance'; S.save(); return { gold:pl('gold').id, basic:pl('basic').id }; }, seed);
await p.goto(U + 'admin/#admin-billing'); await p.reload(); await p.waitForTimeout(1500);
ok(await p.isVisible('.side [data-revn]') && await p.isVisible(`#bgT tr[data-bgid="${seed.oid}"] [data-mismatch]`), 'شارة القائمة ووسم «أمر الشراء لا يطابق الباقة» لمسؤولة الفوترة');
await p.click('#bgRev'); await p.waitForTimeout(400); await p.click(`#bgT tr[data-bgid="${seed.oid}"] [data-bgop]`); await p.waitForSelector('#fixBox');
await p.fill('#rv-n-rv4', 'صحيحة'); await p.click('[data-revok="rv4"][data-dec="kept"]'); await p.waitForTimeout(400);
ok(/لا يطابق الباقة/.test(await p.textContent('#omE')), 'لا تُغلق الملاحظة وأمر الشراء مخالف');
await p.selectOption('#fx-pl', fx.gold); await p.fill('#fx-ds', '40'); await p.fill('#fx-rs', 'الإيصال يثبت الذهبية'); await p.click('#fxGo');
ok(/سبب الخصم/.test(await p.textContent('#fxE2')), 'الخصم بلا سبب مرفوض');
await p.fill('#fx-dn', 'عرض اليوم الوطني'); await p.evaluate(() => document.querySelector('#fixBox').scrollIntoView({ block:'start' })); if (process.env.SHOT2) { await p.waitForTimeout(400); await p.screenshot({ path:process.env.SHOT2 }); }
await p.click('#fxGo'); await p.waitForTimeout(1200);
const af = await p.evaluate(({ sid, oid }) => { const D = window.__SAMA__.LocalStore.data, o = D.orders.find(x => x.id === oid), s = D.subscriptions.find(x => x.id === sid); return { plan:s.plan_id, end:s.end_date, up:s.upgraded_at, total:o.total, paid:o.paid_amount, disc:o.discount, ev:o.events.at(-1)?.action, rv:D.plan_reviews[0].status }; }, seed);
ok(af.plan === fx.gold && af.total === 1650 && af.disc === 40 && af.paid === 850 && af.end === '2027-03-01' && !af.up && af.ev === 'plan_corrected' && af.rv === 'changed', 'التصحيح يطابق الباقة وأمر الشراء، والمدة والمدفوع كما هما، وتُغلق الملاحظة: ' + JSON.stringify(af));
ok(!(await p.$('.side [data-revn]')) && !(await p.$('[data-planrev-banner]')), 'تختفي الشارة والتنبيه بعد التصحيح');
const deny = await p.evaluate(async ({ oid, basic, sid }) => { const S = window.__SAMA__.LocalStore, D = S.data, a = D.admins.find(x => x.id === 'demo-admin'), t = async f => { try { await f(); return ''; } catch(e){ return e.message; } }; a.role = 'staff';
  const s = D.subscriptions.find(x => x.id === sid), r = [await t(() => S.fixOrder(oid, { plan_id:basic, reason:'تجربة' })), await t(() => S.changePlan(oid, { plan_id:basic, reason:'تجربة' })), await t(() => S.saveSubscription({ id:sid, trainee_id:s.trainee_id, plan_id:basic, start_date:s.start_date }))]; a.role = 'full'; r.push(await t(() => S.saveOrderMeta(oid, { total:2000, discount_note:'' }))); return r; }, { ...seed, ...fx });
ok(deny.every(Boolean) && /أمر شراء قائم/.test(deny[2]) && /أعلى من سعر الباقة/.test(deny[3]), 'المسؤول العادي ممنوع، والباقة لا تتغير وحدها، والقيمة المخالفة مرفوضة: ' + deny.map(x => x.slice(0, 24)).join(' | '));
ok(errs.length === 0, 'بلا أخطاء صفحة' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close(); process.exit(failed() ? 1 : 0);
