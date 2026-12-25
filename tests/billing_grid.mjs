// الخطوة DB (طلب المالك 24 ديسمبر): دور «إدارة الفوترة» وجدول الفوترة بأعمدة ملف الإكسل، والخصم بسبب، والاستيراد والتصدير، وتذكير القسط يوم 26
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { serveDist, reporter } from './_server.mjs';
import { nextDue, instMessage, discountApply, parseBillingSheet, installmentNotes, gridRows, instAmount, SHEET_HEAD } from '../src/billing_grid_logic.js';
import { readXlsx, writeXlsx } from '../src/xlsx_lite.js';
import { canSeePage } from '../src/admin_logic.js';
import { makeSaudiId } from '../src/utils.js';
const { ok, failed } = reporter();

// ---------- منطق خالص ----------
ok(nextDue('2026-12-24') === '2026-12-27' && nextDue('2026-12-27') === '2026-12-27' && nextDue('2026-12-28') === '2027-01-27' && nextDue('2026-12-31') === '2027-01-27', 'الاستحقاق يوم 27 من كل شهر ميلادي');
const msg = instMessage({ name:'سارة  أحمد ', plan:'الذهبية', amount:250, due:'2026-12-27' });
ok(msg === 'عزيزي ولي الأمر\nنذكركم بقرب موعد الدفعة المستحقة للمركز يوم الأحد 27 ديسمبر 2026\nعن المتدرب/ة: (سارة أحمد)\nباقة القدرات (الذهبية)\nمبلغ الدفعة: (250 ريال)\nوإن سبق لكم السداد أو كان لديكم استفسار، نأمل التواصل مع المركز\nمع جزيل شكرنا وتقديرنا\nقسم التحصيل - مركز سما القدرات للتدريب', 'نص التذكير المعتمد حرفيًا');
const O = { total:1190, discount:0, paid_amount:690 };
let thrown = ''; try { discountApply(O, 100, ''); } catch(e){ thrown = e.message; }
ok(/سبب الخصم/.test(thrown), 'الخصم بلا سبب مرفوض');
thrown = ''; try { discountApply(O, 600, 'عرض'); } catch(e){ thrown = e.message; }
ok(/أقل من المدفوع/.test(thrown), 'لا يقل الإجمالي بعد الخصم عن المدفوع');
const dA = discountApply(O, 100, 'عرض الإخوة'); ok(dA.total === 1090 && dA.discount === 100, 'الخصم بالريال يحسب الإجمالي');
ok(discountApply({ total:1090, discount:100, paid_amount:0 }, 50, 'تعديل').total === 1140, 'تعديل الخصم من الإجمالي قبل الخصم');
ok(discountApply({ total:2040, discount:0, paid_amount:690 }, 150, 'عرض الإخوة', { reg_fee:690, installments:6, installment_amount:250 }).total === 2040, 'خصم الاستيراد السابق لا يتضاعف (الأساس سعر الباقة)');
ok(instAmount({ total:1190, paid_amount:690 }, { installment_amount:250 }) === 250 && instAmount({ total:1190, paid_amount:1000 }, { installment_amount:250 }) === 190 && instAmount({ total:690, paid_amount:0 }, { installment_amount:0 }) === 690, 'مبلغ القسط: قسط الباقة أو المتبقي');
ok(canSeePage('finance', 'admin-billing') && canSeePage('finance', 'admin-invoices') && canSeePage('finance', 'admin-orders') && !canSeePage('finance', 'admin-trainees') && !canSeePage('finance', 'admin') && !canSeePage('finance', 'admin-qudurat') && canSeePage('owner', 'admin-billing'), 'إدارة الفوترة يرى قسم الفوترة وحده');
const plansU = [{ id:'pg', tier:'gold', mode:'in_person', reg_fee:690, installments:4, installment_amount:250, subjects:['كمي'], duration_unit:'year', duration_value:1 }];
const Dn = { plans:plansU, trainees:[], subscriptions:[], orders:[], guardian_links:[] };
const nid1 = makeSaudiId('1'), nid2 = makeSaudiId('1');
const sheet = [['اسم المتدرب رباعيًا', 'رقم السجل المدني', 'الباقة المحددة للاشتراك', 'تاريخ الاشتراك', 'المبلغ المحدد للباقة', 'الخصم', 'سبب الخصم', 'الدفعة المقدمة', 'المدفوع', 'جوال المتدرب', 'جوال ولي الأمر'],
  ['محمد علي أحمد الزهراني', nid1, 'الذهبية', '45936', '1690', '100', 'عرض الإخوة', '690', '940', '0551112233', '0551112244'],
  ['خالد', '123', 'باقة غريبة', '2030-01-01', '', '', '', '', '', '05', ''],
  ['سعد علي أحمد الغامدي', nid2, 'الذهبية', '2026-10-06', '', '50', '', '', '', '0551112255', '']];
const pr = parseBillingSheet(sheet, Dn, '2026-12-24', 'ذكر');
ok(pr.length === 3 && !pr[0].errors.length && pr[0].start_date === '2025-10-06' && pr[0].total === 1590 && pr[0].paid === 940 && pr[0].payments.length === 2 && pr[0].discount_note === 'عرض الإخوة', 'قراءة صف الإكسل: التاريخ التسلسلي والخصم وسببه والدفعة المقدمة');
ok(pr[1].errors.length >= 3 && pr[2].errors.some(e => /سبب الخصم/.test(e)), 'أخطاء الصفوف تظهر قبل الاستيراد');
// إشعارات البوابة يوم 26 بعد التاسعة
const Dr = { plans:plansU, trainees:[{ id:'t1', full_name:'متدرب', phone:'0551112233' }], guardian_links:[{ trainee_id:'t1', status:'verified' }],
  subscriptions:[{ id:'s1', trainee_id:'t1', plan_id:'pg', status:'active', created_at:'2026-10-06T10:00:00Z' }],
  orders:[{ id:'o1', kind:'plan', approval:'approved', trainee_id:'t1', subscription_id:'s1', total:1690, paid_amount:690 }] };
ok(installmentNotes(Dr, { date:'2026-12-25', hm:'10:00' }).length === 0 && installmentNotes(Dr, { date:'2026-12-26', hm:'08:59' }).length === 0, 'لا تذكير قبل يوم 26 الساعة التاسعة');
const nts = installmentNotes(Dr, { date:'2026-12-26', hm:'10:00' });
ok(nts.length === 1 && nts[0].to === 'guardian' && nts[0].text.startsWith('عزيزي ولي الأمر') && /250 ريال/.test(nts[0].text) && nts[0].dedupe_key === 'inst:guardian:o1:2026-12-27', 'تذكير القسط لولي الأمر وحده يوم 26 بمبلغ القسط');
ok(installmentNotes({ ...Dr, plan_reviews:[{ subscription_id:'s1', status:'open', hold_reminder:true }] }, { date:'2026-12-26', hm:'10:00' }).length === 0 && installmentNotes({ ...Dr, plan_reviews:[{ subscription_id:'s1', status:'kept', hold_reminder:true }] }, { date:'2026-12-26', hm:'10:00' }).length === 1, 'الملاحظة المفتوحة توقف التذكير، وإغلاقها يعيده');
ok(installmentNotes({ ...Dr, guardian_links:[] }, { date:'2026-12-26', hm:'10:00' }).length === 0, 'لا إشعار للمتدرب بلا ولي أمر مرتبط');
const gr = gridRows(Dr, '2026-12-24')[0];
ok(gr.amount === 1690 && gr.paid === 690 && gr.remaining === 1000 && gr.inst_left === 4 && gr.inst_amount === 250 && gr.next_due === '2026-12-27', 'صف الجدول: المبلغ والمدفوع والمتبقي والأقساط والقسط القادم');
// ملف Excel: كتابة وقراءة
const rt = await readXlsx(await writeXlsx([SHEET_HEAD, ['سارة', 1190, 'خصم <عرض> & أخوة']], 'الفوترة').arrayBuffer());
ok(rt[0].join('|') === SHEET_HEAD.join('|') && rt[1][1] === '1190' && rt[1][2] === 'خصم <عرض> & أخوة', 'ملف Excel يُكتب ويُقرأ بالعربية');

// ---------- المتصفح ----------
const { server, origin: U } = serveDist();
const b = await chromium.launch(); const ctx = await b.newContext({ viewport:{ width:1366, height:900 }, acceptDownloads:true }); const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const KEY = 'sama_qudrat_v4', get = () => p.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
await p.goto(U + 'admin/#admin'); await p.waitForSelector('#lf'); await p.fill('[name=p]', '1234'); await p.click('#lfGo'); await p.waitForTimeout(1200);
await p.evaluate(() => { const S = window.__SAMA__.LocalStore; S.data.admins = S.data.admins || [{ id:'demo-admin', email:'admin@demo.local', name:'مدير النظام', role:'owner', active:true, pending:false, self:true }]; S.data.admins.find(a => a.id === 'demo-admin').role = 'finance'; S.data.admins.find(a => a.id === 'demo-admin').name = 'إدارة الفوترة'; S.save(); });
await p.goto(U + 'admin/#admin-qudurat'); await p.waitForTimeout(1500);
ok(/#admin-billing$/.test(p.url()) && await p.isVisible('#bgT, .empty'), 'إدارة الفوترة يُوجَّه إلى جدول الفوترة');
const links = await p.$$eval('.side a[href^="#admin"], .side a[href="#display"]', as => as.map(a => a.getAttribute('href')));
ok(links.length === 5 && links.includes('#admin-expenses') && links.includes('#admin-freports') && links.includes('#admin-billing') && links.includes('#admin-invoices') && links.includes('#admin-orders'), 'القائمة: قسم الفوترة وحده');
ok(/إدارة الفوترة/.test(await p.textContent('.side .ws')), 'الدور ظاهر في رأس القائمة');

// صف جديد
const nid = makeSaudiId('1');
await p.click('#bgNew'); await p.waitForSelector('#bnF');
await p.fill('#bn-name', 'نورة سعد محمد القحطاني'); await p.fill('#bn-nid', nid); await p.fill('#bn-phone', '0559998877'); await p.fill('#bn-gphone', '0559998866'); await p.selectOption('#bn-gender', 'أنثى');
const goldId = await p.$$eval('#bn-plan option', os => os.find(o => /الذهبية/.test(o.textContent))?.value); await p.selectOption('#bn-plan', goldId);
await p.click('#bnS'); await p.waitForSelector('#om-recv', { timeout:8000 }).catch(() => {});
let D = await get(); const tN = D.trainees.find(t => t.national_id === nid), oN = tN && D.orders.find(o => o.trainee_id === tN.id && o.kind === 'plan');
ok(tN && tN.guardian_phone === '0559998866' && oN && oN.approval === 'approved', 'صف جديد: متدرب وجوال ولي الأمر وطلب موافق عليه');
// استلام دفعة وإصدار فاتورة
await p.fill('#opl-a0', '690'); await p.click('#om-recv'); await p.waitForTimeout(900);
D = await get(); let o = D.orders.find(x => x.id === oN.id);
ok(o.paid_amount === 690 && o.payment === 'confirmed' && (D.invoices || []).some(i => i.order_id === o.id && i.status === 'issued' && i.paid === 690), 'إدارة الفوترة يستلم ويصدر الفاتورة');
// الخصم بسبب
await p.waitForSelector('#bc-ds'); await p.fill('#bc-da', '100'); await p.fill('#bc-dr', ''); await p.click('#bc-ds'); await p.waitForTimeout(400);
ok(/سبب الخصم/.test(await p.textContent('#omE')), 'الخصم بلا سبب مرفوض في الواجهة');
await p.fill('#bc-dr', 'عرض الإخوة'); await p.click('#bc-ds'); await p.waitForTimeout(900);
D = await get(); o = D.orders.find(x => x.id === oN.id);
ok(o.discount === 100 && o.total === 1590 && o.discount_note === 'عرض الإخوة' && o.events.some(e => e.action === 'discount'), 'الخصم بالريال وسببه في الطلب وسجله');
ok(await p.isVisible('[data-ev="discount"]'), 'الخصم يظهر في «آخر العمليات»');
await p.click('#om-x');
// التعديل المباشر لجوال المتدرب
const ph = `#bgT tr[data-bgid="${oN.id}"] [data-bf="phone"]`;
await p.fill(ph, '0559990000'); await p.press(ph, 'Tab'); await p.waitForTimeout(900);
D = await get(); ok(D.trainees.find(t => t.id === tN.id).phone === '0559990000', 'تعديل الجوال مباشرة في الجدول');
const rowTxt = await p.textContent(`#bgT tr[data-bgid="${oN.id}"]`);
ok(/^(900|٩٠٠)$/.test((await p.textContent(`#bgT tr[data-bgid="${oN.id}"] [data-rem]`)).trim()), 'المتبقي في الصف بعد الخصم والمدفوع');
{ const headTxt = await p.$$eval('#bgT thead th', ths => ths.map(t => t.textContent.trim()).join('|'));
  ok(['اسم المتدرب رباعيًا', 'السجل المدني', 'الباقة', 'تاريخ الاشتراك', 'مبلغ الباقة', 'الدفعة المقدمة', 'المدفوع', 'المتبقي', 'الأقساط المتبقية', 'مبلغ القسط', 'جوال المتدرب', 'جوال ولي الأمر', 'القسط القادم'].every(h => headTxt.includes(h)), 'أعمدة ملف الإكسل في الجدول'); }
// الإلغاء والاسترداد بسبب
await p.click(`[data-bgop="${oN.id}"]`); await p.waitForSelector('#om-cancel');
await p.fill('#om-cr', 'انسحاب بطلب ولي الأمر'); await p.click('#om-cancel'); await p.waitForSelector('#om-ref', { timeout:8000 });
D = await get(); o = D.orders.find(x => x.id === oN.id); ok(!!o.cancelled_at, 'إدارة الفوترة يلغي الطلب بسبب');
await p.fill('#orf-a0', '690'); await p.fill('#om-rr', 'استرداد كامل'); await p.click('#om-ref'); await p.waitForTimeout(900);
D = await get(); ok((D.invoices || []).some(i => i.order_id === oN.id && i.doc_type === 'refund' && i.paid === 690), 'ويسترد بإشعار استرداد');
if(await p.$('#om-x')) await p.click('#om-x');

// التصدير إلى Excel
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#bgX')]);
const xr = await readXlsx(readFileSync(await dl.path()).buffer);
ok(xr[0].join('|') === SHEET_HEAD.join('|') && xr.length > 1 && /\.xlsx$/.test(dl.suggestedFilename()), 'تصدير جدول الفوترة إلى ملف Excel بالأعمدة نفسها');

// الاستيراد بمعاينة
const nidI = makeSaudiId('1');
const file = Buffer.from(await writeXlsx([['اسم المتدرب رباعيًا', 'رقم السجل المدني', 'الباقة المحددة للاشتراك', 'تاريخ الاشتراك', 'الدفعة المقدمة', 'المدفوع', 'جوال المتدرب', 'جوال ولي الأمر'],
  ['فيصل عبدالله سعيد العمري', nidI, 'الفضية', '2026-11-02', 690, 940, '0557776655', '0557776644'], ['خطأ', '1', 'الفضية', '2026-11-02', '', '', '05', '']], 'الفوترة').arrayBuffer());
await p.click('#bgImp'); await p.waitForSelector('#bi-f');
await p.setInputFiles('#bi-f', { name:'الفوترة.xlsx', mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer:file });
await p.waitForSelector('[data-bisum]');
ok(await p.$$eval('[data-bir="ok"]', x => x.length) === 1 && await p.$$eval('[data-bir="bad"]', x => x.length) === 1, 'معاينة الاستيراد: جاهز وخطأ');
await p.click('#biGo'); await p.waitForTimeout(1200);
D = await get(); const tI = D.trainees.find(t => t.national_id === nidI), oI = tI && D.orders.find(o2 => o2.trainee_id === tI.id);
ok(tI && tI.guardian_phone === '0557776644' && oI && oI.paid_amount === 940 && oI.approval === 'approved', 'الاستيراد ينعكس في النظام بالمدفوع السابق');
ok(await p.isVisible(`#bgT tr[data-bgid="${oI.id}"]`), 'الصف المستورد في الجدول');

// مستحقات يوم 27: رسالة واتساب بنص المالك
await p.click('#bgDue'); await p.waitForTimeout(400);
const hrefs = await p.$$eval('[data-dus]', as => as.map(a => decodeURIComponent(a.getAttribute('href'))));
ok(hrefs.some(h => /wa\.me\/966/.test(h) && h.includes('نذكركم بقرب موعد الدفعة المستحقة للمركز يوم') && h.includes('قسم التحصيل - مركز سما القدرات للتدريب')), 'قائمة المستحقات برسالة واتساب بنص المالك');
ok(hrefs.length > 0 && hrefs.every(h => h.includes('عزيزي ولي الأمر')), 'مستحقات 27 لأولياء الأمور فقط');
await p.click('#duX');
{ const n0 = hrefs.length, oid = await p.evaluate(() => { const S = window.__SAMA__.LocalStore, D = S.data, k = document.querySelector('#bgDue') && D.orders.find(o => o.kind === 'plan' && o.approval === 'approved' && !o.cancelled_at && o.total - o.paid_amount > 0 && D.subscriptions.some(s => s.id === o.subscription_id && s.status !== 'cancelled') && !(D.plan_reviews || []).some(r => r.subscription_id === o.subscription_id)); (D.plan_reviews ||= []).push({ id:'hold1', subscription_id:k.subscription_id, kind:'payment', file_value:'المتبقي 40', source:'اختبار', note:'ملاحظة إيقاف', status:'open', hold_reminder:true, remaining_at:1, created_at:'2026-12-25T10:00:00Z' }); S.save(); return k.id; });
  await p.reload(); await p.waitForTimeout(1200); await p.click('#bgDue'); await p.waitForTimeout(400);
  ok(await p.isVisible('[data-duheld]') && /ملاحظة إيقاف/.test(await p.textContent('[data-duheld]')) && await p.$$eval('[data-dus]', a => a.length) === n0 - 1 && !(await p.$(`[data-du^="${oid}"]`)), 'الموقوف في قائمة منفصلة بلا زر إرسال'); }
await p.click('#duX');

// صفحات خارج الفوترة مرفوضة
await p.goto(U + 'admin/#admin-trainees'); await p.waitForTimeout(1200);
ok(/#admin-billing$/.test(p.url()), 'رابط صفحة خارج الفوترة يعيده إلى جدول الفوترة');
// المالك يرى جدول الفوترة
await p.evaluate(() => { const S = window.__SAMA__.LocalStore; S.data.admins.find(a => a.id === 'demo-admin').role = 'owner'; S.save(); });
await p.goto(U + 'admin/#admin-billing'); await p.reload(); await p.waitForTimeout(1500); if (await p.$('#abaLater')) await p.click('#abaLater');
ok(await p.isVisible('#bgT') && await p.isVisible('.side a[href="#admin-qudurat"]'), 'المالك يرى جدول الفوترة مع بقية القائمة');
// اشتراك ملغى وطلبه قائم (الخطوة DG): لا متبقٍ ولا مستحق في البطاقات والملخص، والمدفوع باقٍ
const cards = async () => (await p.$$eval('#bgCards b', x => x.map(e => e.textContent)));
const T = await p.evaluate(async () => { const S = window.__SAMA__.LocalStore, D = S.data, live = D.orders.filter(o => o.kind === 'plan' && o.approval === 'approved' && !o.cancelled_at && o.subscription_id && !D.trainees.find(t => t.id === o.trainee_id)?.is_test && o.total - o.paid_amount > 0 && D.subscriptions.find(s => s.id === o.subscription_id)?.status !== 'cancelled');
  return live[0] && { oid:live[0].id, sid:live[0].subscription_id, rem:live[0].total - live[0].paid_amount }; });
const num = s => +s.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^0-9.]/g, '');
const c0 = await cards();
await p.evaluate(sid => { const S = window.__SAMA__.LocalStore; S.data.subscriptions.find(s => s.id === sid).status = 'cancelled'; S.save(); }, T.sid);
await p.reload(); await p.waitForTimeout(1500); if (await p.$('#abaLater')) await p.click('#abaLater');
const c1 = await cards();
ok(num(c0[0]) - num(c1[0]) === 1 && num(c0[1]) === num(c1[1]) && num(c0[2]) - num(c1[2]) === T.rem && num(c1[3]) < num(c0[3]), 'البطاقات تستبعد الاشتراك الملغى من العدد والمتبقي والمستحق، والمدفوع باقٍ');
ok(/الاشتراك ملغى/.test(await p.textContent(`#bgT tr[data-bgid="${T.oid}"]`)), 'الصف موسوم «الاشتراك ملغى»');
await p.click(`#bgT tr[data-bgid="${T.oid}"] [data-bgop]`); await p.waitForSelector('[data-off]'); ok(true, 'البطاقة توضح أن الطلب ما زال قائمًا'); await p.keyboard.press('Escape');
ok(errs.length === 0, 'بلا أخطاء صفحة' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close(); process.exit(failed() ? 1 : 0);
