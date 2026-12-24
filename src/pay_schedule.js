/* =====================================================================
   توزيع المتبقي على الشهور (الخطوة DE، قرار المالك 24 ديسمبر) ↔ …_pay_schedule.sql. منطق خالص.
   300 ريال فأقل دفعة واحدة، والأكثر على الشهور بقسط الباقة المعتمد (250؛ و«خصصناها لك» 400 مرة واحدة) والباقي في آخر شهر. الاستحقاق يوم 27.
   orders.pay_schedule = {base, rows:[{due, amount}]}: ما يُدفع بعد base يُسقط الدفعات بالترتيب،
   ومجموع القائم دائمًا = المتبقي. مسؤولة الفوترة تعدّل الشهور والمبالغ (checkSchedule ↔ admin_set_schedule).
   ===================================================================== */
export const ONE_PAY_MAX = 300;
const r2 = v => Math.round((+v || 0) * 100) / 100;
const pad = n => String(n).padStart(2, '0');
export function addMonth(due, n = 1){ const [y, m] = String(due).split('-').map(Number), k = y * 12 + m - 1 + n; return `${Math.floor(k / 12)}-${pad(k % 12 + 1)}-27`; }
/* القسط القادم: 27 هذا الشهر إن لم يمضِ، وإلا التالي ↔ inst_due_date */
export const firstDue = today => +String(today).slice(8, 10) > 27 ? addMonth(today) : addMonth(today, 0);
export const payChunk = inst => +inst > 0 ? +inst : 250;
export function payAuto(rem, first, chunk){
  const out = []; let m = r2(rem), d = first;
  while(m > 0.005){ const a = m <= ONE_PAY_MAX ? m : Math.min(m, chunk); out.push({ due:d, amount:r2(a) }); m = r2(m - a); d = addMonth(d); }
  return out;
}
/* توزيع متساوٍ على n شهور، والكسر في آخرها */
export function payEven(rem, first, n){
  const k = Math.max(1, Math.min(24, Math.floor(+n) || 1)), per = Math.floor(r2(rem) / k);
  return Array.from({ length:k }, (_, i) => ({ due:addMonth(first, i), amount:i === k - 1 ? r2(rem - per * (k - 1)) : per }));
}
export function payPlan(o, plan, today){
  const rem = r2(Math.max(0, (+o?.total || 0) - (+o?.paid_amount || 0))); if(rem <= 0.005 || o.cancelled_at) return [];
  const chunk = payChunk(plan?.installment_amount), S = o.pay_schedule; if(!S?.rows) return payAuto(rem, firstDue(today), chunk);
  let used = Math.max(0, (+o.paid_amount || 0) - (+S.base || 0)), s = 0, last = null; const out = [];
  for(const x of S.rows){ let a = +x.amount; last = x.due; if(used >= a){ used -= a; continue; } a = Math.min(a - used, rem - s); used = 0; if(a > 0.005){ out.push({ due:x.due, amount:r2(a) }); s += a; } }
  if(rem - s > 0.005){ const f = firstDue(today), nx = last ? addMonth(last) : f; out.push(...payAuto(rem - s, nx > f ? nx : f, chunk)); }
  return out;
}
/* ما يستحق حتى تاريخ due (وما تأخر قبله) */
export const dueAmountAt = (rows, due) => r2(rows.filter(x => x.due <= due).reduce((a, x) => a + x.amount, 0));
export function checkSchedule(rows, rem, today){
  if(!Array.isArray(rows) || !rows.length || rows.length > 24) throw new Error('أضف دفعة واحدة على الأقل');
  let prev = '', s = 0;
  const out = rows.map(x => { const a = r2(x.amount), d = String(x.due || '');
    if(!/^\d{4}-\d{2}-27$/.test(d) || !(a > 0)) throw new Error('اكتب شهر كل دفعة ومبلغها');
    if(d.slice(0, 7) < String(today).slice(0, 7)) throw new Error('الاستحقاق يوم 27 من شهر قادم');
    if(d <= prev) throw new Error('رتّب الشهور دون تكرار');
    prev = d; s = r2(s + a); return { due:d, amount:a }; });
  if(Math.abs(s - r2(rem)) > 0.005) throw new Error(`مجموع الدفعات (${s}) لا يساوي المتبقي (${r2(rem)})`);
  return out;
}
/* أول استلام بلا توزيع: من 27 الشهر التالي ↔ مشغّل orders_pay_schedule */
export function afterPay(o, prior, plan, today){
  if(o.kind !== 'plan' || o.pay_schedule || o.cancelled_at || !(+o.paid_amount > +prior) || !(o.total - o.paid_amount > 0.005)) return;
  o.pay_schedule = { base:+o.paid_amount, rows:payAuto(o.total - o.paid_amount, addMonth(today), payChunk(plan?.installment_amount)) };
}
