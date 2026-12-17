/* تقييم المتدرب للبرنامج أو الباقة (الخطوة CX؛ فعل rated في دليل المركز الوطني) ↔ …_xapi_conformance.sql
   - ratingDue ↔ rating_due: برنامج صدرت إفادته أو انتهت دفعته، أو باقة انتهت مدتها، ولم يقيّمه بعد.
   - checkRating ↔ student_rate_program: درجة من 1 إلى 5 ونص من 3 إلى 1000 حرف، مرة واحدة. */
import { subEnd } from './qudurat.js';
export const REVIEW_MIN = 3, REVIEW_MAX = 1000;
export const STAR_TXT = ['', 'ضعيف', 'مقبول', 'جيد', 'جيد جدًا', 'ممتاز'];

export function ratingDue(D, tid, today){
  const rated = (kind, ref) => (D.program_ratings || []).some(r => r.trainee_id === tid && r.ref_kind === kind && r.ref_id === ref), out = [], seen = new Set();
  (D.enrollments || []).filter(e => e.trainee_id === tid && e.status !== 'ملغى').forEach(e => {
    const c = (D.cohorts || []).find(x => x.id === e.cohort_id), p = (D.programs || []).find(x => x.id === e.program_id); if(!c || !p || seen.has('p' + p.id)) return;
    const done = (D.certificates || []).some(x => x.enrollment_id === e.id && !x.revoked) || !!c.archived_at || (c.end_date && c.end_date < today);
    if(done && !rated('program', p.id)){ seen.add('p' + p.id); out.push({ trainee_id:tid, ref_kind:'program', ref_id:p.id, name:p.name }); } });
  (D.subscriptions || []).filter(s => s.trainee_id === tid && s.status !== 'cancelled' && s.start_date).forEach(s => {
    const p = (D.plans || []).find(x => x.id === s.plan_id); if(!p || seen.has('s' + p.id)) return;
    const end = s.end_date || subEnd(p, s.start_date);
    if(end && end < today && !rated('plan', p.id)){ seen.add('s' + p.id); out.push({ trainee_id:tid, ref_kind:'plan', ref_id:p.id, name:p.name }); } });
  return out;
}
export function checkRating(f){
  const stars = Number(f.stars), review = String(f.review || '').trim();
  if(!Number.isInteger(stars) || stars < 1 || stars > 5) throw new Error('اختر تقييمًا من 1 إلى 5');
  if(review.length < REVIEW_MIN || review.length > REVIEW_MAX) throw new Error('اكتب رأيك في البرنامج (3 إلى 1000 حرف)');
  return { stars, review };
}
