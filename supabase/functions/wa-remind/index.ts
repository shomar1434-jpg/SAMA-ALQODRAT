// تذكير القسط من رقم واتساب المركز عبر WhatsApp Cloud API (الخطوة DB، طلب المالك 24 ديسمبر).
// - الطابور wa_outbox يملؤه run_installment_reminders() يوم 26 (الاستحقاق يوم 27) لجوال المتدرب وجوال ولي الأمر.
// - لا يرسل شيئًا حتى تُضبط أسرار الدوال (لا تُكتب في الكود ولا في المحادثة):
//     WA_TOKEN (رمز الوصول الدائم من Meta)، WA_PHONE_NUMBER_ID (معرّف رقم المركز بعد ربطه بميزة «التعايش» Coexistence)،
//     WA_TEMPLATE (اسم القالب المعتمد من Meta، الافتراضي sama_installment_reminder)، WA_TEMPLATE_LANG (الافتراضي ar)،
//     WA_GRAPH_VERSION (الافتراضي v21.0)، WA_CRON_SECRET (لاستدعاء المهمة المجدولة).
// - القالب (فئة «إشعار خدمة» Utility) بثلاثة متغيرات: {{1}} «ولي الأمر» أو «المتدرب»، {{2}} اسم الباقة، {{3}} مبلغ القسط.
//   نصه نص المالك نفسه: عزيزي {{1}} / نذكرك بقرب موعد الدفعة المستحقة عليكم للمركز / عن باقة القدرات ({{2}}) /
//   بمبلغ القسط ({{3}} ريال) للدفعة المستحقة / مع جزيل شكرنا و تقديرنا / قسم التحصيل - مركز سما القدرات للتدريب
// - يستدعيه مسؤول أو مسؤول الفوترة بجلسته، أو مهمة مجدولة بترويسة x-cron-secret. كل رسالة تُعلَّم sent أو failed فلا تتكرر.
import { createClient } from "jsr:@supabase/supabase-js@2";

const ORIGINS = ["https://shomar1434-jpg.github.io", ...String(Deno.env.get("ALLOWED_ORIGINS") || "").split(",").map((s) => s.trim()).filter(Boolean)];
const originOk = (o: string) => ORIGINS.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
const CORS = { "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-cron-secret", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
const URL_ = Deno.env.get("SUPABASE_URL")!, ANON = Deno.env.get("SUPABASE_ANON_KEY")!, SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON = Deno.env.get("WA_CRON_SECRET") || "";
const TOKEN = Deno.env.get("WA_TOKEN") || "", PHONE_ID = Deno.env.get("WA_PHONE_NUMBER_ID") || "";
const TEMPLATE = Deno.env.get("WA_TEMPLATE") || "sama_installment_reminder", LANG = Deno.env.get("WA_TEMPLATE_LANG") || "ar", VER = Deno.env.get("WA_GRAPH_VERSION") || "v21.0";

const json = (req: Request, b: unknown, status = 200) => {
  const o = req.headers.get("Origin") || "";
  return new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json", "Access-Control-Allow-Origin": originOk(o) ? o : ORIGINS[0] } });
};
const intl = (ph: string) => /^05\d{8}$/.test(ph) ? "966" + ph.slice(1) : "";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { ...CORS, "Access-Control-Allow-Origin": originOk(req.headers.get("Origin") || "") ? req.headers.get("Origin")! : ORIGINS[0] } });
  if (req.method !== "POST") return json(req, { error: "طريقة غير مدعومة" }, 405);
  try {
    const cronOk = !!CRON && req.headers.get("x-cron-secret") === CRON;
    if (!cronOk) {
      const user = createClient(URL_, ANON, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } }, auth: { persistSession: false } });
      const [{ data: adm }, { data: fin }] = await Promise.all([user.rpc("is_admin"), user.rpc("is_finance")]);
      if (adm !== true && fin !== true) return json(req, { error: "غير مصرح" }, 403);
    }
    if (!TOKEN || !PHONE_ID) return json(req, { error: "واتساب الأعمال غير مربوط بعد: أضف WA_TOKEN و WA_PHONE_NUMBER_ID في أسرار الدوال." }, 409);
    const db = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: list, error } = await db.rpc("wa_outbox_pending", { p_limit: 200 });
    if (error) throw new Error("تعذّر قراءة الطابور");
    let sent = 0, failed = 0;
    for (const m of (list || []) as { id: string; phone: string; to: string; plan: string; amount: number }[]) {
      const to = intl(m.phone);
      if (!to) { await db.rpc("wa_outbox_mark", { p_id: m.id, p_ok: false, p_error: "رقم غير صالح" }); failed++; continue; }
      const body = { messaging_product: "whatsapp", to, type: "template", template: { name: TEMPLATE, language: { code: LANG },
        components: [{ type: "body", parameters: [{ type: "text", text: m.to === "guardian" ? "ولي الأمر" : "المتدرب" }, { type: "text", text: m.plan }, { type: "text", text: String(Math.round(+m.amount * 100) / 100) }] }] } };
      const r = await fetch(`https://graph.facebook.com/${VER}/${PHONE_ID}/messages`, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r.ok) { await db.rpc("wa_outbox_mark", { p_id: m.id, p_ok: true, p_error: "" }); sent++; }
      else { let e = ""; try { e = (await r.json())?.error?.message || ""; } catch { /* */ } await db.rpc("wa_outbox_mark", { p_id: m.id, p_ok: false, p_error: e.slice(0, 280) || String(r.status) }); failed++; }
    }
    return json(req, { ok: true, sent, failed });
  } catch (e) {
    return json(req, { error: (e as Error).message || "خطأ غير متوقع" }, 500);
  }
});
