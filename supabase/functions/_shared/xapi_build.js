/* =====================================================================
   بناء عبارات xAPI وفق دليل الربط الرسمي للمركز الوطني للتعليم الإلكتروني
   (integration.nelc.gov.sa/integration-guide.html) وقائمة التحقق الآلي (validation-checklist.html).
   مصدر واحد: تستورده الواجهة (src/xapi_logic.js) ودالة الإرسال في الخادم (supabase/functions/xapi-send).
   وحدة نقية بلا استيراد ولا وصول للشبكة.

   قواعد قائمة التحقق المطبّقة هنا (الخطوة CX):
   - الوصف و context.extensions الخاصة بالمركز في عبارة registered وحدها.
   - parent دائمًا المقرر، بمعرّف مطابق لمعرّف المقرر، وبلا وصف.
   - المعرّفات: <المنصة>/course/<المقرر>/module/<الوحدة>/<النوع>/<المعرّف>.
   - النوع لكل فعل: watched ← video، completed ← lesson/module/course، attempted ← unit-test، attended ← virtual-classroom.
   - attempted: score.min وsuccess = raw ≥ min، ورقم المحاولة في الامتداد الرسمي attempt-id متسلسلًا.
   - rated: درجة بين 0 و1 مع نص. earned: معرّف الشهادة (نسخة المتدرب) ورابطها العام حقلان مختلفان.
   - رقم الهوية: 10 أرقام يبدأ بـ1 أو 2 أو 4.
   ===================================================================== */
export const VERB_IRI = {
  registered:'http://adlnet.gov/expapi/verbs/registered', initialized:'http://adlnet.gov/expapi/verbs/initialized',
  watched:'https://w3id.org/xapi/acrossx/verbs/watched', completed:'http://adlnet.gov/expapi/verbs/completed',
  attended:'http://adlnet.gov/expapi/verbs/attended', progressed:'http://adlnet.gov/expapi/verbs/progressed',
  rated:'http://id.tincanapi.com/verb/rated', earned:'http://id.tincanapi.com/verb/earned', attempted:'http://adlnet.gov/expapi/verbs/attempted' };
export const ACT = {
  course:'https://w3id.org/xapi/cmi5/activitytype/course', module:'http://adlnet.gov/expapi/activities/module',
  lesson:'http://adlnet.gov/expapi/activities/lesson', video:'https://w3id.org/xapi/video/activity-type/video',
  quiz:'http://id.tincanapi.com/activitytype/unit-test', classroom:'https://w3id.org/xapi/virtual-classroom/activity-types/virtual-classroom',
  certificate:'https://www.opigno.org/en/tincan_registry/activity_type/certificate' };
export const EXT = { attempt:'http://id.tincanapi.com/extension/attempt-id', cert:'http://id.tincanapi.com/extension/jws-certificate-location' };
const NELC = 'https://nelc.gov.sa/extensions/';
const EMAIL_RX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const NID_RX = /^[124]\d{9}$/;
export const QUIZ_PASS = 0.5;                                    // حد النجاح الافتراضي للاختبار (score.min) ما لم يُضبط futurex.quiz_pass
export const ITEM_MIN = { text:5, file:10, video:10, link:5, assignment:15, lecture:60 };   // المدة التقديرية للدرس بالدقائق (دليل NELC: مدة الدرس تقديرية)

/* ---------- أدوات ---------- */
export const plain = v => String(v || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
export const isoHours = h => Number(h) > 0 ? `PT${Math.round(Number(h))}H00M00S` : '';
export const isoSeconds = s => { s = Math.max(0, Math.round(+s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return `PT${h}H${String(m).padStart(2, '0')}M${String(x).padStart(2, '0')}S`; };
export const intlMobile = p => /^05\d{8}$/.test(String(p || '')) ? '+966' + String(p).slice(1) : '';
export const dmy = d => /^\d{4}-\d{2}-\d{2}/.test(String(d || '')) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '';
export const lmsBase = u => { const s = String(u || '').trim(); if(!/^https:\/\//.test(s)) return ''; return s.endsWith('/') ? s : s + '/'; };
export const activityId = (base, row) => base ? `${base}course/${row.ref_kind === 'plan' ? 'plan-' + row.object.code : row.object.code}` : '';
/* رمز الوحدة في المعرّف: مقرر الباقة برمز لاتيني ثابت، والوحدة أو الدفعة بمعرّفها */
const SUBJECT_CODE = { 'كمي':'QNT', 'لفظي':'VRB', 'رياضيات':'MTH', 'فيزياء':'PHY', 'كيمياء':'CHM', 'أحياء':'BIO' };
export const moduleCode = m => { const k = String(m?.key || m?.id || '').trim(); if(!k) return 'general';
  if(SUBJECT_CODE[k]) return SUBJECT_CODE[k];
  if(/^[\w-]+$/.test(k)) return k;
  let h = 0; for(const ch of k) h = (h * 31 + ch.codePointAt(0)) >>> 0; return 'S' + h.toString(36).toUpperCase(); };
const verbOf = v => ({ id:VERB_IRI[v], display:{ 'en-US':v } });
const nameAr = s => ({ 'ar-SA':String(s || '').trim() });
const tsOf = row => new Date(row.occurred_at || row.created_at || Date.now()).toISOString();
const actorOf = t => ({ objectType:'Agent', name:String(t?.national_id || ''), mbox:t?.email ? 'mailto:' + String(t.email).toLowerCase() : '' });
const instructorOf = ins => ins?.name ? { instructor:{ name:ins.name, ...(ins.email ? { mbox:'mailto:' + ins.email } : {}) } } : {};

/* ---------- السياق المشترك ---------- */
function prep(row, cfg){
  const fx = cfg.futurex || {}, base = lmsBase(cfg.lms_url), t = row.trainee || {}, o = row.object || {}, issues = [];
  if(!base) issues.push('رابط المنصة (https) غير مضبوط في إعداد الربط');
  if(!/^[A-Z]+-\d+$/.test(String(fx.platform || ''))) issues.push('رمز المنصة (مثل SAMA-001) يظهر في FutureX عند الربط ولم يُضبط بعد');
  if(!NID_RX.test(String(t.national_id || ''))) issues.push('رقم هوية المتدرب يجب أن يكون 10 أرقام يبدأ بـ1 أو 2 أو 4');
  const course = activityId(base, row);
  const parent = { id:course, objectType:'Activity', definition:{ type:ACT.course, name:nameAr(o.name) } };
  const ctx = (extra = {}) => ({ platform:fx.platform || '', language:'ar-SA', contextActivities:{ parent:[parent] }, ...extra });
  const head = verb => ({ ...(/^[0-9a-f-]{36}$/i.test(row.id) ? { id:row.id } : {}), actor:actorOf(t), verb:verbOf(verb), timestamp:tsOf(row) });
  const mod = moduleCode(row.module);
  return { fx, base, t, o, issues, course, parent, ctx, head, mod };
}

/* registered: العبارة الوحيدة بالوصف وامتدادات المركز */
export function buildRegistered(row, cfg = {}){
  const { fx, base, t, o, issues, course, head } = prep(row, cfg), ins = o.instructor;
  if(!EMAIL_RX.test(t.email || '')) issues.push('بريد المتدرب ناقص');
  if(!t.nationality) issues.push('جنسية المتدرب ناقصة');
  if(!t.birth_date) issues.push('تاريخ ميلاد المتدرب ناقص');
  const desc = plain(o.description);
  if(!desc) issues.push('وصف البرنامج فارغ');
  else if(desc === plain(o.name)) issues.push('وصف البرنامج مطابق لاسمه: يُكتب وصف كامل');
  if(!isoHours(o.hours)) issues.push('عدد ساعات البرنامج غير محدد');
  if(!ins?.name) issues.push(row.ref_kind === 'plan' ? 'الباقة بلا مدرب واحد: يُحدَّد مدرب الباقة قبل الإرسال' : 'لا مدرب مربوط بالدفعة');
  else if(!EMAIL_RX.test(ins.email || '')) issues.push('بريد المدرب ناقص');
  const ext = {
    [NELC + 'lms_url']: base, [NELC + 'program_url']: course,
    [NELC + 'learner_mobile_no']: intlMobile(t.phone), [NELC + 'learner_full_name']: t.full_name || '',
    [NELC + 'learner_nationality']: t.nationality || '', [NELC + 'date_of_birth']: dmy(t.birth_date),
    [NELC + 'platform']: { name:{ 'ar-SA':fx.name_ar || 'مركز سما القدرات للتدريب', 'en-US':fx.name_en || 'Sama Alqodrat Training Center' } } };
  if(isoHours(o.hours)) ext[NELC + 'duration'] = isoHours(o.hours);
  return { issues, statement:{ ...head('registered'),
    object:{ objectType:'Activity', id:course, definition:{ type:ACT.course, name:nameAr(o.name), description:{ 'ar-SA':desc } } },
    context:{ platform:fx.platform || '', language:'ar-SA', extensions:ext, ...instructorOf(ins) } } };
}
/* initialized: أول نشاط بعد التسجيل، على المقرر، بلا وصف ولا امتدادات */
export function buildInitialized(row, cfg = {}){
  const { fx, o, issues, course, head } = prep(row, cfg);
  return { issues, statement:{ ...head('initialized'), object:{ objectType:'Activity', id:course, definition:{ type:ACT.course, name:nameAr(o.name) } },
    context:{ platform:fx.platform || '', language:'ar-SA', ...instructorOf(o.instructor) } } };
}
/* attended: محاضرة البث (virtual classroom) والمدة الفعلية */
export function buildAttended(row, cfg = {}){
  const p = prep(row, cfg), lec = row.lecture || {};
  if(!lec.id) p.issues.push('المحاضرة غير معروفة');
  return { issues:p.issues, statement:{ ...p.head('attended'),
    object:{ objectType:'Activity', id:p.course ? `${p.course}/module/${p.mod}/virtual-classroom/${lec.id}` : '', definition:{ type:ACT.classroom, name:nameAr(lec.title) } },
    result:{ completion:true, duration:isoSeconds(lec.seconds) }, context:p.ctx() } };
}
/* watched: تسجيل البث عند 90٪، والمدة المشاهَدة */
export function buildWatched(row, cfg = {}){
  const p = prep(row, cfg), lec = row.lecture || {};
  if(!lec.id) p.issues.push('المحاضرة غير معروفة');
  return { issues:p.issues, statement:{ ...p.head('watched'),
    object:{ objectType:'Activity', id:p.course ? `${p.course}/module/${p.mod}/video/${lec.id}` : '', definition:{ type:ACT.video, name:nameAr(lec.title) } },
    result:{ completion:true, duration:isoSeconds(lec.seconds) }, context:p.ctx() } };
}
/* attempted: كل محاولة برقمها المتسلسل، والدرجة بحدها الأدنى للنجاح */
export function buildAttempted(row, cfg = {}){
  const p = prep(row, cfg), r = row.result || {};
  if(!r.assignment_id) p.issues.push('الاختبار غير معروف');
  const raw = +r.score || 0, max = +r.max_score || 0, pass = +(p.fx.quiz_pass ?? QUIZ_PASS);
  const min = r.min_score != null ? +r.min_score : Math.ceil(max * pass);
  if(!(max > 0)) p.issues.push('الدرجة القصوى للاختبار غير محددة');
  const dur = r.started_at && r.submitted_at ? (Date.parse(r.submitted_at) - Date.parse(r.started_at)) / 1000 : 0, ok = raw >= min;
  return { issues:p.issues, statement:{ ...p.head('attempted'),
    object:{ objectType:'Activity', id:p.course ? `${p.course}/module/${p.mod}/quiz/${r.assignment_id}` : '', definition:{ type:ACT.quiz, name:nameAr(r.title) } },
    result:{ score:{ raw, min, ...(max ? { max, scaled:Math.round(1000 * raw / max) / 1000 } : {}) }, success:ok, completion:ok, ...(dur > 0 ? { duration:isoSeconds(dur) } : {}) },
    context:p.ctx({ extensions:{ [EXT.attempt]:+r.attempt_no || 1 } }) } };
}
/* completed: الدرس أو الوحدة أو المقرر (detail.scope) */
export function buildCompleted(row, cfg = {}){
  const p = prep(row, cfg), scope = row.detail?.scope || 'course';
  if(scope === 'lesson'){ const it = row.item || {}; if(!it.id) p.issues.push('الدرس غير معروف');
    const unit = moduleCode({ key:it.unit_id || row.module?.key });
    return { issues:p.issues, statement:{ ...p.head('completed'),
      object:{ objectType:'Activity', id:p.course ? `${p.course}/module/${unit}/lesson/${it.id}` : '', definition:{ type:ACT.lesson, name:nameAr(it.title) } },
      result:{ completion:true, duration:isoSeconds(60 * (+it.minutes || ITEM_MIN[it.kind] || ITEM_MIN.text)) }, context:p.ctx() } }; }
  if(scope === 'module'){ const u = row.unit || {}; if(!u.id) p.issues.push('الوحدة غير معروفة');
    return { issues:p.issues, statement:{ ...p.head('completed'),
      object:{ objectType:'Activity', id:p.course ? `${p.course}/module/${moduleCode({ key:u.id })}` : '', definition:{ type:ACT.module, name:nameAr(u.title) } },
      result:{ completion:true }, context:p.ctx() } }; }
  return { issues:p.issues, statement:{ ...p.head('completed'),
    object:{ objectType:'Activity', id:p.course, definition:{ type:ACT.course, name:nameAr(p.o.name) } },
    result:{ completion:true, success:true }, context:{ platform:p.fx.platform || '', language:'ar-SA' } } };
}
/* progressed: نسبة متزايدة على المقرر */
export function buildProgressed(row, cfg = {}){
  const p = prep(row, cfg), v = Math.max(0, Math.min(1, +row.detail?.scaled || 0));
  return { issues:p.issues, statement:{ ...p.head('progressed'),
    object:{ objectType:'Activity', id:p.course, definition:{ type:ACT.course, name:nameAr(p.o.name) } },
    result:{ score:{ scaled:Math.round(v * 100) / 100 }, completion:v >= 1 }, context:{ platform:p.fx.platform || '', language:'ar-SA' } } };
}
/* rated: تقييم المتدرب للبرنامج من 5 مع نص */
export function buildRated(row, cfg = {}){
  const p = prep(row, cfg), r = row.rating || {}, stars = Math.max(0, Math.min(5, +r.stars || 0));
  if(!stars) p.issues.push('التقييم بلا درجة');
  if(!String(r.review || '').trim()) p.issues.push('التقييم بلا نص');
  return { issues:p.issues, statement:{ ...p.head('rated'),
    object:{ objectType:'Activity', id:p.course, definition:{ type:ACT.course, name:nameAr(p.o.name) } },
    result:{ score:{ scaled:Math.round(stars / 5 * 100) / 100, raw:stars, min:0, max:5 }, response:plain(r.review) }, context:{ platform:p.fx.platform || '', language:'ar-SA' } } };
}
/* earned: نسخة إفادة المتدرب (معرّفها) ورابطها العام (حقل مستقل) */
export const certUrl = (base, token) => base && token ? `${base}#cert-${token}` : '';
export function buildEarned(row, cfg = {}){
  const p = prep(row, cfg), c = row.certificate || {}, url = certUrl(p.base, c.token);
  if(!c.id) p.issues.push('الإفادة غير معروفة');
  if(!url) p.issues.push('لا رابط عام للإفادة');
  return { issues:p.issues, statement:{ ...p.head('earned'),
    object:{ objectType:'Activity', id:p.course ? `${p.course}/certificate/${c.id}` : '', definition:{ type:ACT.certificate, name:nameAr(`إفادة إتمام ${p.o.name || ''}`.trim()) } },
    context:p.ctx({ extensions:{ [EXT.cert]:url } }) } };
}
const BUILDERS = { registered:buildRegistered, initialized:buildInitialized, attended:buildAttended, watched:buildWatched, attempted:buildAttempted,
  completed:buildCompleted, progressed:buildProgressed, rated:buildRated, earned:buildEarned };
export const buildStatement = (row, cfg = {}) => (BUILDERS[row.verb] || buildRegistered)(row, cfg);

/* ---------- فحص الرحلة وفق قائمة التحقق الآلي ---------- */
const ID_RX = /^https:\/\/[^\s]+\/course\/[^/\s]+(\/module\/[^/\s]+(\/(lesson|video|quiz|virtual-classroom)\/[^/\s]+)?|\/certificate\/[^/\s]+)?$/;
const TYPE_OF = { watched:[ACT.video], attended:[ACT.classroom], attempted:[ACT.quiz], earned:[ACT.certificate],
  completed:[ACT.lesson, ACT.module, ACT.course], registered:[ACT.course], initialized:[ACT.course], progressed:[ACT.course], rated:[ACT.course] };
/* statements: عبارات متدرب واحد (أو أكثر) مرتبة زمنيًا. يعيد [{rule, ok, note}] */
export function validateJourney(statements){
  const out = [], add = (rule, ok, note = '') => out.push({ rule, ok:!!ok, note });
  const byCourse = {};
  statements.forEach(s => { const c = s.context?.contextActivities?.parent?.[0]?.id || s.object?.id; const k = (s.actor?.name || '') + '|' + c.replace(/\/(module|certificate)\/.*$/, ''); (byCourse[k] ||= []).push(s); });
  const verbs = new Set(statements.map(s => Object.keys(VERB_IRI).find(k => VERB_IRI[k] === s.verb?.id)));
  add('عبارة تسجيل لكل رحلة', Object.values(byCourse).every(list => list.some(s => s.verb.id === VERB_IRI.registered)));
  ['registered', 'initialized', 'watched', 'completed', 'attempted', 'progressed'].forEach(v => add(`وجود ${v}`, verbs.has(v)));
  const keys = statements.map(s => [s.actor?.name, s.verb?.id, s.object?.id, s.context?.extensions?.[EXT.attempt] || '', s.result?.score?.scaled ?? ''].join('|'));
  add('لا عبارات مكررة', new Set(keys).size === keys.length);
  Object.values(byCourse).forEach(list => {
    const pr = list.filter(s => s.verb.id === VERB_IRI.progressed).map(s => s.result?.score?.scaled || 0);
    add('التقدم متزايد', pr.every((v, i) => !i || v > pr[i - 1]));
    const at = {}; list.filter(s => s.verb.id === VERB_IRI.attempted).forEach(s => (at[s.object.id] ||= []).push(s.context?.extensions?.[EXT.attempt]));
    add('أرقام المحاولات متسلسلة', Object.values(at).every(a => a.every((n, i) => n === i + 1)));
    const reg = list.find(s => s.verb.id === VERB_IRI.registered), ini = list.find(s => s.verb.id === VERB_IRI.initialized);
    add('التسجيل والبدء ليسا في اللحظة نفسها', !reg || !ini || reg.timestamp !== ini.timestamp);
    const cid = reg?.object?.id; add('معرّف المقرر ثابت ومطابق لـparent', !cid || list.every(s => (s.context?.contextActivities?.parent?.[0]?.id || s.object.id.replace(/\/(module|certificate)\/.*$/, '')) === cid));
  });
  add('المعرّفات بصيغة الدليل', statements.every(s => ID_RX.test(String(s.object?.id || ''))));
  add('نوع الكائن مناسب للفعل', statements.every(s => { const v = Object.keys(VERB_IRI).find(k => VERB_IRI[k] === s.verb?.id); return (TYPE_OF[v] || []).includes(s.object?.definition?.type); }));
  add('الوصف والامتدادات في التسجيل وحده', statements.every(s => s.verb.id === VERB_IRI.registered
    || (!s.object?.definition?.description && !Object.keys(s.context?.extensions || {}).some(k => k.startsWith(NELC)) && !s.context?.contextActivities?.parent?.[0]?.definition?.description)));
  add('رمز المنصة في كل العبارات', statements.every(s => /^[A-Z]+-\d+$/.test(String(s.context?.platform || ''))));
  add('رقم الهوية صحيح الصيغة', statements.every(s => NID_RX.test(String(s.actor?.name || ''))));
  add('المحاولة: success = الدرجة ≥ الحد الأدنى', statements.filter(s => s.verb.id === VERB_IRI.attempted).every(s => s.result?.score?.min != null && s.result.success === (s.result.score.raw >= s.result.score.min)));
  add('التقييم بين 0 و1 ومعه نص', statements.filter(s => s.verb.id === VERB_IRI.rated).every(s => s.result?.score?.scaled >= 0 && s.result.score.scaled <= 1 && String(s.result.response || '').trim()));
  add('الإفادة: المعرّف والرابط مختلفان', statements.filter(s => s.verb.id === VERB_IRI.earned).every(s => s.context?.extensions?.[EXT.cert] && s.context.extensions[EXT.cert] !== s.object.id));
  add('بلا HTML في الأسماء والأوصاف', statements.every(s => !/<[^>]+>/.test(JSON.stringify(s.object?.definition || {}))));
  return out;
}
