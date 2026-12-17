// إرسال عبارات xAPI إلى نظام سجلات التعلم (LRS) في المركز الوطني للتعليم الإلكتروني (الخطوة CX).
// - لا يعمل في وضع «معاينة» (settings.futurex.mode = preview).
// - بيانات الربط من أسرار الدوال فقط، كما تظهر في FutureX ملفَّ JSON:
//     XAPI_STAGING_JSON (بيئة الاختبار، الوضع sandbox) و XAPI_PRODUCTION_JSON (الإنتاج، الوضع production).
//   لا تُطبع ولا تُعاد في أي رد. وبيانات الاختبار لا تُستعمل في الإنتاج.
// - يستدعيه مسؤول من صفحة «الربط مع FutureX» (بجلسته)، أو مهمة مجدولة بترويسة x-cron-secret = XAPI_CRON_SECRET.
// - الترتيب: registered أولًا ثم initialized ثم الأحداث بترتيب وقوعها (xapi_send_batch)، ولا يُرسل حدث قبل تسجيل متدربه في المقرر.
// - العبارة تُبنى بالوحدة نفسها التي تعرضها الواجهة (../_shared/xapi_build.js)، والناقصة لا تُرسل.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { buildStatement } from "../_shared/xapi_build.js";

const ORIGINS = ["https://smaalgodrat.com", "https://www.smaalgodrat.com", "https://shomar1434-jpg.github.io", ...String(Deno.env.get("ALLOWED_ORIGINS") || "").split(",").map((s) => s.trim()).filter(Boolean)];
const originOk = (o: string) => ORIGINS.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
const CORS = { "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-cron-secret", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
const URL_ = Deno.env.get("SUPABASE_URL")!, ANON = Deno.env.get("SUPABASE_ANON_KEY")!, SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON = Deno.env.get("XAPI_CRON_SECRET") || "";

const json = (req: Request, b: unknown, status = 200) => {
  const o = req.headers.get("Origin") || "";
  return new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json", "Access-Control-Allow-Origin": originOk(o) ? o : ORIGINS[0] } });
};

type Creds = { endpoint: string; key: string; secret: string; platform: string };
// صيغة ملف FutureX غير منشورة بأسماء ثابتة: نقرأ الحقول بأسمائها الشائعة
function readCreds(raw: string): Creds | null {
  let j: Record<string, unknown>;
  try { j = JSON.parse(raw); } catch { return null; }
  const flat: Record<string, string> = {};
  const walk = (o: unknown) => { if (o && typeof o === "object") for (const [k, v] of Object.entries(o as Record<string, unknown>)) { if (v && typeof v === "object") walk(v); else flat[k.toLowerCase()] = String(v ?? ""); } };
  walk(j);
  const pick = (...names: string[]) => { for (const n of names) for (const [k, v] of Object.entries(flat)) if (k.replace(/[^a-z]/g, "") === n && v) return v; return ""; };
  const endpoint = pick("endpoint", "lrsendpoint", "url", "lrsurl", "baseurl", "endpointurl");
  const key = pick("key", "username", "clientid", "keyid", "apikey", "lrskey", "user");
  const secret = pick("secret", "password", "clientsecret", "keysecret", "lrssecret", "apisecret");
  const platform = pick("platform", "platformkey", "platformcode", "providercode", "code");
  if (!/^https:\/\//.test(endpoint) || !key || !secret) return null;
  return { endpoint, key, secret, platform };
}
const statementsUrl = (e: string) => e.replace(/\/+$/, "").replace(/\/statements$/, "") + "/statements";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { ...CORS, "Access-Control-Allow-Origin": originOk(req.headers.get("Origin") || "") ? req.headers.get("Origin")! : ORIGINS[0] } });
  if (req.method !== "POST") return json(req, { error: "طريقة غير مدعومة" }, 405);
  try {
    // الصلاحية: مسؤول بجلسته، أو المهمة المجدولة بسرّها
    const cronOk = !!CRON && req.headers.get("x-cron-secret") === CRON;
    if (!cronOk) {
      const user = createClient(URL_, ANON, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } }, auth: { persistSession: false } });
      const { data: adm } = await user.rpc("is_admin");
      if (adm !== true) return json(req, { error: "غير مصرح" }, 403);
    }
    const db = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: batch, error: be } = await db.rpc("xapi_send_batch", { p_limit: 200 });
    if (be) throw new Error("تعذّر قراءة الطابور");
    const fx = batch?.futurex || {}, mode = fx.mode || "preview";
    if (mode === "preview") return json(req, { error: "الوضع «معاينة»: لا إرسال. غيّر الوضع بعد حفظ بيانات الربط." }, 409);
    const raw = Deno.env.get(mode === "production" ? "XAPI_PRODUCTION_JSON" : "XAPI_STAGING_JSON") || "";
    const creds = readCreds(raw);
    if (!creds) return json(req, { error: `بيانات الربط لبيئة ${mode === "production" ? "الإنتاج" : "الاختبار"} غير محفوظة في أسرار الخادم أو غير مقروءة.` }, 503);
    const cfg = { futurex: { ...fx, platform: fx.platform || creds.platform }, lms_url: batch.lms_url };
    const auth = "Basic " + btoa(`${creds.key}:${creds.secret}`), url = statementsUrl(creds.endpoint);

    const rows = (batch.rows || []) as Array<Record<string, any>>;
    const keyOf = (r: Record<string, any>) => `${r.trainee?.id}|${r.ref_kind}|${r.object?.id}`;
    // التسجيلات المرسلة سابقًا لمتدربي الدفعة
    const ids = [...new Set(rows.map((r) => r.trainee?.id).filter(Boolean))];
    const registered = new Set<string>();
    if (ids.length) {
      const { data: regs } = await db.from("xapi_outbox").select("trainee_id, ref_kind, ref_id").eq("verb", "registered").eq("status", "sent").in("trainee_id", ids);
      (regs || []).forEach((g: Record<string, string>) => registered.add(`${g.trainee_id}|${g.ref_kind}|${g.ref_id}`));
    }
    let sent = 0, failed = 0, held = 0, sends = 0;
    for (const r of rows) {
      if (sends >= 50) break;
      const k = keyOf(r);
      if (r.verb !== "registered" && !registered.has(k)) { held++; continue; }
      const { statement, issues } = buildStatement(r, cfg);
      if (issues.length) { held++; continue; }   // الناقصة تبقى بانتظار الإرسال حتى تُكمل الإدارة بياناتها (تظهر نواقصها في الصفحة)
      sends++;
      let res: Response | null = null;
      try {
        res = await fetch(url, { method: "POST", headers: { Authorization: auth, "X-Experience-API-Version": "1.0.3", "Content-Type": "application/json" }, body: JSON.stringify(statement) });
      } catch { res = null; }
      if (res && (res.ok || res.status === 409)) {
        await db.rpc("xapi_mark", { p_id: r.id, p_status: "sent", p_error: null, p_statement: statement });
        if (r.verb === "registered") registered.add(k);
        sent++;
      } else {
        const txt = res ? `HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}` : "تعذّر الاتصال بنظام سجلات التعلم";
        await db.rpc("xapi_mark", { p_id: r.id, p_status: res && res.status >= 400 && res.status < 500 ? "failed" : "pending", p_error: txt });
        failed++;
      }
    }
    return json(req, { ok: true, mode, sent, failed, skipped: held });
  } catch (e) {
    return json(req, { error: (e as Error).message || "تعذّر الإرسال" }, 500);
  }
});
