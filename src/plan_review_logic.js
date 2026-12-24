/* =====================================================================
   «تأكد من الباقة» (الخطوة DD، طلب المالك 24 ديسمبر) ↔ …_plan_reviews.sql. منطق خالص.
   فروق الباقة أو حالة الاشتراك بين كشف خارجي والنظام تُسجَّل ملاحظات مراجعة؛ لا تغيّر الاشتراك ولا الباقة ولا المدة.
   تُغلق بقرار: kept «الباقة في النظام صحيحة» أو changed «غُيّرت» (بعد تغيير الباقة فعلًا بالطريق المعتاد).
   ===================================================================== */
export const REVIEW_KIND = { plan:'تأكد من الباقة', status:'تأكد من حالة الاشتراك', payment:'راجع المدفوعات' };
export const REVIEW_DECISION = { kept:'الباقة في النظام صحيحة', changed:'غُيّرت الباقة' };
/* نص القرار بحسب نوع الملاحظة (الخطوة DF: «راجع المدفوعات» ↔ …_payment_reviews.sql) */
const DEC = { status:{ kept:'الحالة في النظام صحيحة' }, payment:{ kept:'المدفوع في النظام صحيح', changed:'صُحّحت المدفوعات' } };
export const decisionText = (kind, dec) => DEC[kind]?.[dec] || REVIEW_DECISION[dec];
/* المتبقي على طلبات الاشتراك القائمة ↔ sub_remaining */
export const subRemaining = (orders, sid) => (orders || []).filter(o => o.subscription_id === sid && o.kind === 'plan' && !o.cancelled_at).reduce((n, o) => n + (+o.total || 0) - (+o.paid_amount || 0), 0);
export function checkReviewNote(n){ const v = String(n || '').trim().slice(0, 300); if(v.length < 3) throw new Error('اكتب ملاحظة المراجعة'); return v; }
/* الوضع التجريبي: plan_at = الباقة وقت التسجيل (يحفظها مشغّل الخادم) */
export const withPlanAt = (reviews, subs, orders) => reviews.map(r => ({ ...r, plan_at:r.plan_at !== undefined ? r.plan_at : subs.find(s => s.id === r.subscription_id)?.plan_id ?? null, remaining_at:r.remaining_at !== undefined ? r.remaining_at : subRemaining(orders, r.subscription_id) }));
export const openReviews = D => (D.plan_reviews || []).filter(r => r.status === 'open');
export const reviewsOfSub = (D, sid) => (D.plan_reviews || []).filter(r => r.subscription_id === sid);
