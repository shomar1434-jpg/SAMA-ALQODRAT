/* =====================================================================
   الربط مع المنصة الوطنية للتعليم الإلكتروني FutureX بمعيار xAPI (الخطوة CQ، طلب المالك 11 ديسمبر).
   - checkElearning ↔ reg_elearning_check: البرنامج أو الباقة «المرخّصة إلكترونيًا» تُلزم الجنسية والبريد وتاريخ الميلاد.
   - xapiOutboxLocal ↔ admin_xapi_outbox: أحداث التسجيل في البرامج والباقات المرخّصة (لغير الحسابات التجريبية).
   - buildRegistered: يبني عبارة «registered» وفق دليل ملف NELC، ويعيد ما ينقصها (issues) قبل أي إرسال.
   لا إرسال هنا: الإرسال من الخادم فقط في خطوة لاحقة، بعد أن يمنح المركز الوطني بيانات الربط.
   ===================================================================== */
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
  if(row.ref_kind === 'plan') issues.push('الباقة بلا مدرب واحد: يُحدَّد مدرب الباقة قبل الإرسال');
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
