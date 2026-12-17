/* =====================================================================
   الربط مع المنصة الوطنية للتعليم الإلكتروني FutureX بمعيار xAPI (الخطوة CQ، طلب المالك 11 ديسمبر).
   - checkElearning ↔ reg_elearning_check: البرنامج أو الباقة «المرخّصة إلكترونيًا» تُلزم الجنسية والبريد وتاريخ الميلاد.
   - xapiOutboxLocal ↔ admin_xapi_outbox: أحداث التسجيل في البرامج والباقات المرخّصة (لغير الحسابات التجريبية).
   - buildRegistered: يبني عبارة «registered» وفق دليل ملف NELC، ويعيد ما ينقصها (issues) قبل أي إرسال.
   لا إرسال هنا: الإرسال من الخادم فقط في خطوة لاحقة، بعد أن يمنح المركز الوطني بيانات الربط.
   ===================================================================== */
import { courseTitle, isCohortKey, keyCohort, keyParts, courseTeacherIds } from './course_logic.js';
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
    const lecture = { id:l.id, title:l.title, starts_at:l.starts_at, minutes:l.minutes, seconds:secs };
    if(l.cohort_id){ const c = (D.cohorts || []).find(x => x.id === l.cohort_id), p = c && (D.programs || []).find(x => x.id === c.program_id);
      if(!p?.elearning_licensed || !(D.enrollments || []).some(e => e.cohort_id === c.id && e.trainee_id === tid && e.status !== 'ملغى')) return;
      rows.push({ id:'xa-' + lid + '-' + tid, verb:'attended', status:st, attempts:0, last_error:null, occurred_at:at, created_at:at, sent_at:null, ref_kind:'program', trainee:person(t), lecture,
        object:{ id:p.id, code:p.code || ('p' + (p.accreditation_no || p.id)), name:p.name, description:p.description || '', hours:p.hours ?? null, instructor:ins } }); return; }
    const sub = (D.subscriptions || []).find(x => x.trainee_id === tid && ['pending', 'active'].includes(x.status) && x.section === l.section && (x.subjects || []).includes(l.subject) && (D.plans || []).find(y => y.id === x.plan_id)?.elearning_licensed);
    const p = sub && (D.plans || []).find(y => y.id === sub.plan_id); if(!p) return;
    rows.push({ id:'xa-' + lid + '-' + tid, verb:'attended', status:st, attempts:0, last_error:null, occurred_at:at, created_at:at, sent_at:null, ref_kind:'plan', trainee:person(t), lecture,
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
    rows.push({ id:'xw-' + l.id + '-' + t.id, verb:'watched', status:st, attempts:0, last_error:null, occurred_at:v.updated_at, created_at:v.updated_at, sent_at:null, trainee:person(t), ...ctx,
      lecture:{ id:l.id, title:l.title, starts_at:l.starts_at, minutes:l.minutes, seconds:v.seconds, total:v.total } }); });
  /* attempted ↔ xapi_enqueue_attempt: اختبار مصحَّح لمتدرب في باقة مرخّصة لمقرره */
  (D.submissions || []).forEach(x => { const a = (D.assignments || []).find(y => y.id === x.assignment_id), t = tOf(x.trainee_id);
    if(x.status !== 'graded' || !a || a.kind !== 'quiz' || !t || t.is_test) return;
    const sub = (D.subscriptions || []).find(y => y.trainee_id === t.id && ['pending', 'active'].includes(y.status) && y.section === a.section && (y.subjects || []).includes(a.subject) && (D.plans || []).find(z => z.id === y.plan_id)?.elearning_licensed);
    const p = sub && (D.plans || []).find(z => z.id === sub.plan_id); if(!p) return; const te = teacherOf(a.teacher_id), at = x.graded_at || x.submitted_at;
    rows.push({ id:'xq-' + x.id, verb:'attempted', status:st, attempts:0, last_error:null, occurred_at:at, created_at:at, sent_at:null, ref_kind:'plan', trainee:person(t),
      object:{ id:p.id, code:p.id, name:p.name, description:p.summary || '', hours:p.hours ?? null, instructor:{ name:te?.full_name || '', email:te ? contact(te.id) : '' } },
      result:{ id:x.id, assignment_id:a.id, title:a.title, score:x.best_score ?? x.score, max_score:a.max_score, questions:Array.isArray(a.quiz) ? a.quiz.length : 0, started_at:x.started_at || null, submitted_at:x.submitted_at || null, attempt_no:x.attempt_no || 1 } }); });
  /* completed ↔ xapi_enqueue_completed: إفادة في دفعة برنامج مرخّص */
  (D.certificates || []).forEach(ce => { const p = (D.programs || []).find(x => x.id === ce.program_id), t = tOf(ce.trainee_id); if(ce.revoked || !p?.elearning_licensed || !t || t.is_test) return;
    const c = (D.cohorts || []).find(x => x.id === ce.cohort_id), te = c && teacherOf(c.teacher_id);
    rows.push({ id:'xc-' + ce.id, verb:'completed', status:st, attempts:0, last_error:null, occurred_at:ce.issued_at, created_at:ce.issued_at, sent_at:null, ref_kind:'program', trainee:person(t),
      object:{ id:p.id, code:p.code || ('p' + (p.accreditation_no || p.id)), name:p.name, description:p.description || '', hours:p.hours ?? null, instructor:{ name:te?.full_name || c?.trainer || '', email:te ? contact(te.id) : '' } },
      completion:{ rate:ce.rate, serial:ce.serial, issued_at:ce.issued_at } }); });
  /* experienced ↔ student_content_done، وcommented ↔ forum_post (مشاركات المتدرب): للمرخّص إلكترونيًا (xapi_course_ref) */
  const courseRef = (key, tid) => { const te = teacherOf(courseTeacherIds(D, key)[0]), ins = { name:te?.full_name || '', email:te ? contact(te.id) : '' };
    if(isCohortKey(key)){ const c = (D.cohorts || []).find(x => x.id === keyCohort(key)), p = c && (D.programs || []).find(x => x.id === c.program_id);
      if(!p?.elearning_licensed || !(D.enrollments || []).some(e => e.cohort_id === c.id && e.trainee_id === tid && e.status !== 'ملغى')) return null;
      return { ref_kind:'program', object:{ id:p.id, code:p.code || ('p' + (p.accreditation_no || p.id)), name:p.name, description:p.description || '', hours:p.hours ?? null, instructor:ins } }; }
    const { section, subject } = keyParts(key), sub = (D.subscriptions || []).find(x => x.trainee_id === tid && ['pending', 'active'].includes(x.status) && x.section === section && (x.subjects || []).includes(subject) && (D.plans || []).find(y => y.id === x.plan_id)?.elearning_licensed);
    const p = sub && (D.plans || []).find(y => y.id === sub.plan_id);
    return p ? { ref_kind:'plan', object:{ id:p.id, code:p.id, name:p.name, description:p.summary || '', hours:p.hours ?? null, instructor:ins } } : null; };
  (D.content_progress || []).forEach(cp => { const it = (D.course_items || []).find(i => i.id === cp.item_id), u = it && (D.course_units || []).find(x => x.id === it.unit_id), t = tOf(cp.trainee_id);
    if(!u || !t || t.is_test) return; const ctx = courseRef(u.course_key, t.id); if(!ctx) return;
    rows.push({ id:'xe-' + it.id + '-' + t.id, verb:'experienced', status:st, attempts:0, last_error:null, occurred_at:cp.done_at, created_at:cp.done_at, sent_at:null, trainee:person(t), ...ctx,
      item:{ id:it.id, kind:it.kind, title:it.title, unit:u.title } }); });
  [...(D.forum_topics || []).map(x => ({ x, topic:x, reply:false })), ...(D.forum_posts || []).map(x => ({ x, topic:(D.forum_topics || []).find(t => t.id === x.topic_id), reply:true }))].forEach(({ x, topic, reply }) => {
    const t = x.trainee_id && tOf(x.trainee_id); if(!topic || !t || t.is_test || x.author_kind !== 'student') return; const ctx = courseRef(topic.course_key, t.id); if(!ctx) return;
    rows.push({ id:'xm-' + x.id, verb:'commented', status:st, attempts:0, last_error:null, occurred_at:x.created_at, created_at:x.created_at, sent_at:null, trainee:person(t), ...ctx,
      post:{ id:x.id, topic_id:topic.id, title:topic.title, reply, course:courseTitle(D, topic.course_key) } }); });
  rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return { futurex:fx, lms_url:fx.lms_url || s.checkin_url || '', rows:rows.slice(0, Math.max(1, Math.min(limit, 2000))) };
}

/* ---------- بناء العبارة ---------- */
const plain = v => String(v || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();   // الوصف بلا HTML (دليل NELC)
export const isoHours = h => Number(h) > 0 ? `PT${Math.round(Number(h))}H00M00S` : '';
export const intlMobile = p => /^05\d{8}$/.test(String(p || '')) ? '+966' + String(p).slice(1) : '';
export const dmy = d => /^\d{4}-\d{2}-\d{2}/.test(String(d || '')) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '';
export const lmsBase = u => { const s = String(u || '').trim(); if(!/^https:\/\//.test(s)) return ''; return s.endsWith('/') ? s : s + '/'; };
export const activityId = (base, row) => base ? `${base}course/${row.ref_kind === 'plan' ? 'plan-' + row.object.code : row.object.code}` : '';
export const isoSeconds = s => { s = Math.max(0, Math.round(+s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return `PT${h}H${String(m).padStart(2, '0')}M${String(x).padStart(2, '0')}S`; };
/* حضور محاضرة البث (virtual classroom) ↔ attended: كائن الجلسة تحت البرنامج، والمدة الفعلية في result.duration */
export function buildAttended(row, cfg = {}){
  const { statement:base, issues } = buildRegistered(row, cfg), lec = row.lecture || {}, pid = base.object.id;
  if(!lec.id) issues.push('المحاضرة غير معروفة');
  const statement = { ...base,
    verb:verbOf('attended'),
    object:{ objectType:'Activity', id:pid ? `${pid}/session/${lec.id}` : '', definition:{ type:'https://w3id.org/xapi/virtual-classroom/activity-types/virtual-classroom', name:{ 'ar-SA':lec.title || '' } } },
    result:{ duration:isoSeconds(lec.seconds), completion:true },
    context:{ ...base.context, contextActivities:{ parent:[{ id:pid, objectType:'Activity', definition:{ type:'https://w3id.org/xapi/cmi5/activitytype/course' } }] } } };
  return { statement, issues };
}
/* معرّفات الأفعال (تُطابَق مع دليل NELC عند منح بيانات الربط) */
export const VERB_IRI = {
  registered:'http://adlnet.gov/expapi/verbs/registered', attended:'http://adlnet.gov/expapi/verbs/attended',
  watched:'https://w3id.org/xapi/acrossx/verbs/watched', attempted:'http://adlnet.gov/expapi/verbs/attempted', completed:'http://adlnet.gov/expapi/verbs/completed',
  experienced:'http://adlnet.gov/expapi/verbs/experienced', commented:'http://adlnet.gov/expapi/verbs/commented' };
const verbOf = v => ({ id:VERB_IRI[v], display:{ 'en-US':v } });
const parentOf = (base, pid) => ({ ...base.context, contextActivities:{ parent:[{ id:pid, objectType:'Activity', definition:{ type:'https://w3id.org/xapi/cmi5/activitytype/course' } }] } });
/* مشاهدة تسجيل محاضرة ↔ watched: الفيديو تحت البرنامج، والمدة المشاهَدة ونسبتها */
export function buildWatched(row, cfg = {}){
  const { statement:base, issues } = buildRegistered(row, cfg), lec = row.lecture || {}, pid = base.object.id;
  if(!lec.id) issues.push('المحاضرة غير معروفة');
  const progress = lec.total ? Math.min(1, (+lec.seconds || 0) / lec.total) : 0;
  return { issues, statement:{ ...base, verb:verbOf('watched'),
    object:{ objectType:'Activity', id:pid ? `${pid}/video/${lec.id}` : '', definition:{ type:'https://w3id.org/xapi/video/activity-type/video', name:{ 'ar-SA':lec.title || '' } } },
    result:{ duration:isoSeconds(lec.seconds), completion:true, extensions:{ 'https://w3id.org/xapi/video/extensions/progress':Math.round(progress * 100) / 100 } },
    context:parentOf(base, pid) } };
}
/* محاولة اختبار ↔ attempted: الدرجة الخام والقصوى والنسبة، والمدة من البدء إلى التسليم */
export function buildAttempted(row, cfg = {}){
  const { statement:base, issues } = buildRegistered(row, cfg), r = row.result || {}, pid = base.object.id;
  if(!r.assignment_id) issues.push('الاختبار غير معروف');
  const raw = +r.score || 0, max = +r.max_score || 0, dur = r.started_at && r.submitted_at ? (Date.parse(r.submitted_at) - Date.parse(r.started_at)) / 1000 : 0;
  return { issues, statement:{ ...base, verb:verbOf('attempted'),
    object:{ objectType:'Activity', id:pid ? `${pid}/assessment/${r.assignment_id}` : '', definition:{ type:'http://adlnet.gov/expapi/activities/assessment', name:{ 'ar-SA':r.title || '' } } },
    result:{ score:{ raw, min:0, ...(max ? { max, scaled:Math.round(1000 * raw / max) / 1000 } : {}) }, completion:true, ...(dur > 0 ? { duration:isoSeconds(dur) } : {}) },
    context:{ ...parentOf(base, pid), extensions:{ ...base.context.extensions, 'https://nelc.gov.sa/extensions/attempt_id':r.attempt_no || 1 } } } };
}
/* إتمام البرنامج ↔ completed: نسبة الحضور المحققة (حد الاجتياز الموحّد) */
export function buildCompleted(row, cfg = {}){
  const { statement:base, issues } = buildRegistered(row, cfg), c = row.completion || {};
  return { issues, statement:{ ...base, verb:verbOf('completed'), result:{ completion:true, success:true, score:{ scaled:Math.round(+c.rate || 0) / 100 } } } };
}
/* إتمام عنصر محتوى ↔ experienced: العنصر تحت البرنامج أو الباقة */
const ITEM_TYPE = { text:'http://adlnet.gov/expapi/activities/lesson', file:'http://adlnet.gov/expapi/activities/file', video:'https://w3id.org/xapi/video/activity-type/video',
  link:'http://adlnet.gov/expapi/activities/link', assignment:'http://adlnet.gov/expapi/activities/assessment', lecture:'https://w3id.org/xapi/video/activity-type/video' };
export function buildExperienced(row, cfg = {}){
  const { statement:base, issues } = buildRegistered(row, cfg), it = row.item || {}, pid = base.object.id;
  if(!it.id) issues.push('العنصر غير معروف');
  return { issues, statement:{ ...base, verb:verbOf('experienced'),
    object:{ objectType:'Activity', id:pid ? `${pid}/content/${it.id}` : '', definition:{ type:ITEM_TYPE[it.kind] || ITEM_TYPE.text, name:{ 'ar-SA':it.title || '' } } },
    result:{ completion:true }, context:parentOf(base, pid) } };
}
/* مشاركة في نقاش المقرر ↔ commented: الموضوع تحت البرنامج أو الباقة */
export function buildCommented(row, cfg = {}){
  const { statement:base, issues } = buildRegistered(row, cfg), p = row.post || {}, pid = base.object.id;
  if(!p.topic_id) issues.push('الموضوع غير معروف');
  return { issues, statement:{ ...base, verb:verbOf('commented'),
    object:{ objectType:'Activity', id:pid ? `${pid}/discussion/${p.topic_id}` : '', definition:{ type:'http://id.tincanapi.com/activitytype/discussion', name:{ 'ar-SA':p.title || '' } } },
    context:parentOf(base, pid) } };
}
const BUILDERS = { attended:buildAttended, watched:buildWatched, attempted:buildAttempted, completed:buildCompleted, experienced:buildExperienced, commented:buildCommented };
export const buildStatement = (row, cfg = {}) => (BUILDERS[row.verb] || buildRegistered)(row, cfg);
export function buildRegistered(row, cfg = {}){
  const fx = cfg.futurex || {}, base = lmsBase(cfg.lms_url), t = row.trainee || {}, o = row.object || {}, ins = o.instructor;
  const issues = [];
  if(!base) issues.push('رابط المنصة (https) غير مضبوط في إعداد الربط');
  if(!/^[A-Z]+-\d+$/.test(String(fx.platform || ''))) issues.push('رمز المنصة (مثل SAMA-001) يمنحه المركز الوطني ولم يُضبط بعد');
  if(!EMAIL_RX.test(t.email || '')) issues.push('بريد المتدرب ناقص');
  if(!t.nationality) issues.push('جنسية المتدرب ناقصة');
  if(!t.birth_date) issues.push('تاريخ ميلاد المتدرب ناقص');
  if(!plain(o.description)) issues.push('وصف البرنامج فارغ');
  if(!isoHours(o.hours)) issues.push('عدد ساعات البرنامج غير محدد');
  if(row.ref_kind === 'program' && !ins?.name) issues.push('لا مدرب مربوط بالدفعة');
  if(row.ref_kind === 'program' && ins?.name && !EMAIL_RX.test(ins.email || '')) issues.push('بريد المدرب ناقص');
  if(row.ref_kind === 'plan' && !ins?.name) issues.push('الباقة بلا مدرب واحد: يُحدَّد مدرب الباقة قبل الإرسال');
  if(row.ref_kind === 'plan' && ins?.name && !EMAIL_RX.test(ins.email || '')) issues.push('بريد المدرب ناقص');
  const ext = {
    'https://nelc.gov.sa/extensions/lms_url': base,
    'https://nelc.gov.sa/extensions/program_url': activityId(base, row),
    'https://nelc.gov.sa/extensions/learner_mobile_no': intlMobile(t.phone),
    'https://nelc.gov.sa/extensions/learner_full_name': t.full_name || '',
    'https://nelc.gov.sa/extensions/learner_nationality': t.nationality || '',
    'https://nelc.gov.sa/extensions/date_of_birth': dmy(t.birth_date),
    'https://nelc.gov.sa/extensions/platform': { name:{ 'ar-SA':fx.name_ar || 'مركز سما القدرات للتدريب', 'en-US':fx.name_en || 'Sama Alqodrat Training Center' } }
  };
  if(isoHours(o.hours)) ext['https://nelc.gov.sa/extensions/duration'] = isoHours(o.hours);
  const statement = {
    id: /^[0-9a-f-]{36}$/i.test(row.id) ? row.id : undefined,
    actor:{ objectType:'Agent', name:t.national_id || '', mbox:t.email ? 'mailto:' + String(t.email).toLowerCase() : '' },
    verb:{ id:'http://adlnet.gov/expapi/verbs/registered', display:{ 'en-US':'registered' } },
    object:{ objectType:'Activity', id:activityId(base, row), definition:{ type:'https://w3id.org/xapi/cmi5/activitytype/course', name:{ 'ar-SA':o.name || '' }, description:{ 'ar-SA':plain(o.description) } } },
    context:{ platform:fx.platform || '', language:'ar-SA', extensions:ext, ...(ins?.name ? { instructor:{ name:ins.name, ...(ins.email ? { mbox:'mailto:' + ins.email } : {}) } } : {}) },
    timestamp:new Date(row.occurred_at || row.created_at || Date.now()).toISOString()
  };
  if(!statement.id) delete statement.id;
  return { statement, issues };
}
