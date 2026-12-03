/* =====================================================================
   «تفعيل الجهاز»: دخول البوابات دون مزود رسائل. تصدر الإدارة رمز تفعيل لمرة واحدة لرقم الجوال ودوره،
   يدخله صاحبه مرة فيُعتمد جهازه ويبقى داخلًا. جهاز جديد = رمز جديد من الإدارة. مطابق لـ …_device_activation.sql.
   ===================================================================== */
export const ACT_TTL_DAYS = 7, ACT_MAX_FAILS = 5, ACT_WINDOW_MIN = 10;   // الخطوة CF: القفل 10 دقائق (قرار المالك 3 ديسمبر)
export const ACT_FAIL = 'رمز التفعيل غير صحيح أو منتهٍ. اطلب رمزًا جديدًا من إدارة المركز.';
export const ACT_LOCKED = 'محاولات كثيرة خاطئة. حاول بعد ساعة أو راجع إدارة المركز.';
export const newActCode = () => { const a = new Uint32Array(1); (globalThis.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : (a[0] = Math.floor(Math.random() * 4294967296)); return String(100000 + (a[0] % 900000)); };
/* فحص رمز التفعيل: رسالة واحدة للخطأ والمنتهي والمستخدَم، وقفل بعد 5 محاولات خاطئة في الساعة */
export function checkActivation(D, phone, role, code, now = Date.now()){
  const since = now - ACT_WINDOW_MIN * 60000, fails = (D.activation_attempts || []).filter(a => a.phone === phone && !a.ok && Date.parse(a.at) >= since).length;
  if(fails >= ACT_MAX_FAILS) return { ok:false, locked:true, error:ACT_LOCKED };
  const a = (D.activations || []).find(x => x.phone === phone && x.role === role && !x.used_at && !x.revoked && Date.parse(x.expires_at) > now && x.code === String(code));
  return a ? { ok:true, activation:a } : { ok:false, error:ACT_FAIL };
}
/* الخطوة CE ↔ act_lock_since/act_lock_msg: عدّ المحاولات يبدأ من آخر ساعة أو من آخر مهلة فتحتها الإدارة للحساب إن كانت أحدث،
   ورسالة القفل بالدقائق المتبقية (null = غير مقفل) */
export function lockSince(D, phone, role, now = Date.now()){
  const w = (D.act_windows || []).filter(x => x.phone === phone && x.role === role).map(x => Date.parse(x.created_at));
  return Math.max(now - ACT_WINDOW_MIN * 60000, ...w);
}
export function lockMsg(D, key, since, tail, now = Date.now()){
  const f = (D.activation_attempts || []).filter(a => a.phone === key && !a.ok && Date.parse(a.at) >= since).map(a => Date.parse(a.at)).sort((a, b) => b - a);
  if(f.length < ACT_MAX_FAILS) return null;
  const min = Math.max(1, Math.ceil((f[ACT_MAX_FAILS - 1] + ACT_WINDOW_MIN * 60000 - now) / 60000));
  return `محاولات كثيرة خاطئة. حاول بعد ${min} دقيقة، ${tail}`;
}
/* الخطوة CF ↔ act_left/act_left_txt: المحاولات المتبقية بعد تسجيل محاولة خاطئة */
export function actLeft(D, key, since){ return Math.max(0, ACT_MAX_FAILS - (D.activation_attempts || []).filter(a => a.phone === key && !a.ok && Date.parse(a.at) >= since).length); }
export const actLeftTxt = n => n <= 0 ? ' أُوقفت المحاولات 10 دقائق.' : n === 1 ? ' بقيت لك محاولة واحدة قبل إيقاف المحاولات 10 دقائق.' : n === 2 ? ' بقيت لك محاولتان.' : ` بقيت لك ${n} محاولات.`;
export const actStatus = (a, now = Date.now()) => a.used_at ? 'used' : a.revoked ? 'revoked' : Date.parse(a.expires_at) <= now ? 'expired' : 'active';
/* الدخول برقم الهوية: يُحوَّل داخليًا إلى جوال الحساب حسب الدور (المتدرب: هويته؛ ولي الأمر: هوية ابنه؛ المدرب: هويته). يبقى الجوال مقبولًا للتوافق */
export const REQ_TTL_MIN = 15, REQ_MAX_HOUR = 5;
export function resolveIdent(D, ident, role){
  const v = String(ident || '').replace(/\D/g, ''); if(/^05\d{8}$/.test(v)) return v; if(!/^[12]\d{9}$/.test(v)) return null;
  if(role === 'teacher') return (D.teachers || []).find(t => t.active !== false && t.national_id === v)?.phone || null;
  const t = (D.trainees || []).find(x => x.national_id === v); return !t ? null : role === 'guardian' ? (t.guardian_phone || null) : (t.phone || null);
}
export const deviceShort = id => String(id || '').replace(/-/g, '').slice(0, 4).toUpperCase();
export const reqLive = (r, now = Date.now()) => !r.used_at && Date.parse(r.expires_at) > now;
/* الخطوة AT (قرار المالك): المسؤول يفتح «تفعيل» لمدة محددة لجهاز واحد (activation_windows ↔ admin_open_activation)،
   والرمز يصدر لجهاز صاحب الحساب ويظهر عليه وحده (request_login يعيده للجلسة نفسها)، ولا ترى الإدارة رمزًا ولا جهازًا. */
export const WINDOW_MINUTES = [[15, '15 دقيقة'], [60, 'ساعة'], [1440, '24 ساعة'], [4320, '3 أيام']];
export const windowLive = (w, now = Date.now()) => !!w && !w.used_at && !w.revoked && Date.parse(w.expires_at) > now;
/* pw (الخطوة CC): عيّن كلمة مرور ويدخل بها متى شاء، لكن لا جهاز داخل الآن */
export const ACT_STATE = { on:'تم التفعيل', pw:'مفعّل · غير داخل الآن', wait:'بانتظار التفعيل', none:'لم يُفعَّل' };
export const NO_WINDOW = 'لم يُفتح التفعيل لحسابك بعد. اطلب من إدارة المركز «تفعيل» حسابك، ثم اضغط «رمز التحقق» مرة أخرى. وإن كانت لك كلمة مرور فاضغط «الدخول بكلمة المرور».';
/* الخطوة CF: بعد إرسال الطلب تنتظر الشاشة نفسها تفعيل الإدارة ويظهر الرمز فيها تلقائيًا */
export const WAIT_TXT = 'وصل طلبك إلى إدارة المركز. ابقَ في هذه الصفحة: سيظهر رمز التحقق هنا تلقائيًا فور تفعيل حسابك.';
/* إضافة جهاز آخر من الجهاز المفعّل (الخطوة BI ↔ portal_device_link / link_device) */
export const LINK_TTL_MIN = 10, LINK_MAX_HOUR = 5;
export const DEV_LINK_FAIL = 'رمز الربط غير صحيح أو منتهٍ. اطلب رمزًا جديدًا من جهازك المفعّل.';
export const linkLive = (c, now = Date.now()) => !!c && !c.used_at && Date.parse(c.expires_at) > now;
export const actMessage = (name, url) => `السلام عليكم ${name}،\nفُتح تفعيل حسابك في ${'مركز سما القدرات للتدريب'}.\nادخل من: ${url}\nاكتب رقم هويتك ثم اضغط «رمز التحقق»، فيظهر لك الرمز على جهازك، اكتبه ليُعتمد جهازك ويبقى داخلًا.\nلا تشارك الرمز مع أحد.`;
/* بصمة الرمز (محليًا كما في act_hash بالخادم): SHA-256 عند توفره، وإلا بصمة بديلة للوضع التجريبي */
export async function sha256(t){ try { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
  catch(_){ let h = 2166136261; for(let i = 0; i < t.length; i++){ h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return 'f' + (h >>> 0).toString(16); } }
/* كلمة مرور البوابات (الخطوة BJ ↔ pw_ok / portal_set_password / portal_password_login) */
export const PW_RULE = 'كلمة المرور 8 أحرف على الأقل، وفيها حرف ورقم';
export const PW_FAIL = 'رقم الهوية أو كلمة المرور غير صحيحة. إن كانت أول مرة فاختر «أول دخول برمز التحقق».';
export const pwOk = p => typeof p === 'string' && p.length >= 8 && p.length <= 72 && /[0-9]/.test(p) && /[^0-9\s]/.test(p);
export function checkPassword(p, confirm){
  if(!pwOk(p)) throw new Error(PW_RULE);
  if(p !== confirm) throw new Error('كلمتا المرور غير متطابقتين');
  return true;
}
