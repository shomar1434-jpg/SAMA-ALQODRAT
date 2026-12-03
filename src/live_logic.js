/* =====================================================================
   قاعة البث الداخلية (الخطوة CH، قرار المالك 3 ديسمبر): بث المدرب من المنصة نفسها بلا Zoom ولا يوتيوب.
   • لكل محاضرة من الجدول الثابت قاعة للمدرب، وهو حر في البث من عدمه (قرار المالك: لا «سأبث اليوم» ولا تنبيه قبل الموعد).
   • بمجرد أن يشارك المدرب شاشته يبدأ البث (live_started_at): يصل المتدرب إشعار فوري، وتضيء الإشارة الخضراء، ونغمة بدء البث؛ «إنهاء البث» (live_ended_at).
   • المايكات مغلقة افتراضيًا؛ المدرب يفتحها للجميع (mics_open) أو لمتدرب بعينه (live_mics).
   • المحادثة واليد والتفاعلات أحداث في live_events (لا تُكتب مباشرة، بل عبر live_send)، والتسجيل أجزاء 10 دقائق في حاوية lectures الخاصة.
   ↔ supabase/migrations/…_live_room.sql (live_role، live_send، teacher_live، live_join، live_notify_start، lecture_object_ok)
   ===================================================================== */
export const LIVE_OPEN_EARLY_MIN = 15;              // يبدأ المدرب البث قبل الموعد بربع ساعة على الأكثر
export const LIVE_GRACE_MIN = 30;                   // يُسمح بالبدء بعد نهاية الموعد بنصف ساعة (تأخر)
export const CHAT_MAX = 300;
export const EVENTS_PER_MIN = 20;                   // حد أحداث كل مشارك في الدقيقة
export const PART_SECONDS = 600;                    // جزء تسجيل كل 10 دقائق (≤ 50 ميغابايت)
export const REACTIONS = ['👍', '❤️', '👏', '😂', '😮', '🎉'];
export const STUDENT_KINDS = ['chat', 'hand', 'unhand', 'react'];
export const LIVE_TXT = { idle:'لم يبدأ البث', on:'مباشر الآن', done:'انتهى البث' };
export const PIP_DEFAULT = { x: 0.02, y: 0.03, w: 0.24 };   // موضع كاميرا المدرب (كسور من الشاشة، من اليمين)

/* حالة القاعة من الطوابع: لم يبدأ/مباشر/انتهى */
export function liveState(l){
  if(!l || l.status === 'cancelled') return 'idle';
  if(l.live_ended_at) return 'done';
  return l.live_started_at ? 'on' : 'idle';
}
/* هل يستطيع المدرب بدء البث الآن؟ من (الموعد − 15 دقيقة) حتى (النهاية + 30 دقيقة)، والمحاضرة غير ملغاة ولا منتهية */
export function canStart(l, now = Date.now()){
  if(!l || l.status === 'cancelled' || l.live_ended_at) return false;
  const s = Date.parse(l.starts_at), e = s + (+l.minutes || 0) * 60000;
  return now >= s - LIVE_OPEN_EARLY_MIN * 60000 && now <= e + LIVE_GRACE_MIN * 60000;
}
/* مايك المتدرب مسموح؟ */
export const micAllowed = (l, mics = [], traineeId) => !!l?.mics_open || mics.some(m => m.trainee_id === traineeId && m.allowed);
/* أول اسم فقط في القاعة (خصوصية: لا أسماء كاملة بين الزملاء) */
export const firstName = n => String(n || '').trim().split(/\s+/)[0] || 'متدرب';
/* تنظيف نص المحادثة */
export function cleanChat(s){
  const v = String(s ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim();
  if(!v) throw new Error('اكتب رسالة');
  if(v.length > CHAT_MAX) throw new Error(`الرسالة أطول من ${CHAT_MAX} حرف`);
  return v;
}
/* الأيدي المرفوعة الآن من سجل الأحداث (آخر حدث لكل متدرب) */
export function raisedHands(events = []){
  const last = new Map();
  for(const e of events) if(['hand', 'unhand', 'lower'].includes(e.kind)){ const id = e.kind === 'lower' ? e.data?.trainee_id : e.trainee_id; if(id) last.set(id, e); }
  return [...last.values()].filter(e => e.kind === 'hand').map(e => ({ trainee_id:e.trainee_id, name:e.name, at:e.at })).sort((a, b) => String(a.at).localeCompare(String(b.at)));
}
/* موضع الكاميرا داخل الإطار (كسور 0..1)، مع الحفاظ على بقائها كاملة داخل الشاشة */
export function clampPip(p = {}){
  const w = Math.min(0.45, Math.max(0.12, +p.w || PIP_DEFAULT.w));
  const c = (v, max) => Math.min(max, Math.max(0, Number.isFinite(+v) ? +v : 0));
  return { x: c(p.x ?? PIP_DEFAULT.x, 1 - w), y: c(p.y ?? PIP_DEFAULT.y, 1 - w * 0.75), w };
}
/* إشعار بدء البث (محليًا ↔ live_notify_start داخل teacher_live('start')): لحظة مشاركة الشاشة، لكل متدرب في نطاق المحاضرة مرة واحدة */
export function liveStartNotes(l, trainees, now = Date.now()){
  const day = new Date(now + 3 * 3600e3).toISOString().slice(0, 10);
  return trainees.map(t => ({ to:'student', trainee_id:t.id, date:day, kind:'live_on', sender:'system', dedupe_key:`liveon:${l.id}:${t.id}`,
    text:`بدأ البث المباشر «${l.title}» الآن. انضم من تبويب «البث المباشر».` }));
}
/* المتدربون في نطاق المحاضرة (محليًا ↔ live_role): اشتراك قائم في القسم والمقرر، أو تسجيل في الدفعة */
export function lectureTrainees(D, l){
  const ok = t => !l.test_only || t.is_test;   // «بث تجريبي» (الخطوة CI): الحسابات التجريبية وحدها
  if(l.cohort_id) return (D.enrollments || []).filter(e => e.cohort_id === l.cohort_id && e.status !== 'ملغى').map(e => (D.trainees || []).find(t => t.id === e.trainee_id)).filter(t => t && ok(t));
  const ids = new Set((D.subscriptions || []).filter(s => ['pending', 'active'].includes(s.status) && s.section === l.section && (s.subjects || []).includes(l.subject)).map(s => s.trainee_id));
  return (D.trainees || []).filter(t => ids.has(t.id) && ok(t));
}
/* المتبقي حتى البداية بنص قصير */
export function untilTxt(l, now = Date.now()){
  const m = Math.round((Date.parse(l.starts_at) - now) / 60000);
  if(m <= 0) return 'الآن';
  if(m < 60) return `بعد ${m} دقيقة`;
  const h = Math.floor(m / 60), r = m % 60; return `بعد ${h} ساعة${r ? ` و${r} دقيقة` : ''}`;
}
