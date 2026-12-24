/* =====================================================================
   الجلسات المضافة وترقية الباقة (الخطوة CY، طلب المالك 20 ديسمبر)
   «جلسات مضافة»: عدد جلسات مجانية تُضاف بعد آخر يوم في باقة المتدرب حسب جدول قسمه (البنون/البنات)،
   وتُتخطى الأيام بلا جلسة. العدد المحفوظ subscriptions.extra_sessions هو الإجمالي، وتغييره يحرّك النهاية
   بالفرق فقط (زيادة أو إنقاص). لأي مسؤول، ويُسجَّل في sub_extensions. ↔ …_sub_extend_upgrade.sql
   (shift_sessions، admin_extend_subscription).
   الوسوم: «+N جلسات مضافة» و«تمت الترقية» (subscriptions.upgraded_at/prev_plan_id من تغيير الباقة).
   ===================================================================== */
import { addDays, fmtNum } from './utils.js';
import { sessionOn, subEnd, planTotal } from './qudurat.js';

export const MAX_EXTRA = 60;
const LIMIT = 400;

/* نقل تاريخ النهاية k جلسة لقسمه: موجب = الجلسة رقم k بعد النهاية، سالب = الرجوع k جلسة ↔ shift_sessions */
export function shiftSessions(D, section, end, k){
  if(!end || !k) return end;
  let n = end;
  if(k > 0){ let c = 0; const lim = addDays(end, LIMIT); while(c < k && n < lim){ n = addDays(n, 1); if(sessionOn(D, section, n)) c++; } return n; }
  const lim = addDays(end, -LIMIT);
  while(n > lim && !sessionOn(D, section, n)) n = addDays(n, -1);     // آخر جلسة لا تتجاوز النهاية
  for(let c = 0; c < -k && n > lim; c++){ n = addDays(n, -1); while(n > lim && !sessionOn(D, section, n)) n = addDays(n, -1); }
  return n;
}

/* التحقق من العدد الجديد ↔ admin_extend_subscription */
export function checkExtra(s, extra){
  const v = Number(extra);
  if(!Number.isInteger(v) || v < 0 || v > MAX_EXTRA) throw new Error(`عدد الجلسات المضافة من 0 إلى ${MAX_EXTRA}`);
  if(!s || s.status === 'cancelled') throw new Error('الاشتراك ملغى');
  if(!s.start_date) throw new Error('تُضاف الجلسات بعد بدء الاشتراك (أول حضور أو تاريخ بداية)');
  if(v === (Number(s.extra_sessions) || 0)) throw new Error('لم يتغيّر عدد الجلسات المضافة');
  return v;
}

/* معاينة النهاية الجديدة قبل الحفظ */
export function extendPreview(D, s, extra){
  const plan = (D.plans || []).find(p => p.id === s.plan_id), cur = Number(s.extra_sessions) || 0;
  const old_end = s.end_date || (s.start_date ? subEnd(plan, s.start_date) : null), delta = (Number(extra) || 0) - cur;
  const new_end = old_end ? shiftSessions(D, s.section, old_end, delta) : null;
  return { old_end, new_end, delta, before:cur, after:Number(extra) || 0 };
}

/* هل تغيير الباقة ترقية؟ (الجديدة أعلى سعرًا من السابقة) */
export function wasUpgrade(D, s){
  if(!s?.upgraded_at) return false;
  const prev = (D.plans || []).find(p => p.id === s.prev_plan_id), now = (D.plans || []).find(p => p.id === s.plan_id);
  return !prev || !now || planTotal(now) >= planTotal(prev);
}

/* وسوم المتدرب في القوائم */
export function subTags(D, s){
  const out = [], n = Number(s?.extra_sessions) || 0;
  if(n > 0) out.push({ key:'extra', text:`+${fmtNum(n)} ${n === 1 ? 'جلسة مضافة' : n === 2 ? 'جلستان مضافتان' : n <= 10 ? 'جلسات مضافة' : 'جلسة مضافة'}`, tone:'info' });
  if(s?.upgraded_at) out.push({ key:'upgrade', text: wasUpgrade(D, s) ? 'تمت الترقية' : 'تغيّرت الباقة', tone:'ok' });
  // «تأكد من الباقة» (الخطوة DD): ملاحظة مراجعة مفتوحة، لا تغيّر شيئًا
  for(const r of (D?.plan_reviews || [])) if(r.subscription_id === s?.id && r.status === 'open') out.push({ key:'review', text: r.kind === 'status' ? 'تأكد من حالة الاشتراك' : r.kind === 'payment' ? 'راجع المدفوعات' : 'تأكد من الباقة', tone:'warn' });
  return out;
}
