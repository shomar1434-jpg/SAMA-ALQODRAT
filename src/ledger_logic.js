/* =====================================================================
   المصروفات ورسوم الشهادات وتقارير الإيرادات والمصروفات (الخطوة DC، طلب المالك 24 ديسمبر). منطق خالص.
   checkExpense ↔ admin_save_expense: النوع (و«أخرى» بنوع مكتوب يُحفظ)، والمبلغ، والتاريخ والوقت، وسبب إلزامي.
   checkCertFee ↔ admin_cert_fee: بيان الشهادة ورسمها المتغير كل مرة.
   financeReport: الإيرادات (الفواتير السارية − الاسترداد، بتاريخ الإصدار) والمصروفات (السارية بتاريخ الصرف)
   لكل بند (الباقات، البرامج، الشهادات، العامة)، والمصروفات حسب النوع، والتدفق النقدي حسب الطريقة،
   والتحصيل الشهري، وأعمار المتأخرات. المدخلات غير خاضعة للضريبة حاليًا (قرار المالك).
   ===================================================================== */
import { PAY_METHODS, orderRemaining, subOff } from './order_logic.js';

export const EXPENSE_BUILTIN = ['إيجار', 'كهرباء وماء', 'أجور مدربين', 'رواتب', 'تسويق', 'أدوات ومطبوعات', 'صيانة', 'رسوم حكومية', 'ضيافة'];
export const OTHER = 'أخرى';
export const LINK_TXT = { general:'مصروف عام', plan:'باقة', cohort:'دفعة برنامج' };
export const BUCKETS = { plan:'باقات القدرات والتحصيلي', program:'البرامج التدريبية', certificate:'رسوم الشهادات', general:'مصروفات عامة' };
const r2 = v => Math.round((+v || 0) * 100) / 100;

/* التاريخ بتوقيت الرياض لطابع زمني */
export const rDate = ts => ts ? new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Riyadh', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date(ts)) : '';
export const rTime = ts => ts ? new Intl.DateTimeFormat('en-GB', { timeZone:'Asia/Riyadh', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).format(new Date(ts)) : '';

/* الأنواع: الثابتة ثم ما كُتب يدويًا، ثم «أخرى» */
export function expenseTypes(D){
  const saved = (D.expense_types || []).map(t => t.name || t), extra = saved.filter(n => !EXPENSE_BUILTIN.includes(n)).sort((a, b) => a.localeCompare(b, 'ar'));
  return [...EXPENSE_BUILTIN, ...extra, OTHER];
}

/* ↔ admin_save_expense */
export function checkExpense(f, nowIso = new Date().toISOString()){
  let type = String(f.type || '').trim(); if(type === OTHER) type = String(f.other_type || '').trim();
  if(type.length < 2 || type.length > 60) throw new Error('اكتب نوع المصروف');
  const amount = r2(String(f.amount ?? '').replace(/[^\d.]/g, ''));
  if(!(amount > 0)) throw new Error('اكتب مبلغ المصروف');
  if(amount > 10000000) throw new Error('المبلغ غير منطقي');
  const reason = String(f.reason || '').trim().slice(0, 500);
  if(reason.length < 3) throw new Error('اكتب لماذا خرج المبلغ');
  const at = f.spent_at ? new Date(f.spent_at) : new Date(nowIso);
  if(isNaN(at)) throw new Error('تاريخ المصروف غير صالح');
  if(at.getTime() > Date.parse(nowIso) + 10 * 60000) throw new Error('تاريخ المصروف في المستقبل');
  if(at.getTime() < Date.parse(nowIso) - 3 * 366 * 86400000) throw new Error('تاريخ المصروف قديم جدًا');
  const method = f.method || 'cash'; if(!PAY_METHODS[method]) throw new Error('طريقة دفع غير صالحة');
  const link_kind = f.link_kind || 'general'; if(!LINK_TXT[link_kind]) throw new Error('ارتباط غير صالح');
  if(f.receipt && (!/^data:image\/(jpeg|png|webp);base64,/.test(f.receipt) || f.receipt.length > 1500000)) throw new Error('صورة الإيصال غير صالحة');
  return { type, amount, reason, spent_at:at.toISOString(), method, ref:String(f.ref || '').trim().slice(0, 80), link_kind, link_id:link_kind === 'general' ? null : (f.link_id || null) };
}
/* ↔ admin_cert_fee */
export function checkCertFee(f){
  if(!f.trainee_id) throw new Error('اختر المتدرب');
  const label = String(f.label || '').trim().slice(0, 120); if(label.length < 3) throw new Error('اكتب بيان الشهادة');
  const amount = r2(String(f.amount ?? '').replace(/[^\d.]/g, '')); if(!(amount > 0) || amount > 100000) throw new Error('اكتب رسم الإصدار بالريال');
  return { trainee_id:f.trainee_id, label, amount };
}

/* البند المالي للطلب أو المصروف */
export const orderBucket = o => o?.kind === 'certificate' ? 'certificate' : o?.kind === 'program' ? 'program' : 'plan';
export const expenseBucket = e => e.link_kind === 'plan' ? 'plan' : e.link_kind === 'cohort' ? 'program' : 'general';
const inRange = (d, r) => !!d && (!r.from || d >= r.from) && (!r.to || d <= r.to);
const monthOf = d => d.slice(0, 7);

/* r = {from, to} بتواريخ الرياض */
export function financeReport(D, r, today){
  const orders = new Map((D.orders || []).map(o => [o.id, o]));
  const inv = (D.invoices || []).filter(i => i.status === 'issued' && inRange(rDate(i.created_at), r));
  const exp = (D.expenses || []).filter(e => e.status !== 'void' && inRange(rDate(e.spent_at), r));
  const B = Object.fromEntries(Object.keys(BUCKETS).map(k => [k, { key:k, label:BUCKETS[k], income:0, refund:0, expense:0 }]));
  const methods = Object.fromEntries(Object.keys(PAY_METHODS).map(k => [k, { key:k, label:PAY_METHODS[k], in:0, out:0 }]));
  const months = {};
  const mrow = m => (months[m] ||= { month:m, income:0, expense:0 });
  for(const i of inv){
    const o = orders.get(i.order_id), b = B[o ? orderBucket(o) : (i.kind === 'certificate' ? 'certificate' : i.kind === 'program' ? 'program' : 'plan')], sign = i.doc_type === 'refund' ? -1 : 1, amt = r2(i.paid);
    if(sign > 0) b.income += amt; else b.refund += amt;
    mrow(monthOf(rDate(i.created_at))).income += sign * amt;
    const lines = (i.lines && i.lines.length) ? i.lines : [{ method:i.method || 'other', amount:amt }];
    for(const l of lines){ const m = methods[l.method] || methods.other; if(sign > 0) m.in += r2(l.amount); else m.out += r2(l.amount); }
  }
  const types = {};
  for(const e of exp){
    const amt = r2(e.amount); B[expenseBucket(e)].expense += amt;
    (types[e.type] ||= { type:e.type, amount:0, count:0 }); types[e.type].amount += amt; types[e.type].count++;
    (methods[e.method] || methods.other).out += amt; mrow(monthOf(rDate(e.spent_at))).expense += amt;
  }
  const buckets = Object.values(B).map(b => ({ ...b, income:r2(b.income), refund:r2(b.refund), expense:r2(b.expense), net:r2(b.income - b.refund - b.expense) }));
  const income = r2(buckets.reduce((a, b) => a + b.income - b.refund, 0)), expense = r2(buckets.reduce((a, b) => a + b.expense, 0));
  // أعمار المتأخرات (اليوم): الطلبات القائمة الموافق عليها بمتبقٍ، حسب عمر الطلب
  const aging = [{ key:'a30', label:'حتى 30 يومًا', amount:0, count:0 }, { key:'a60', label:'31–60 يومًا', amount:0, count:0 }, { key:'a90', label:'61–90 يومًا', amount:0, count:0 }, { key:'a91', label:'أكثر من 90 يومًا', amount:0, count:0 }];
  const tr = new Map((D.trainees || []).map(t => [t.id, t]));
  for(const o of D.orders || []){
    if(o.approval !== 'approved' || o.cancelled_at || tr.get(o.trainee_id)?.is_test) continue;
    if(o.subscription_id && subOff(o, (D.subscriptions || []).find(s => s.id === o.subscription_id))) continue;
    const rem = orderRemaining(o); if(!(rem > 0)) continue;
    const days = Math.max(0, Math.round((Date.parse(today + 'T12:00:00Z') - Date.parse(rDate(o.created_at) + 'T12:00:00Z')) / 86400000));
    const a = aging[days <= 30 ? 0 : days <= 60 ? 1 : days <= 90 ? 2 : 3]; a.amount += rem; a.count++;
  }
  aging.forEach(a => { a.amount = r2(a.amount); });
  return { range:r, income, expense, net:r2(income - expense), buckets,
    types:Object.values(types).map(t => ({ ...t, amount:r2(t.amount) })).sort((a, b) => b.amount - a.amount),
    methods:Object.values(methods).map(m => ({ ...m, in:r2(m.in), out:r2(m.out), net:r2(m.in - m.out) })).filter(m => m.in || m.out),
    months:Object.values(months).map(m => ({ ...m, income:r2(m.income), expense:r2(m.expense), net:r2(m.income - m.expense) })).sort((a, b) => a.month.localeCompare(b.month)),
    aging, overdue:r2(aging.slice(1).reduce((a, x) => a + x.amount, 0)), receivable:r2(aging.reduce((a, x) => a + x.amount, 0)) };
}

/* سجل المصروفات المعروض */
export function expenseRows(D, f = {}){
  const linkName = e => e.link_kind === 'plan' ? ((D.plans || []).find(p => p.id === e.link_id)?.name || 'باقة') : e.link_kind === 'cohort' ? (() => { const c = (D.cohorts || []).find(x => x.id === e.link_id), p = c && (D.programs || []).find(x => x.id === c.program_id); return p ? `${p.name} · دفعة ${c.number}` : 'دفعة برنامج'; })() : 'عام';
  return (D.expenses || []).filter(e => (f.status === 'void' ? e.status === 'void' : f.status === 'all' ? true : e.status !== 'void') && (!f.type || e.type === f.type) && inRange(rDate(e.spent_at), f))
    .map(e => ({ ...e, date:rDate(e.spent_at), time:rTime(e.spent_at), link_name:linkName(e) })).sort((a, b) => String(b.spent_at).localeCompare(String(a.spent_at)));
}
export const expenseTotal = rows => r2(rows.filter(e => e.status !== 'void').reduce((a, e) => a + (+e.amount || 0), 0));
