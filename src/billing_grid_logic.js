/* =====================================================================
   جدول الفوترة (الخطوة DB، طلب المالك 24 ديسمبر): منطق خالص بلا واجهة.
   gridRows: صف لكل طلب باقة بأعمدة ملف الإكسل المشترك (الاسم الرباعي، السجل المدني، الباقة، تاريخ الاشتراك،
   مبلغ الباقة، الدفعة المقدمة، المدفوع، المتبقي، عدد الأقساط المتبقية، مبلغ القسط) ومعها الجوالان والخصم والقسط القادم.
   الاستحقاق يوم 27 من كل شهر ميلادي والتذكير يوم 26 بنص المالك (instMessage ↔ inst_message في …_finance_role.sql).
   parseBillingSheet: يقرأ ملف الإكسل بالعناوين نفسها ويحوّله إلى صفوف admin_import_legacy.
   financeView: ما يراه إدارة الفوترة (↔ finance_data()).
   ===================================================================== */
import { addDays, validSaudiId } from './utils.js';
import { planTotal, TIERS, subEnd } from './qudurat.js';
import { orderRemaining, subOff } from './order_logic.js';
import { orderMismatch } from './billing_logic.js';
import { splitTable, normPhone9, parseDate, TIER_KEYS } from './import_logic.js';

import { payPlan, dueAmountAt } from './pay_schedule.js';

export const DUE_DAY = 27;
const r2 = v => Math.round((+v || 0) * 100) / 100;
const pad = n => String(n).padStart(2, '0');

/* موعد القسط القادم: يوم 27 من هذا الشهر إن لم يمضِ، وإلا من الشهر التالي ↔ inst_due_date */
export function nextDue(today){
  const [y, m, d] = String(today).split('-').map(Number); let Y = y, M = m;
  if(d > DUE_DAY){ M++; if(M > 12){ M = 1; Y++; } }
  return `${Y}-${pad(M)}-${pad(DUE_DAY)}`;
}
export const remindDate = due => addDays(due, -1);
export const tierName = p => p ? (TIERS[p.tier] || p.name || '') : '';
export const fmtAmt = v => String(r2(v));

/* نص الرسالة المعتمد من المالك لولي الأمر (25 ديسمبر، الخطوة DK) ↔ inst_message */
const WD = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'], MN = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export const dueText = due => { const [y, m, d] = String(due).split('-').map(Number); return `يوم ${WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MN[m - 1]} ${y}`; };
export const instMessage = ({ name, plan, amount, due }) => [
  'عزيزي ولي الأمر',
  `نذكركم بقرب موعد الدفعة المستحقة للمركز ${dueText(due)}`,
  `عن المتدرب/ة: (${String(name || '').replace(/\s+/g, ' ').trim()})`,
  `باقة القدرات (${plan})`,
  `مبلغ الدفعة: (${fmtAmt(amount)} ريال)`,
  'وإن سبق لكم السداد أو كان لديكم استفسار، نأمل التواصل مع المركز',
  'مع جزيل شكرنا وتقديرنا',
  'قسم التحصيل - مركز سما القدرات للتدريب'].join('\n');
/* ملاحظة مراجعة مفتوحة توقف التذكير حتى تُغلق ↔ inst_held */
export const heldReview = (D, sid) => (D.plan_reviews || []).find(r => r.subscription_id === sid && r.status === 'open' && r.hold_reminder);

/* مبلغ القسط: مبلغ قسط الباقة، أو المتبقي إن كان أقل أو لم تكن للباقة أقساط */
export function instAmount(o, plan){
  const rem = orderRemaining(o), inst = +plan?.installment_amount || 0;
  return rem > 0 ? r2(inst > 0 ? Math.min(inst, rem) : rem) : 0;
}
export function instLeft(o, plan){
  const rem = orderRemaining(o), inst = +plan?.installment_amount || 0;
  return rem > 0 ? (inst > 0 ? Math.ceil(rem / inst - 1e-9) : 1) : 0;
}

const subOf = (D, o) => o.subscription_id && (D.subscriptions || []).find(s => s.id === o.subscription_id);
const planOf = (D, s) => s && (D.plans || []).find(p => p.id === s.plan_id);

/* من عليه قسط يستحق في تاريخ due ↔ inst_due_rows */
export function dueRows(D, due){
  const out = [];
  for(const o of D.orders || []){
    if(o.kind !== 'plan' || o.approval !== 'approved' || o.cancelled_at) continue;
    const s = subOf(D, o), p = planOf(D, s), t = (D.trainees || []).find(x => x.id === o.trainee_id);
    if(!s || !p || !t || s.status === 'cancelled' || t.is_test) continue;
    if(!(r2(o.total - o.paid_amount) > 0.005) || String(s.created_at || '').slice(0, 10) > due) continue;
    const amount = dueAmountAt(payPlan(o, p, due), due); if(!(amount > 0)) continue;   // دفعة هذا الموعد وما تأخر قبله
    out.push({ o, s, plan:p, t, planName:tierName(p), amount });
  }
  return out;
}

/* لولي الأمر وحده (قرار المالك 25 ديسمبر، الخطوة DJ): إشعارات البوابة يوم 26 بعد التاسعة صباحًا ↔ run_installment_reminders */
export function installmentNotes(D, n){
  const due = addDays(n.date, 1); if(+due.slice(8) !== DUE_DAY || +String(n.hm || '00').slice(0, 2) < 9) return [];
  const verified = id => (D.guardian_links || []).some(l => l.status === 'verified' && l.trainee_id === id), out = [];
  for(const r of dueRows(D, due)){
    if(verified(r.t.id) && !heldReview(D, r.s.id)) out.push({ date:n.date, sender:'system', to:'guardian', trainee_id:r.t.id, kind:'installment', text:instMessage({ name:r.t.full_name, plan:r.planName, amount:r.amount, due }), dedupe_key:`inst:guardian:${r.o.id}:${due}` });
  }
  return out;
}

/* الدفعة المقدمة: أول دفعة مرحَّلة من قبل المنصة، وإلا أول فاتورة سارية للطلب */
export function advanceOf(D, o){
  if(o.opening?.payments?.length) return r2(o.opening.payments[0].amount);
  const inv = (D.invoices || []).filter(i => i.order_id === o.id && i.status === 'issued' && i.doc_type !== 'refund').sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))[0];
  return inv ? r2(inv.paid) : 0;
}
export const ROW_ST = { paid:'مسدد بالكامل', partial:'سداد جزئي', unpaid:'غير مسدد', cancelled:'ملغى', off:'الاشتراك ملغى' };
export const ROW_TONE = { paid:'ok', partial:'warn', unpaid:'bad', cancelled:'g', off:'g' };

export function gridRows(D, today){
  const rows = [];
  for(const o of D.orders || []){
    if(o.approval === 'rejected') continue;
    const t0 = (D.trainees || []).find(x => x.id === o.trainee_id); if(!t0 || t0.is_test) continue;
    if(o.kind !== 'plan'){ rows.push(oneOffRow(D, o, t0)); continue; }   // البرامج ورسوم الشهادات: دفعة كاملة واحدة (قرار المالك)
    const s = subOf(D, o), p = planOf(D, s), t = t0;
    const total = r2(o.total), base = p ? planTotal(p) : r2(total + (+o.discount || 0)), amount = Math.max(base, total), paid = r2(o.paid_amount), off = subOff(o, s), rem = off ? 0 : orderRemaining(o);
    const status = o.cancelled_at ? 'cancelled' : off ? 'off' : total > 0 && paid >= total - 0.005 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
    const pays = off ? [] : payPlan(o, p, today), next = pays[0];
    rows.push({ id:o.id, o, s, plan:p, t, pays, mis:orderMismatch(o, s, p), name:t.full_name || '', nid:t.national_id || '', plan_name:p ? tierName(p) : o.title, plan_id:p?.id || '', section:s?.section || '',
      date:String(o.created_at || s?.created_at || '').slice(0, 10), amount, discount:r2(amount - total), discount_note:o.discount_note || '', advance:advanceOf(D, o), paid, remaining:rem,
      inst_left:pays.length, inst_amount:next ? next.amount : 0, phone:t.phone || '', guardian_phone:t.guardian_phone || '',
      next_due:next ? next.due : '', late:!!next && next.due < today, status, kind:'plan' });
  }
  return rows;
}
/* طلب برنامج أو رسوم شهادة: بلا أقساط ولا موعد 27؛ المتبقي يُدفع كاملًا */
export const KIND_TXT = { plan:'باقة', program:'برنامج تدريبي', certificate:'رسوم شهادة' };
function oneOffRow(D, o, t){
  const enr = (o.enrollment_ids || []).map(id => (D.enrollments || []).find(e => e.id === id)).filter(Boolean), c = enr[0] && (D.cohorts || []).find(x => x.id === enr[0].cohort_id);
  const prog = c && (D.programs || []).find(p => p.id === c.program_id), total = r2(o.total), paid = r2(o.paid_amount), rem = orderRemaining(o);
  const status = o.cancelled_at ? 'cancelled' : total > 0 && paid >= total - 0.005 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
  const amount = r2(total + (+o.discount || 0));
  return { id:o.id, o, s:null, plan:null, t, name:t.full_name || '', nid:t.national_id || '', kind:o.kind,
    plan_name:o.kind === 'program' ? (prog ? `${prog.name}${c?.number ? ` · دفعة ${c.number}` : ''}` : o.title) : String(o.title || '').replace(/^رسوم إصدار شهادة:\s*/, ''),
    plan_id:'', section:t.gender === 'أنثى' ? 'girls' : 'boys', date:String(o.created_at || '').slice(0, 10), amount, discount:r2(amount - total), discount_note:o.discount_note || '',
    advance:advanceOf(D, o), paid, remaining:rem, inst_left:rem > 0 ? 1 : 0, inst_amount:rem, phone:t.phone || '', guardian_phone:t.guardian_phone || '', next_due:'', status };
}
/* الحسابات التي تحتاج مراجعة مالية: ملاحظة مفتوحة أو أمر شراء لا يطابق باقته (عدد الصفوف لا الملاحظات) */
export const needsReview = (D, r) => !!r.mis || !!(r.s && (D.plan_reviews || []).some(x => x.status === 'open' && x.subscription_id === r.s.id));
export function reviewCount(D){
  const plans = new Map((D.plans || []).map(p => [p.id, p])), subs = new Map((D.subscriptions || []).map(s => [s.id, s])), test = new Set((D.trainees || []).filter(t => t.is_test).map(t => t.id));
  const open = new Set((D.plan_reviews || []).filter(x => x.status === 'open').map(x => x.subscription_id));
  return (D.orders || []).filter(o => o.approval !== 'rejected' && !test.has(o.trainee_id) && (open.has(o.subscription_id) || orderMismatch(o, subs.get(o.subscription_id), plans.get(subs.get(o.subscription_id)?.plan_id)))).length;
}
export function gridTotals(rows, due){
  const live = rows.filter(r => r.status !== 'cancelled');
  return { count:live.filter(r => r.status !== 'off').length, amount:r2(live.reduce((a, r) => a + (r.status === 'off' ? r.paid : r.amount), 0)), discount:r2(live.reduce((a, r) => a + (r.status === 'off' ? 0 : r.discount), 0)), paid:r2(live.reduce((a, r) => a + r.paid, 0)),
    remaining:r2(live.reduce((a, r) => a + r.remaining, 0)), due:live.filter(r => r.remaining > 0).length, dueAmount:r2(live.reduce((a, r) => a + (r.pays ? dueAmountAt(r.pays, due || '9999') : 0), 0)) };
}

/* الخصم بالريال مع سبب مكتوب ↔ admin_set_discount */
export function discountApply(o, amount, reason, plan){
  if(!o) throw new Error('الطلب غير موجود');
  if(o.cancelled_at || o.approval === 'rejected') throw new Error('الطلب ملغى أو مرفوض');
  const amt = r2(String(amount ?? '').trim() === '' ? -1 : amount), why = String(reason || '').trim().slice(0, 200);
  if(!(amt >= 0) || !isFinite(amt)) throw new Error('اكتب مبلغ الخصم بالريال (صفر لإلغائه)');
  if(why.length < 3) throw new Error('اكتب سبب الخصم');
  const base = plan ? planTotal(plan) : r2((+o.total || 0) + (+o.discount || 0));   // يشمل خصم الاستيراد السابق ↔ admin_set_discount
  if(amt >= base) throw new Error('الخصم يساوي الرسوم أو يتجاوزها');
  const total = r2(base - amt);
  if(total < (+o.paid_amount || 0)) throw new Error(`الإجمالي بعد الخصم أقل من المدفوع (${+o.paid_amount})`);
  return { discount:amt, total, reason:why };
}

/* ما يراه إدارة الفوترة ↔ finance_data() */
const T_KEYS = ['id', 'national_id', 'full_name', 'phone', 'guardian_phone', 'email', 'gender', 'is_test', 'created_at'];
const EMPTY = ['attendance', 'certificates', 'partners', 'schedule_templates', 'schedule_exceptions', 'sub_attendance', 'checkin_attempts', 'custom_requests', 'audit_logs', 'teachers', 'guardian_links',
  'daily_reports', 'policies', 'policy_acceptances', 'profile_change_requests', 'questions', 'program_requests', 'absence_alerts', 'teacher_contacts', 'packages', 'devices', 'lectures'];
export function financeView(D){
  const pick = (o, ks) => Object.fromEntries(ks.filter(k => k in o).map(k => [k, o[k]]));
  const out = { trainees:(D.trainees || []).map(t => pick(t, T_KEYS)), plans:D.plans || [], subscriptions:D.subscriptions || [], orders:D.orders || [], invoices:D.invoices || [],
    programs:(D.programs || []).map(p => pick(p, ['id', 'name', 'code', 'category', 'price'])), cohorts:(D.cohorts || []).map(c => pick(c, ['id', 'program_id', 'number'])),
    enrollments:(D.enrollments || []).map(e => pick(e, ['id', 'trainee_id', 'cohort_id', 'status', 'created_at'])),
    settings:{ id:1, bank:D.settings?.bank, require_order_approval:D.settings?.require_order_approval },
    actors:D.actors || (D.admins || []).map(a => ({ id:a.id, name:a.name, role:a.role })),
    notifications:(D.notifications || []).filter(x => x.kind === 'installment'), wa_outbox:D.wa_outbox || [], expenses:D.expenses || [], expense_types:D.expense_types || [], plan_reviews:D.plan_reviews || [], finance:true };
  EMPTY.forEach(k => { out[k] = []; });
  return out;
}

/* ---------- استيراد ملف الإكسل بأعمدة الجدول ---------- */
export const SHEET_HEAD = ['اسم المتدرب رباعيًا', 'رقم السجل المدني', 'الباقة المحددة للاشتراك', 'تاريخ الاشتراك', 'المبلغ المحدد للباقة', 'الخصم', 'سبب الخصم', 'الدفعة المقدمة', 'المدفوع', 'المتبقي',
  'عدد الأقساط المتبقية', 'مبلغ دفعة القسط', 'جوال المتدرب', 'جوال ولي الأمر', 'القسط القادم', 'الحالة'];
const AR = '٠١٢٣٤٥٦٧٨٩', lat = v => String(v ?? '').replace(/[٠-٩]/g, d => AR.indexOf(d)).trim();
const num = v => { const m = lat(v).replace(/,/g, '').match(/\d+(\.\d+)?/); return m ? Number(m[0]) : 0; };
/* تاريخ من الإكسل: نص أو رقم تسلسلي */
export const sheetDate = v => { const s = lat(v); if(/^\d{5}(\.\d+)?$/.test(s)){ const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 86400000); return d.toISOString().slice(0, 10); } return parseDate(s); };
export function mapSheetHeader(h){
  const H = h.map(x => lat(x)), f = re => H.findIndex(x => re.test(x));
  const M = { name:f(/اسم/), nid:f(/سجل|هوي/), plan:H.findIndex(x => /باق/.test(x) && !/مبلغ|قيم|سعر/.test(x)), date:f(/تاريخ/), advance:f(/مقدم/), paid:f(/المدفوع/),
    gphone:f(/ولي/), gender:f(/جنس|القسم/), discount:H.findIndex(x => /خصم/.test(x) && !/سبب|ملاحظ/.test(x)), reason:f(/سبب/), email:f(/بريد/) };
  M.phone = H.findIndex((x, i) => /جوال/.test(x) && i !== M.gphone);
  return M;
}
/* table: صفوف (مصفوفات نصوص) من الإكسل أو نص ملصوق؛ ناتج صفوف admin_import_legacy مع errors/notes/exists */
export function parseBillingSheet(table, D, today, gender = 'ذكر'){
  const T = typeof table === 'string' ? splitTable(table) : (table || []).filter(r => r.some(c => String(c ?? '').trim()));
  if(T.length < 2) throw new Error('الملف فارغ أو بلا صف عناوين');
  const M = mapSheetHeader(T[0]);
  for(const [k, l] of [['name', 'اسم المتدرب'], ['nid', 'رقم السجل المدني'], ['plan', 'الباقة المحددة للاشتراك'], ['date', 'تاريخ الاشتراك'], ['phone', 'جوال المتدرب']]) if(M[k] < 0) throw new Error(`عمود «${l}» غير موجود في العناوين`);
  const plans = (D.plans || []).filter(p => p.mode === 'in_person'), seen = new Set(), out = [];
  for(const r of T.slice(1)){
    const g = i => i >= 0 ? String(r[i] ?? '').trim() : '', name = g(M.name).replace(/\s+/g, ' '), nid = lat(g(M.nid)).replace(/\D/g, '');
    if(!nid && name.length < 2) continue;
    const errors = [], notes = [];
    if(name.length < 3) errors.push('الاسم ناقص'); else if(name.split(' ').length < 4) notes.push('الاسم غير رباعي');
    if(!/^[12]\d{9}$/.test(nid)) errors.push('رقم السجل المدني غير صحيح'); else if(seen.has(nid)) errors.push('السجل المدني مكرر في الملف'); else { seen.add(nid); if(!validSaudiId(nid)) notes.push('السجل المدني لا يجتاز فحص الصحة؛ تأكد منه'); }
    const planTxt = g(M.plan), tier = (TIER_KEYS.find(([, re]) => re.test(planTxt)) || [])[0], plan = plans.find(p => p.tier === tier);
    if(!plan) errors.push(`الباقة غير معروفة: ${planTxt || '—'}`);
    const start = sheetDate(g(M.date)); if(!start) errors.push('تاريخ الاشتراك غير مفهوم (اكتبه 2026-10-06 أو 06/10/2026)'); else if(start > today) errors.push('تاريخ الاشتراك في المستقبل');
    const phone = normPhone9(g(M.phone)); if(!phone) errors.push('جوال المتدرب غير صحيح');
    const gp = normPhone9(g(M.gphone)); if(g(M.gphone) && !gp) notes.push(`جوال ولي الأمر غير صحيح: ${g(M.gphone)}`); else if(!gp) notes.push('جوال ولي الأمر غير مسجّل');
    const std = plan ? planTotal(plan) : 0, disc = r2(num(g(M.discount))), why = g(M.reason).slice(0, 200);
    if(disc > 0 && why.length < 3) errors.push('اكتب سبب الخصم'); if(plan && disc >= std) errors.push('الخصم يساوي سعر الباقة أو يتجاوزه');
    const total = r2(std - disc), adv = r2(num(g(M.advance))); let paid = r2(num(g(M.paid)));
    if(!paid && adv) paid = adv;
    if(paid < adv) errors.push('المدفوع أقل من الدفعة المقدمة');
    if(plan && paid > total) errors.push(`المدفوع ${paid} أكثر من مبلغ الباقة ${total}`);
    const payments = []; if(adv > 0) payments.push({ amount:adv, method:'other', label:'الدفعة المقدمة', note:'' }); if(r2(paid - adv) > 0) payments.push({ amount:r2(paid - adv), method:'other', label:'دفعات سابقة', note:'' });
    const gTxt = g(M.gender), gen = /أنث|بنت|بنات|طالبة/.test(gTxt) ? 'أنثى' : /ذكر|بنين|طالب/.test(gTxt) ? 'ذكر' : gender;
    const t = (D.trainees || []).find(x => x.national_id === nid);
    const exists = !!(t && plan && (D.subscriptions || []).some(s => s.trainee_id === t.id && s.plan_id === plan.id && s.status !== 'cancelled'));
    out.push({ full_name:name, national_id:nid, phone, guardian_phone:gp, email:/^\S+@\S+\.\S+$/.test(g(M.email)) ? g(M.email) : '', gender:gen, birth_date:'',
      plan_id:plan?.id || null, tier:tier || '', start_date:start, end_date:plan && start ? subEnd(plan, start) : '', total, paid, remaining:r2(Math.max(0, total - paid)), payments,
      discount_note:disc > 0 ? why : '', notes, errors, exists });
  }
  return out;
}
export const sheetSummary = rows => ({ count:rows.length, ok:rows.filter(r => !r.errors.length && !r.exists).length, bad:rows.filter(r => r.errors.length).length, exists:rows.filter(r => !r.errors.length && r.exists).length });

/* صفوف التصدير بترتيب عناوين الجدول */
export const exportRows = rows => [SHEET_HEAD, ...rows.map(r => [r.name, r.nid, r.plan_name, r.date, r.amount, r.discount, r.discount_note, r.advance, r.paid, r.remaining, r.inst_left, r.inst_amount,
  r.phone, r.guardian_phone, r.next_due, ROW_ST[r.status]])];
