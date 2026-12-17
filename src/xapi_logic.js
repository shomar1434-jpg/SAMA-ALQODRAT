/* =====================================================================
   الربط مع المنصة الوطنية للتعليم الإلكتروني FutureX بمعيار xAPI (الخطوة CQ، طلب المالك 11 ديسمبر).
   - checkElearning ↔ reg_elearning_check: البرنامج أو الباقة «المرخّصة إلكترونيًا» تُلزم الجنسية والبريد وتاريخ الميلاد.
   - xapiOutboxLocal ↔ admin_xapi_outbox: أحداث التسجيل في البرامج والباقات المرخّصة (لغير الحسابات التجريبية).
   - buildRegistered: يبني عبارة «registered» وفق دليل ملف NELC، ويعيد ما ينقصها (issues) قبل أي إرسال.
   لا إرسال هنا: الإرسال من الخادم فقط في خطوة لاحقة، بعد أن يمنح المركز الوطني بيانات الربط.
   ===================================================================== */
import { isCohortKey, keyCohort, keyParts, courseTeacherIds, courseOutline } from './course_logic.js';
import { attendedSeconds, creditNeeded, liveMinPct, watchNeed } from './live_attendance.js';
export const FX_MODES = { preview:'معاينة (لا إرسال)', sandbox:'بيئة الاختبار', production:'الإنتاج' };
export const FX_STATUS = { preview:'معاينة', pending:'بانتظار الإرسال', sent:'أُرسلت', failed:'فشلت', skipped:'متجاوزة' };
export const NATIONALITIES = ['السعودية','اليمن','مصر','السودان','الأردن','سوريا','فلسطين','باكستان','الهند','بنغلاديش','الفلبين','إندونيسيا','إثيوبيا','إريتريا','الصومال','تشاد','نيجيريا','أخرى'];
const EMAIL_RX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const NAT_MAX = 40;

/* هل الهدف مرخّص إلكترونيًا؟ (برنامج، أو باقة برامج فيها مرخّص، أو باقة قدرات) ↔ أول reg_elearning_check */
export function isElearningTarget(D, f){
  if(!f) return false;
  if(f.plan_id) return !!(D.plans || []).find(p => p.id === f.plan_id)?.elearning_licensed;
  if(f.package_id){ const k = (D.packages || []).find(x => x.id === f.package_id); return !!k && (k.program_ids || []).some(id => (D.programs || []).find(p => p.id === id)?.elearning_licensed); }
  return !!(D.programs || []).find(p => p.id === f.program_id)?.elearning_licensed;
}
/* هل للمتدرب خدمة قائمة مرخّصة إلكترونيًا؟ (لمراجعة البيانات: الجنسية وتاريخ الميلاد مطلوبان له) */
export function traineeInElearning(D, t){
  return (D.enrollments || []).some(e => e.trainee_id === t.id && e.status !== 'ملغى' && (D.programs || []).find(p => p.id === e.program_id)?.elearning_licensed)
    || (D.subscriptions || []).some(x => x.trainee_id === t.id && x.status !== 'cancelled' && (D.plans || []).find(p => p.id === x.plan_id)?.elearning_licensed);
}
/* ↔ reg_elearning_check: نفس الرسائل */
export function checkElearning(f, licensed){
  if(!licensed) return false;
  const n = String(f.nationality || '').trim();
  if(!n) throw new Error('الجنسية مطلوبة للتسجيل في هذا البرنامج');
  if(n.length > NAT_MAX) throw new Error('الجنسية غير صحيحة');
  if(!EMAIL_RX.test(String(f.email || '').trim().toLowerCase())) throw new Error('البريد الإلكتروني مطلوب للتسجيل في هذا البرنامج');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(f.birth_date || ''))) throw new Error('تاريخ الميلاد مطلوب للتسجيل في هذا البرنامج');
  return true;
}

/* أحداث الطابور محليًا (الوضع التجريبي) بشكل ردّ admin_xapi_outbox نفسه */
export function xapiOutboxLocal(D, limit = 300){
  const s = D.settings || {}, fx = s.futurex || { mode:'preview' }, st = fx.mode && fx.mode !== 'preview' ? 'pending' : 'preview';
  const tOf = id => (D.trainees || []).find(t => t.id === id), contact = id => (D.teacher_contacts || []).find(c => c.teacher_id === id)?.email || '';
  const person = t => ({ id:t.id, national_id:t.national_id, full_name:t.full_name, phone:t.phone, email:t.email || '', nationality:t.nationality || '', birth_date:t.birth_date || '' });
  const rows = [];
  (D.enrollments || []).forEach(e => { const p = (D.programs || []).find(x => x.id === e.program_id), t = tOf(e.trainee_id);
    if(!p?.elearning_licensed || !t || t.is_test) return;
    const c = (D.cohorts || []).find(x => x.id === e.cohort_id), te = c && (D.teachers || []).find(x => x.id === c.teacher_id);
    rows.push({ id:'x-' + e.id, verb:'registered', status:st, attempts:0, last_error:null, occurred_at:e.created_at, created_at:e.created_at, sent_at:null, ref_kind:'program', trainee:person(t),
      object:{ id:p.id, code:p.code || ('p' + (p.accreditation_no || p.id)), name:p.name, description:p.description || '', hours:p.hours ?? null, instructor:{ name:te?.full_name || c?.trainer || '', email:te ? contact(te.id) : '' } } }); });
  (D.subscriptions || []).forEach(x => { const p = (D.plans || []).find(y => y.id === x.plan_id), t = tOf(x.trainee_id);
    if(!p?.elearning_licensed || !t || t.is_test) return;
    rows.push({ id:'x-' + x.id, verb:'registered', status:st, attempts:0, last_error:null, occurred_at:x.created_at, created_at:x.created_at, sent_at:null, ref_kind:'plan', trainee:person(t),
      object:{ id:p.id, code:p.id, name:p.name, description:p.summary || '', hours:p.hours ?? null, instructor:null } }); });
  /* attended ↔ live_credit: محاضرة بلغ فيها المتدرب نسبة الحضور، في دفعة برنامج مرخّص أو لمقرر باقة مرخّصة */
  const segs = D.live_attendance || [], pct = liveMinPct(s), teacherOf = id => (D.teachers || []).find(x => x.id === id);
  const pairs = [...new Set(segs.map(x => x.lecture_id + '|' + x.trainee_id))].map(k => k.split('|'));
  pairs.forEach(([lid, tid]) => { const l = (D.lectures || []).find(x => x.id === lid), t = tOf(tid); if(!l || !t || t.is_test) return;
    const secs = attendedSeconds(segs, lid, tid); if(!creditNeeded(l, secs, pct)) return;
    const at = segs.filter(x => x.lecture_id === lid && x.trainee_id === tid).map(x => x.left_at).sort().at(-1), te = teacherOf(l.teacher_id), ins = { name:te?.full_name || '', email:te ? contact(te.id) : '' };
    const lecture = { id:l.id, title:l.title, starts_at:l.starts_at, minutes:l.minutes, seconds:secs }, module = { key:l.cohort_id || l.subject || '' };
    if(l.cohort_id){ const c = (D.cohorts || []).find(x => x.id === l.cohort_id), p = c && (D.programs || []).find(x => x.id === c.program_id);
      if(!p?.elearning_licensed || !(D.enrollments || []).some(e => e.cohort_id === c.id && e.trainee_id === tid && e.status !== 'ملغى')) return;
      rows.push({ id:'xa-' + lid + '-' + tid, verb:'attended', status:st, attempts:0, last_error:null, occurred_at:at, created_at:at, sent_at:null, ref_kind:'program', trainee:person(t), lecture, module,
        object:{ id:p.id, code:p.code || ('p' + (p.accreditation_no || p.id)), name:p.name, description:p.description || '', hours:p.hours ?? null, instructor:ins } }); return; }
    const sub = (D.subscriptions || []).find(x => x.trainee_id === tid && ['pending', 'active'].includes(x.status) && x.section === l.section && (x.subjects || []).includes(l.subject) && (D.plans || []).find(y => y.id === x.plan_id)?.elearning_licensed);
    const p = sub && (D.plans || []).find(y => y.id === sub.plan_id); if(!p) return;
    rows.push({ id:'xa-' + lid + '-' + tid, verb:'attended', status:st, attempts:0, last_error:null, occurred_at:at, created_at:at, sent_at:null, ref_kind:'plan', trainee:person(t), lecture, module,
      object:{ id:p.id, code:p.id, name:p.name, description:p.summary || '', hours:p.hours ?? null, instructor:ins } }); });
  /* ↔ xapi_lecture_ref: سياق الترخيص لمتدرب في محاضرة (دفعة برنامج مرخّص أو باقة مرخّصة للمقرر) */
  const refOf = (l, tid) => { const ins = (te => ({ name:te?.full_name || '', email:te ? contact(te.id) : '' }))(teacherOf(l.teacher_id));
    if(l.cohort_id){ const c = (D.cohorts || []).find(x => x.id === l.cohort_id), p = c && (D.programs || []).find(x => x.id === c.program_id);
      if(!p?.elearning_licensed || !(D.enrollments || []).some(e => e.cohort_id === c.id && e.trainee_id === tid && e.status !== 'ملغى')) return null;
      return { ref_kind:'program', object:{ id:p.id, code:p.code || ('p' + (p.accreditation_no || p.id)), name:p.name, description:p.description || '', hours:p.hours ?? null, instructor:ins } }; }
    const sub = (D.subscriptions || []).find(x => x.trainee_id === tid && ['pending', 'active'].includes(x.status) && x.section === l.section && (x.subjects || []).includes(l.subject) && (D.plans || []).find(y => y.id === x.plan_id)?.elearning_licensed);
    const p = sub && (D.plans || []).find(y => y.id === sub.plan_id);
    return p ? { ref_kind:'plan', object:{ id:p.id, code:p.id, name:p.name, description:p.summary || '', hours:p.hours ?? null, instructor:ins } } : null; };
  /* watched ↔ student_watch_progress: 90٪ من مدة التسجيل */
  (D.recording_views || []).forEach(v => { const l = (D.lectures || []).find(x => x.id === v.lecture_id), t = tOf(v.trainee_id);
    if(!l || !t || t.is_test || l.test_only || !v.total || v.seconds < watchNeed(v.total)) return; const ctx = refOf(l, t.id); if(!ctx) return;
    rows.push({ id:'xw-' + l.id + '-' + t.id, verb:'watched', status:st, attempts:0, last_error:null, occurred_at:v.updated_at, created_at:v.updated_at, sent_at:null, trainee:person(t), ...ctx, module:{ key:l.cohort_id || l.subject || '' },
      lecture:{ id:l.id, title:l.title, starts_at:l.starts_at, minutes:l.minutes, seconds:v.seconds, total:v.total } }); });
  /* attempted ↔ xapi_enqueue_attempt: اختبار مصحَّح لمتدرب في باقة مرخّصة لمقرره */
  (D.submissions || []).forEach(x => { const a = (D.assignments || []).find(y => y.id === x.assignment_id), t = tOf(x.trainee_id);
    if(x.status !== 'graded' || !a || a.kind !== 'quiz' || !t || t.is_test) return;
    const sub = (D.subscriptions || []).find(y => y.trainee_id === t.id && ['pending', 'active'].includes(y.status) && y.section === a.section && (y.subjects || []).includes(a.subject) && (D.plans || []).find(z => z.id === y.plan_id)?.elearning_licensed);
    const p = sub && (D.plans || []).find(z => z.id === sub.plan_id); if(!p) return; const te = teacherOf(a.teacher_id), at = x.graded_at || x.submitted_at;
    const n = x.attempt_no || 1, ins = { name:te?.full_name || '', email:te ? contact(te.id) : '' }, obj = { id:p.id, code:p.id, name:p.name, description:p.summary || '', hours:p.hours ?? null, instructor:ins };
    for(let k = 1; k <= n; k++) rows.push({ id:'xq-' + x.id + '-' + k, verb:'attempted', seq:k, status:st, attempts:0, last_error:null, occurred_at:at, created_at:at, sent_at:null, ref_kind:'plan', trainee:person(t), object:obj, module:{ key:a.subject || '' },
      result:{ id:x.id, assignment_id:a.id, title:a.title, score:k === n ? x.score : (x.best_score ?? x.score), max_score:a.max_score, questions:Array.isArray(a.quiz) ? a.quiz.length : 0, started_at:x.started_at || null, submitted_at:x.submitted_at || null, attempt_no:k } }); });
  /* completed ↔ xapi_enqueue_completed: إفادة في دفعة برنامج مرخّص */
  (D.certificates || []).forEach(ce => { const p = (D.programs || []).find(x => x.id === ce.program_id), t = tOf(ce.trainee_id); if(ce.revoked || !p?.elearning_licensed || !t || t.is_test) return;
    const c = (D.cohorts || []).find(x => x.id === ce.cohort_id), te = c && teacherOf(c.teacher_id);
    rows.push({ id:'xc-' + ce.id, verb:'completed', status:st, attempts:0, last_error:null, occurred_at:ce.issued_at, created_at:ce.issued_at, sent_at:null, ref_kind:'program', trainee:person(t),
      object:{ id:p.id, code:p.code || ('p' + (p.accreditation_no || p.id)), name:p.name, description:p.description || '', hours:p.hours ?? null, instructor:{ name:te?.full_name || c?.trainer || '', email:te ? contact(te.id) : '' } },
      completion:{ rate:ce.rate, serial:ce.serial, issued_at:ce.issued_at } }); });
  /* completed (درس) ↔ xapi_course_event: إتمام عنصر محتوى، والوحدة عند إتمام كل عناصرها المنشورة (الخطوة CX) */
  const courseRef = (key, tid) => { const te = teacherOf(courseTeacherIds(D, key)[0]), ins = { name:te?.full_name || '', email:te ? contact(te.id) : '' };
    if(isCohortKey(key)){ const c = (D.cohorts || []).find(x => x.id === keyCohort(key)), p = c && (D.programs || []).find(x => x.id === c.program_id);
      if(!p?.elearning_licensed || !(D.enrollments || []).some(e => e.cohort_id === c.id && e.trainee_id === tid && e.status !== 'ملغى')) return null;
      return { ref_kind:'program', object:{ id:p.id, code:p.code || ('p' + (p.accreditation_no || p.id)), name:p.name, description:p.description || '', hours:p.hours ?? null, instructor:ins } }; }
    const { section, subject } = keyParts(key), sub = (D.subscriptions || []).find(x => x.trainee_id === tid && ['pending', 'active'].includes(x.status) && x.section === section && (x.subjects || []).includes(subject) && (D.plans || []).find(y => y.id === x.plan_id)?.elearning_licensed);
    const p = sub && (D.plans || []).find(y => y.id === sub.plan_id);
    return p ? { ref_kind:'plan', object:{ id:p.id, code:p.id, name:p.name, description:p.summary || '', hours:p.hours ?? null, instructor:ins } } : null; };
  const doneAt = (tid, iid) => (D.content_progress || []).find(cp => cp.trainee_id === tid && cp.item_id === iid)?.done_at;
  (D.content_progress || []).forEach(cp => { const it = (D.course_items || []).find(i => i.id === cp.item_id), u = it && (D.course_units || []).find(x => x.id === it.unit_id), t = tOf(cp.trainee_id);
    if(!u || !t || t.is_test) return; const ctx = courseRef(u.course_key, t.id); if(!ctx) return;
    rows.push({ id:'xl-' + it.id + '-' + t.id, verb:'completed', detail:{ scope:'lesson' }, status:st, attempts:0, last_error:null, occurred_at:cp.done_at, created_at:cp.done_at, sent_at:null, trainee:person(t), ...ctx,
      item:{ id:it.id, unit_id:u.id, kind:it.kind, title:it.title, unit:u.title } });
    const all = (D.course_items || []).filter(i => i.unit_id === u.id), times = all.map(i => doneAt(t.id, i.id));
    if(u.published && all.length && times.every(Boolean) && cp.done_at === times.sort().at(-1))
      rows.push({ id:'xu-' + u.id + '-' + t.id, verb:'completed', detail:{ scope:'module' }, status:st, attempts:0, last_error:null, occurred_at:cp.done_at, created_at:cp.done_at, sent_at:null, trainee:person(t), ...ctx,
        unit:{ id:u.id, title:u.title } }); });
  /* earned ↔ xapi_followups: نسخة إفادة المتدرب برابطها العام */
  (D.certificates || []).forEach(ce => { const p = (D.programs || []).find(x => x.id === ce.program_id), t = tOf(ce.trainee_id); if(ce.revoked || !ce.public_token || !p?.elearning_licensed || !t || t.is_test) return;
    const c = (D.cohorts || []).find(x => x.id === ce.cohort_id), te = c && teacherOf(c.teacher_id);
    rows.push({ id:'xr-' + ce.id, verb:'earned', status:st, attempts:0, last_error:null, occurred_at:ce.issued_at, created_at:ce.issued_at, sent_at:null, ref_kind:'program', trainee:person(t),
      object:{ id:p.id, code:p.code || ('p' + (p.accreditation_no || p.id)), name:p.name, description:p.description || '', hours:p.hours ?? null, instructor:{ name:te?.full_name || c?.trainer || '', email:te ? contact(te.id) : '' } },
      certificate:{ id:ce.id, serial:ce.serial, token:ce.public_token } }); });
  /* rated ↔ student_rate_program */
  (D.program_ratings || []).forEach(r => { const t = tOf(r.trainee_id); if(!t || t.is_test) return;
    const reg = rows.find(x => x.verb === 'registered' && x.trainee.id === t.id && x.ref_kind === r.ref_kind && x.object.id === r.ref_id); if(!reg) return;
    rows.push({ id:'xt-' + r.id, verb:'rated', status:st, attempts:0, last_error:null, occurred_at:r.created_at, created_at:r.created_at, sent_at:null, ref_kind:r.ref_kind, trainee:person(t), object:reg.object,
      rating:{ id:r.id, stars:r.stars, review:r.review } }); });
  /* initialized وprogressed ↔ xapi_followups: البدء عند أول نشاط، والتقدم = العناصر المتممة ÷ المنشورة، يُرسل عند الزيادة فقط */
  const LEARN = r => ['attended', 'watched', 'attempted'].includes(r.verb) || (r.verb === 'completed' && ['lesson', 'module'].includes(r.detail?.scope));
  const keysOf = (kind, ref, tid) => kind === 'program'
    ? (D.enrollments || []).filter(e => e.trainee_id === tid && e.program_id === ref && e.status !== 'ملغى').map(e => 'c:' + e.cohort_id)
    : (D.subscriptions || []).filter(x => x.trainee_id === tid && x.plan_id === ref && x.status !== 'cancelled').flatMap(x => (x.subjects || []).map(sj => x.section + ':' + sj));
  const groups = {}; rows.filter(LEARN).forEach(r => (groups[r.trainee.id + '|' + r.ref_kind + '|' + r.object.id] ||= []).push(r));
  Object.values(groups).forEach(list => { list.sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)));
    const f = list[0], ref = { trainee:f.trainee, ref_kind:f.ref_kind, object:f.object, status:st, attempts:0, last_error:null, sent_at:null };
    rows.push({ ...ref, id:'xi-' + f.id, verb:'initialized', occurred_at:f.occurred_at, created_at:f.occurred_at });
    const items = keysOf(f.ref_kind, f.object.id, f.trainee.id).flatMap(k => courseOutline(D, k, new Date().toISOString().slice(0, 10)).flatMap(u => u.items)).map(i => i.id);
    let prev = 0; list.forEach(r => { if(!items.length) return;
      const v = Math.round(items.filter(id => { const d = doneAt(f.trainee.id, id); return d && d <= r.occurred_at; }).length / items.length * 100) / 100;
      if(v > prev){ prev = v; rows.push({ ...ref, id:'xp-' + r.id, verb:'progressed', detail:{ scaled:v }, occurred_at:r.occurred_at, created_at:r.occurred_at }); } }); });
  rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return { futurex:fx, lms_url:fx.lms_url || s.checkin_url || '', rows:rows.slice(0, Math.max(1, Math.min(limit, 2000))) };
}

/* ---------- بناء العبارة: مصدر واحد مع دالة الإرسال في الخادم ---------- */
export * from '../supabase/functions/_shared/xapi_build.js';
