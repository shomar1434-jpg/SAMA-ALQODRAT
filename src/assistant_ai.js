/* =====================================================================
   الخطوة CW (طلب المالك 16 ديسمبر): طبقة ثانية خلف مكتبة مساعد سما.
   - المكتبة المعتمدة تجيب أولًا كما هي (matchResponse). النموذج لا يُسأل إلا إذا لم تجد المكتبة ردًّا.
   - النموذج يجيب من المحتوى المنشور وحده (ردود المكتبة، البرامج، الباقات، السياسات المنشورة)
     الذي تختاره الدالة assistant_ai_begin، ولا يرى أي بيانات متدرب.
   - الرد بشكل ثابت يُتحقق منه هنا وفي الدالة supabase/functions/assistant-ai (validateAiReply ↔ checkReply).
   - معطّل افتراضيًا (settings.assistant_ai_enabled) وبحدود يومية للجهاز والشبكة وسقف يومي عام.
   ↔ supabase/migrations/…_assistant_ai.sql
   ===================================================================== */
export const AI_MOODS = ['positive', 'neutral', 'negative', 'curious', 'frustrated', 'confused'];
export const AI_DEFAULTS = { assistant_ai_enabled: false, assistant_ai_per_device: 10, assistant_ai_per_ip: 60, assistant_ai_daily_cap: 500 };
export const AI_KEEP_DAYS = 60;
export const AI_NOTE = 'رد آلي من محتوى المركز المنشور؛ للتأكيد تواصل مع المركز.';
export const AI_Q_MAX = 650;

/* إخفاء الأرقام الطويلة والبريد من السؤال قبل حفظه للمراجعة ↔ as_ai_mask */
export function maskQuestion(q) {
  return String(q || '').slice(0, AI_Q_MAX)
    .replace(/[0-9٠-٩][0-9٠-٩\s-]{4,}[0-9٠-٩]/g, '•••')
    .replace(/[^\s@]+@[^\s@]+/g, '•••').trim();
}

/* التحقق من رد النموذج: نص محدود، أسئلة متابعة ≤3، مزاج من القائمة، ومنتج من المعروض فقط ↔ checkReply */
export function validateAiReply(raw, productIds = []) {
  if (!raw || typeof raw !== 'object') return null;
  const response = String(raw.response || '').trim().slice(0, 1500);
  if (!response) return null;
  const sq = Array.isArray(raw.suggested_questions) ? raw.suggested_questions : [];
  const suggested_questions = sq.map(x => String(x || '').trim().slice(0, 80)).filter(Boolean).slice(0, 3);
  const mood = AI_MOODS.includes(raw.user_mood) ? raw.user_mood : 'neutral';
  const r = raw.redirect_to_agent || {};
  const redirect = { should: !!r.should_redirect, reason: r.should_redirect ? String(r.reason || '').slice(0, 200) : '' };
  const p = raw.product || null;
  const product = p && ['program', 'plan'].includes(p.kind) && productIds.includes(String(p.id)) ? { kind: p.kind, id: String(p.id) } : null;
  return { ok: true, response, suggested_questions, mood, redirect, product, answered: raw.context_used !== false };
}

/* إعدادات الطبقة (لمدير النظام) ↔ admin_assistant_ai_settings */
export function checkAiSettings(p = {}) {
  const n = (k, lo, hi, msg) => { const v = Math.round(+p[k]); if (!(v >= lo && v <= hi)) throw new Error(msg); return v; };
  return {
    assistant_ai_enabled: !!p.assistant_ai_enabled,
    assistant_ai_per_device: n('assistant_ai_per_device', 1, 100, 'أسئلة الجهاز في اليوم بين 1 و100'),
    assistant_ai_per_ip: n('assistant_ai_per_ip', 1, 2000, 'أسئلة الشبكة في اليوم بين 1 و2000'),
    assistant_ai_daily_cap: n('assistant_ai_daily_cap', 1, 20000, 'السقف اليومي العام بين 1 و20000'),
  };
}
export const aiSettingsOf = s => ({ ...AI_DEFAULTS, ...Object.fromEntries(Object.keys(AI_DEFAULTS).filter(k => s && s[k] != null).map(k => [k, s[k]])) });
