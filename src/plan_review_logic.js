/* =====================================================================
   «تأكد من الباقة» (الخطوة DD، طلب المالك 24 ديسمبر) ↔ …_plan_reviews.sql. منطق خالص.
   فروق الباقة أو حالة الاشتراك بين كشف خارجي والنظام تُسجَّل ملاحظات مراجعة؛ لا تغيّر الاشتراك ولا الباقة ولا المدة.
   تُغلق بقرار: kept «الباقة في النظام صحيحة» أو changed «غُيّرت» (بعد تغيير الباقة فعلًا بالطريق المعتاد).
   ===================================================================== */
export const REVIEW_KIND = { plan:'تأكد من الباقة', status:'تأكد من حالة الاشتراك' };
export const REVIEW_DECISION = { kept:'الباقة في النظام صحيحة', changed:'غُيّرت الباقة' };
export function checkReviewNote(n){ const v = String(n || '').trim().slice(0, 300); if(v.length < 3) throw new Error('اكتب ملاحظة المراجعة'); return v; }
/* الوضع التجريبي: plan_at = الباقة وقت التسجيل (يحفظها مشغّل الخادم) */
export const withPlanAt = (reviews, subs) => reviews.map(r => r.plan_at !== undefined ? r : { ...r, plan_at:subs.find(s => s.id === r.subscription_id)?.plan_id ?? null });
export const openReviews = D => (D.plan_reviews || []).filter(r => r.status === 'open');
export const reviewsOfSub = (D, sid) => (D.plan_reviews || []).filter(r => r.subscription_id === sid);
