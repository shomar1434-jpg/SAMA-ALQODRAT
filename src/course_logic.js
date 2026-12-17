/* =====================================================================
   صفحات المقررات (الخطوة CW، طلب المالك 17 ديسمبر): محتوى المقرر ومنتدى النقاش.
   المرجع: معيار المركز الوطني للتعليم الإلكتروني 1.2.5 «توفير أنظمة إدارة التعلم…»:
   صفحة منفصلة لكل مقرر بأقسام متعددة، ومحتوى متعدد الوسائط، ومنتديات نقاش، وتتبع نشاط المتعلم، وإشعارات بالمحتوى الجديد.
   - «المقرر» = مقرر باقة لقسم (المفتاح `boys:كمي`) أو دفعة برنامج (`c:<معرّف الدفعة>`) ↔ course_teacher_ok / course_trainee_ids.
   - الوحدات (course_units) يملكها المقرر لا المدرب، والعناصر (course_items) داخلها، والإتمام (content_progress) لكل متدرب.
   - المنتدى: مواضيع (forum_topics) وردود (forum_posts) بالاسم الأول فقط، وبلاغات (forum_reports) تصل الإدارة.
   ===================================================================== */
import { SECTIONS } from './qudurat.js';

export const ITEM_KINDS = { text:'درس نصي', file:'ملف', video:'فيديو', link:'رابط خارجي', assignment:'واجب أو اختبار', lecture:'تسجيل بث' };
export const ITEM_ICON = { text:'book', file:'form', video:'tv', link:'next', assignment:'form', lecture:'tv' };
export const FILE_MAX = 20 * 1024 * 1024;           // ↔ حد حاوية «course»
export const LOCAL_FILE_MAX = 1024 * 1024;          // الوضع التجريبي (localStorage)
export const FILE_TYPES = { 'application/pdf':'pdf', 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp', 'audio/mpeg':'mp3', 'video/mp4':'mp4',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':'pptx' };
export const TITLE_MIN = 3, TITLE_MAX = 120, BODY_MAX = 8000, POST_MAX = 2000, POST_MIN = 2;
export const POSTS_PER_MIN = 6, TOPICS_PER_DAY = 10;   // ↔ forum_post

/* ---------- مفاتيح المقررات ---------- */
export const subjectKey = (section, subject) => `${section}:${subject}`;
export const cohortKey = id => `c:${id}`;
export const isCohortKey = k => /^c:/.test(String(k || ''));
export const keyCohort = k => isCohortKey(k) ? String(k).slice(2) : null;
export const keyParts = k => { const s = String(k || ''), i = s.indexOf(':'); return isCohortKey(s) ? { cohort_id:s.slice(2) } : { section:s.slice(0, i), subject:s.slice(i + 1) }; };
export function courseTitle(D, key){
  if(isCohortKey(key)){ const c = (D.cohorts || []).find(x => x.id === keyCohort(key)), p = c && (D.programs || []).find(x => x.id === c.program_id); return p ? `${p.name} · الدفعة ${c.number}` : 'برنامج تدريبي'; }
  const { section, subject } = keyParts(key); return `${subject} · ${SECTIONS[section] || section}`;
}

/* مقررات المتدرب: مقررات اشتراكاته القائمة، ودفعاته غير الملغاة ↔ course_keys_of */
export function traineeCourses(D, tid){
  const keys = new Set();
  (D.subscriptions || []).filter(s => s.trainee_id === tid && ['pending', 'active'].includes(s.status)).forEach(s => (s.subjects || []).forEach(x => keys.add(subjectKey(s.section, x))));
  (D.enrollments || []).filter(e => e.trainee_id === tid && e.status !== 'ملغى').forEach(e => keys.add(cohortKey(e.cohort_id)));
  return [...keys];
}
/* مقررات المدرب: مقرراته لقسمه، ودفعاته المسندة ↔ course_teacher_ok */
export function teacherCourses(D, me){
  if(!me) return [];
  return [...(me.subjects || []).map(x => subjectKey(me.section, x)), ...(D.cohorts || []).filter(c => c.teacher_id === me.id).map(c => cohortKey(c.id))];
}
export const teacherOwns = (D, me, key) => teacherCourses(D, me).includes(key);
/* متدربو المقرر ↔ course_trainee_ids */
export function courseTraineeIds(D, key){
  if(isCohortKey(key)) return [...new Set((D.enrollments || []).filter(e => e.cohort_id === keyCohort(key) && e.status !== 'ملغى').map(e => e.trainee_id))];
  const { section, subject } = keyParts(key);
  return [...new Set((D.subscriptions || []).filter(s => ['pending', 'active'].includes(s.status) && s.section === section && (s.subjects || []).includes(subject)).map(s => s.trainee_id))];
}
/* مدربو المقرر (لإشعار السؤال الجديد) ↔ course_teacher_ids */
export function courseTeacherIds(D, key){
  if(isCohortKey(key)){ const c = (D.cohorts || []).find(x => x.id === keyCohort(key)); return c?.teacher_id ? [c.teacher_id] : []; }
  const { section, subject } = keyParts(key);
  return (D.teachers || []).filter(t => t.active !== false && t.section === section && (t.subjects || []).includes(subject)).map(t => t.id);
}

/* ---------- التحقق ↔ teacher_save_unit / teacher_save_item ---------- */
const len = s => String(s || '').trim().length;
export function checkUnit(f){
  if(len(f.title) < TITLE_MIN || len(f.title) > TITLE_MAX) throw new Error('عنوان الوحدة من 3 إلى 120 حرفًا');
  if(f.release_on && !/^\d{4}-\d{2}-\d{2}$/.test(f.release_on)) throw new Error('تاريخ الإتاحة غير صحيح');
  return { title:String(f.title).trim(), published:!!f.published, release_on:f.release_on || null };
}
export const ytOf = u => { const m = String(u || '').trim().match(/^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/); return m ? m[1] : null; };
export function checkItem(f){
  const kind = f.kind; if(!ITEM_KINDS[kind]) throw new Error('نوع العنصر غير صحيح');
  if(len(f.title) < TITLE_MIN || len(f.title) > TITLE_MAX) throw new Error('عنوان العنصر من 3 إلى 120 حرفًا');
  const out = { kind, title:String(f.title).trim(), body:'', url:'', path:'', ref_id:null };
  if(kind === 'text'){ if(len(f.body) < 2) throw new Error('اكتب نص الدرس'); if(len(f.body) > BODY_MAX) throw new Error('نص الدرس أطول من 8000 حرف'); out.body = String(f.body).trim(); }
  else if(kind === 'link'){ if(!/^https:\/\/[^\s<>"]+$/.test(String(f.url || '').trim())) throw new Error('الرابط يبدأ بـ https://'); out.url = String(f.url).trim(); }
  else if(kind === 'video'){ if(f.path){ out.path = f.path; } else { if(!ytOf(f.url)) throw new Error('أرفق ملف فيديو mp4 أو رابط يوتيوب صحيحًا'); out.url = String(f.url).trim(); } }
  else if(kind === 'file'){ if(!f.path) throw new Error('أرفق الملف'); out.path = f.path; }
  else { if(!f.ref_id) throw new Error(kind === 'assignment' ? 'اختر الواجب' : 'اختر تسجيل البث'); out.ref_id = f.ref_id; }
  if(f.body && kind !== 'text'){ if(len(f.body) > 1000) throw new Error('الوصف أطول من 1000 حرف'); out.body = String(f.body).trim(); }
  return out;
}
/* مسار الملف ↔ course_upload_ok: <الوحدة>/<رمز عشوائي>.<الامتداد> */
export const filePath = (unitId, type, rnd) => FILE_TYPES[type] ? `${unitId}/${rnd}.${FILE_TYPES[type]}` : null;
export function checkFile(file, local){
  if(!file) throw new Error('اختر الملف');
  if(!FILE_TYPES[file.type]) throw new Error('نوع الملف غير مدعوم: PDF، صور، عرض PowerPoint، صوت mp3، فيديو mp4');
  const max = local ? LOCAL_FILE_MAX : FILE_MAX;
  if(file.size > max) throw new Error(`حجم الملف أكبر من ${Math.round(max / 1048576)} ميغابايت${local ? ' في النسخة التجريبية' : ''}`);
  return true;
}

/* ---------- ما يراه المتدرب ---------- */
export const unitVisible = (u, today) => !!u.published && (!u.release_on || u.release_on <= today);
export function courseOutline(D, key, today, all = false){
  return (D.course_units || []).filter(u => u.course_key === key && (all || unitVisible(u, today))).sort((a, b) => a.position - b.position || String(a.created_at).localeCompare(String(b.created_at)))
    .map(u => ({ ...u, items:(D.course_items || []).filter(i => i.unit_id === u.id).sort((a, b) => a.position - b.position || String(a.created_at).localeCompare(String(b.created_at))) }));
}
/* تقدم المتدرب في مقرر: العناصر المتممة من المتاحة له */
export function courseProgress(D, key, tid, today){
  const items = courseOutline(D, key, today).flatMap(u => u.items), done = new Set((D.content_progress || []).filter(p => p.trainee_id === tid).map(p => p.item_id));
  const n = items.filter(i => done.has(i.id)).length;
  return { done:n, total:items.length, pct:items.length ? Math.round(n / items.length * 100) : null };
}

/* ---------- المنتدى ---------- */
export const firstName = s => String(s || '').trim().split(/\s+/)[0] || 'متدرب';
export function checkTopic(f){
  if(len(f.title) < TITLE_MIN || len(f.title) > TITLE_MAX) throw new Error('عنوان الموضوع من 3 إلى 120 حرفًا');
  if(len(f.body) < POST_MIN || len(f.body) > POST_MAX) throw new Error('نص الموضوع من 2 إلى 2000 حرف');
  return { title:String(f.title).trim(), body:String(f.body).trim() };
}
export function checkReply(body){
  if(len(body) < POST_MIN || len(body) > POST_MAX) throw new Error('الرد من 2 إلى 2000 حرف');
  return String(body).trim();
}
/* ترتيب المواضيع: المثبّت أولًا ثم الأحدث نشاطًا */
export const topicOrder = (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || String(b.last_at || b.created_at).localeCompare(String(a.last_at || a.created_at));
export const MOD_ACTIONS = ['pin', 'unpin', 'lock', 'unlock', 'hide', 'unhide', 'accept', 'unaccept'];

/* ---------- الإشعارات ↔ course_notify_unit / forum_notify ---------- */
export function unitNotes(D, unit, day){
  const title = courseTitle(D, unit.course_key);
  return courseTraineeIds(D, unit.course_key).map(tid => ({ to:'student', trainee_id:tid, date:day, kind:'content', sender:'system', dedupe_key:`unit:${unit.id}:${tid}`,
    text:`محتوى جديد في «${title}»: ${unit.title}. افتحه من تبويب «مقرراتي».` }));
}
