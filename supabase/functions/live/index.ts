// قاعة البث الداخلية (الخطوة CH، قرار المالك 3 ديسمبر): وسيط بين المتصفح وCloudflare Realtime (SFU).
// كل طلب يُتحقق منه بصلاحية المتصل (live_sfu_gate بجلسته) قبل لمس Cloudflare، ومفتاح التطبيق لا يغادر الخادم.
// - push {lecture_id, kind:"teacher"|"speaker", sdp, tracks:[{mid, trackName}]}:
//     المدرب ينشر screen/sys/cam/mic أثناء بثه، والمتدرب ينشر مايكه "speaker" فقط إن فتحه له المدرب.
// - pull {lecture_id, tracks:[{sessionId, trackName}]}: أي مشارك يستقبل المسارات المعلنة في قاعته وحدها (live_media).
// - renegotiate {lecture_id, session_id, sdp}: لجلسة استقبال يملكها المتصل (live_peers).
// - unpush {lecture_id, kind:"speaker"}: المتدرب يغلق مايكه.
// الأسرار: CF_RT_APP_ID وCF_RT_APP_TOKEN في أسرار الدوال.
import { createClient } from "jsr:@supabase/supabase-js@2";

const ORIGINS = ["https://smaalgodrat.com", "https://www.smaalgodrat.com", "https://shomar1434-jpg.github.io", ...String(Deno.env.get("ALLOWED_ORIGINS") || "").split(",").map((s) => s.trim()).filter(Boolean)];
const originOk = (o: string) => ORIGINS.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
const CORS = { "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
const URL_ = Deno.env.get("SUPABASE_URL")!, ANON = Deno.env.get("SUPABASE_ANON_KEY")!, SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP = Deno.env.get("CF_RT_APP_ID") || "", TOKEN = Deno.env.get("CF_RT_APP_TOKEN") || "";
const CF = `https://rtc.live.cloudflare.com/v1/apps/${APP}`;
const UUID = /^[0-9a-f-]{36}$/, TEACHER_TRACKS = ["screen", "sys", "cam", "mic"];

const json = (req: Request, b: unknown, status = 200) => {
  const o = req.headers.get("Origin") || "";
  return new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json", "Access-Control-Allow-Origin": originOk(o) ? o : ORIGINS[0] } });
};
const svc = () => createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
async function cf(path: string, method: string, body?: unknown) {
  const r = await fetch(`${CF}${path}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errorCode) throw new Error("تعذّر الاتصال بخادم البث، أعد المحاولة");
  return j;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { ...CORS, "Access-Control-Allow-Origin": originOk(req.headers.get("Origin") || "") ? req.headers.get("Origin")! : ORIGINS[0] } });
  if (req.method !== "POST") return json(req, { error: "طريقة غير مدعومة" }, 405);
  if (!APP || !TOKEN) return json(req, { error: "خادم البث لم يُهيّأ بعد. أبلغ إدارة المركز." }, 503);
  try {
    const b = await req.json().catch(() => ({}));
    const id = String(b.lecture_id || "");
    if (!UUID.test(id)) return json(req, { error: "طلب غير صالح" }, 400);
    const auth = req.headers.get("Authorization") || "";
    const user = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: g, error: ge } = await user.rpc("live_sfu_gate", { p_id: id });
    if (ge || !g) return json(req, { error: "غير مصرح" }, 403);
    if (!g.live) return json(req, { error: "البث غير جارٍ" }, 409);
    const db = svc();

    if (b.action === "push") {
      const kind = b.kind === "speaker" ? "speaker" : "teacher";
      const tracks = Array.isArray(b.tracks) ? b.tracks.slice(0, 4) : [];
      const names = tracks.map((t: { trackName: string }) => String(t.trackName));
      if (kind === "teacher" && (!g.push_video || !names.length || names.some((n: string) => !TEACHER_TRACKS.includes(n)) || new Set(names).size !== names.length)) return json(req, { error: "غير مصرح" }, 403);
      if (kind === "speaker" && (g.role !== "student" || !g.push_audio || names.length !== 1 || names[0] !== "speaker")) return json(req, { error: "المايك مغلق من المدرب" }, 403);
      if (typeof b.sdp !== "string" || b.sdp.length > 20000) return json(req, { error: "طلب غير صالح" }, 400);
      const s = await cf("/sessions/new", "POST");
      const r = await cf(`/sessions/${s.sessionId}/tracks/new`, "POST", {
        sessionDescription: { type: "offer", sdp: b.sdp },
        tracks: tracks.map((t: { mid: string; trackName: string }) => ({ location: "local", mid: String(t.mid), trackName: String(t.trackName) })),
      });
      await db.rpc("live_media_save", { p_id: id, p_uid: g.uid, p_kind: kind, p_trainee: kind === "speaker" ? g.trainee_id : null, p_session: s.sessionId, p_tracks: names });
      return json(req, { ok: true, session_id: s.sessionId, sdp: r.sessionDescription?.sdp });
    }

    if (b.action === "pull") {
      const media = (g.media || []) as { session_id: string; tracks: string[] }[];
      const want = (Array.isArray(b.tracks) ? b.tracks.slice(0, 40) : []).map((t: { sessionId: string; trackName: string }) => ({ sessionId: String(t.sessionId), trackName: String(t.trackName) }));
      if (!want.length || want.some((w: { sessionId: string; trackName: string }) => !media.some((m) => m.session_id === w.sessionId && (m.tracks || []).includes(w.trackName)))) return json(req, { error: "مسار غير متاح" }, 403);
      const s = await cf("/sessions/new", "POST");
      await db.from("live_peers").insert({ session_id: s.sessionId, lecture_id: id, uid: g.uid });
      const r = await cf(`/sessions/${s.sessionId}/tracks/new`, "POST", { tracks: want.map((w: { sessionId: string; trackName: string }) => ({ location: "remote", sessionId: w.sessionId, trackName: w.trackName })) });
      return json(req, { ok: true, session_id: s.sessionId, sdp: r.sessionDescription?.sdp, tracks: (r.tracks || []).map((t: { mid: string; sessionId: string; trackName: string }) => ({ mid: t.mid, sessionId: t.sessionId, trackName: t.trackName })) });
    }

    if (b.action === "renegotiate") {
      const sid = String(b.session_id || "");
      const { data: p } = await db.from("live_peers").select("uid, lecture_id").eq("session_id", sid).maybeSingle();
      if (!p || p.uid !== g.uid || p.lecture_id !== id || typeof b.sdp !== "string") return json(req, { error: "غير مصرح" }, 403);
      await cf(`/sessions/${sid}/renegotiate`, "PUT", { sessionDescription: { type: "answer", sdp: b.sdp } });
      return json(req, { ok: true });
    }

    if (b.action === "unpush" && g.role === "student") {
      await db.rpc("live_media_save", { p_id: id, p_uid: g.uid, p_kind: "speaker", p_trainee: g.trainee_id, p_session: null, p_tracks: [] });
      return json(req, { ok: true });
    }
    return json(req, { error: "إجراء غير معروف" }, 400);
  } catch (e) {
    return json(req, { error: (e as Error).message || "تعذّر الاتصال بخادم البث" }, 502);
  }
});
