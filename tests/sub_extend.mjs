// الخطوة CY (طلب المالك 20 ديسمبر): الجلسات المضافة والترقية لأي مسؤول من «تعديل الاشتراك»، ووسما المتدرب
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
const { ok, failed } = reporter();
const { server, origin: U } = serveDist();
const b = await chromium.launch(); const p = await (await b.newContext({ viewport:{ width:1280, height:900 } })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const KEY = 'sama_qudrat_v4';
await p.goto(U + 'admin/#admin-qudurat'); await p.waitForSelector('#lf'); await p.fill('[name=p]', '1234'); await p.click('#lfGo'); await p.waitForTimeout(1200);
const get = () => p.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);

// جدول البنين: الأحد والثلاثاء والخميس فقط؛ اشتراك بنين بدأ، نهايته الأحد 2027-01-03، ومسؤول عادي (staff)
const subId = await p.evaluate(k => { const D = JSON.parse(localStorage.getItem(k));
  D.admins.find(a => a.id === 'demo-admin').role = 'staff';
  D.schedule_exceptions = []; D.schedule_templates = [0, 2, 4].map(dow => ({ id:'b' + dow, section:'boys', dow, start:'16:00', end:'18:00' })).concat([{ id:'g6', section:'girls', dow:6, start:'16:00', end:'18:00' }]);
  const s = D.subscriptions.find(x => x.section === 'boys' && x.status !== 'cancelled' && !D.trainees.find(t => t.id === x.trainee_id)?.is_test);
  D.orders = D.orders || [];
  if (!D.orders.some(o => o.subscription_id === s.id && o.kind === 'plan')) D.orders.push({ id:'ord-ext', number:'SAMA-2026-009999', kind:'plan', trainee_id:s.trainee_id, subscription_id:s.id, enrollment_ids:[], title:'باقة', total:690, due_now:500, paid_amount:500, payment:'confirmed', approval:'approved', events:[], version:1, created_at:new Date().toISOString() });
  D.orders.filter(o => o.subscription_id === s.id).forEach(o => { o.cancelled_at = null; o.approval = 'approved'; o.total = 690; o.discount = 0; o.discount_note = ''; o.paid_amount = Math.min(o.paid_amount || 0, 690); });
  s.start_date = '2026-10-06'; s.end_date = '2027-01-03'; s.status = 'active'; s.extra_sessions = 0; s.upgraded_at = null; s.prev_plan_id = null;
  { const lo = D.plans.filter(x => x.mode === 'in_person' && x.tier !== 'custom').sort((a, b) => (a.reg_fee + a.installments * a.installment_amount) - (b.reg_fee + b.installments * b.installment_amount))[0]; s.plan_id = lo.id; }   // البيانات عشوائية: ابدأ من الأقل سعرًا ليكون التغيير ترقية دائمًا
  localStorage.setItem(k, JSON.stringify(D)); return s.id; }, KEY);
await p.reload(); await p.waitForTimeout(1000); if (await p.$('#abaLater')) await p.click('#abaLater');
await p.selectOption('#qst', 'all').catch(() => {}); await p.waitForTimeout(300);
const openEdit = async () => { await p.click(`[data-se="${subId}"]`); await p.waitForSelector('#smExt'); };
await openEdit();
ok(/تمديد أو ترقية/.test(await p.textContent('#smExt')) && await p.isVisible('#sm-exP') && !(await p.$('#sm-up')) && await p.isVisible('[data-upno]') && await p.isVisible('[data-lockplan]'), 'المسؤول العادي يضيف الجلسات ولا يغيّر الباقة، وخانة الباقة مقفلة مع أمر الشراء');
for (let i = 0; i < 3; i++) await p.click('#sm-exP');
ok(/[٣3]/.test(await p.textContent('#sm-exN')) && /إضافة\s*[٣3]/.test(await p.textContent('#sm-exPv')), 'العداد ومعاينة النهاية الجديدة');
await p.fill('#sm-exR', 'تعويض'); await p.click('#sm-exGo'); await p.waitForTimeout(800);
let D = await get(), s = D.subscriptions.find(x => x.id === subId);
// بعد الأحد 3 يناير: الثلاثاء 5، الخميس 7، الأحد 10
ok(s.extra_sessions === 3 && s.end_date === '2027-01-10', '3 جلسات تُضاف حسب جدول القسم (تُتخطى الأيام بلا جلسة)');
ok((D.sub_extensions || []).some(x => x.subscription_id === subId && x.sessions_before === 0 && x.sessions_after === 3 && x.old_end === '2027-01-03' && x.new_end === '2027-01-10'), 'تُسجَّل الإضافة في سجل الجلسات المضافة');
ok(/[٣3]\s*جلسات مضافة/.test(await p.textContent(`tr:has([data-se="${subId}"]) [data-subtag="extra"]`)), 'وسم «جلسات مضافة» بجانب اسم المتدرب');
// إنقاص جلسة يرجع النهاية جلسة واحدة
await openEdit(); await p.click('#sm-exM'); await p.click('#sm-exGo'); await p.waitForTimeout(800);
D = await get(); s = D.subscriptions.find(x => x.id === subId);
ok(s.extra_sessions === 2 && s.end_date === '2027-01-07', 'الإنقاص يرجع النهاية بالفرق');
// حفظ النافذة لا يضيّع الجلسات المضافة
await openEdit(); await p.click('#smS'); await p.waitForTimeout(800);
D = await get(); s = D.subscriptions.find(x => x.id === subId);
const plan = D.plans.find(x => x.id === s.plan_id);
ok(s.extra_sessions === 2 && s.end_date > '2026-10-06', 'حفظ «تعديل الاشتراك» يبقي الجلسات المضافة');
// الترقية لمدير النظام والمالك وإدارة الفوترة (الخطوة DH)
await p.evaluate(k => { const D = JSON.parse(localStorage.getItem(k)); D.admins.find(a => a.id === 'demo-admin').role = 'full'; localStorage.setItem(k, JSON.stringify(D)); }, KEY); await p.reload(); await p.waitForTimeout(1000); if (await p.$('#abaLater')) await p.click('#abaLater'); await p.selectOption('#qst', 'all').catch(() => {}); await p.waitForTimeout(300);
await openEdit();
const target = await p.$$eval('#sm-up option', os => os.filter(o => o.value).sort((a, b) => +b.dataset.t - +a.dataset.t)[0]?.value);
await p.selectOption('#sm-up', target); await p.fill('#sm-upr', 'رغبة المتدرب'); await p.click('#sm-upGo'); await p.waitForSelector('#smExt', { state:'detached', timeout:8000 }).catch(() => {}); await p.waitForTimeout(600);
D = await get(); s = D.subscriptions.find(x => x.id === subId);
ok(s.plan_id === target && s.upgraded_at && s.prev_plan_id === plan.id && s.extra_sessions === 2, 'مدير النظام يرقّي الباقة ويُحفظ وسم الترقية مع الجلسات المضافة');
await p.waitForSelector(`tr:has([data-se="${subId}"]) [data-subtag="upgrade"]`, { timeout:8000 }).catch(async () => console.log('DBG', await p.evaluate(id => { const r = document.querySelector(`[data-se="${id}"]`)?.closest('tr'); return r ? r.innerText.slice(0, 300) : 'no-row ' + document.querySelectorAll('[data-se]').length + ' ' + (document.querySelector('#qst')?.value); }, subId)));
ok(/تمت الترقية/.test(await p.textContent(`tr:has([data-se="${subId}"]) [data-subtag="upgrade"]`)), 'وسم «تمت الترقية» بجانب اسم المتدرب');
const o = D.orders.find(x => x.subscription_id === subId);
ok(o && (o.events || []).some(e => e.action === 'plan_changed'), 'الترقية تُسجَّل في سجل الطلب');
// المسؤول العادي لا يرى الإلغاء والاسترداد في نافذة الطلب لكنه يرى تغيير الباقة
await p.goto(U + 'admin/#admin-orders'); await p.waitForTimeout(900); if (await p.$('#abaLater')) await p.click('#abaLater');
ok(errs.length === 0, 'بلا أخطاء صفحة' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close(); process.exit(failed() ? 1 : 0);
