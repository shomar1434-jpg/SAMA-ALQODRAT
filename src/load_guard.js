/* تخفيف الضغط وقت الاختبار الجماعي (الخطوة CR، حادثة 7 ديسمبر 18:45–18:58 الرياض)
   1) صندوق الوارد لا يُستطلع والتبويب مخفي أو والمتدرب داخل اختبار مفتوح (`[data-live-busy]`)؛ يُستأنف بعده فورًا.
   2) روابط صور البنك الموقّعة: طلب واحد لكل مسار (لا تكرار أثناء طلب جارٍ)، وتُحفظ في الجلسة فلا يُعاد توقيعها بعد إعادة فتح الصفحة.
   وحدة بلا اعتماد على DOM مباشرة لتُختبر في Node. */

export const inboxPaused = doc => !!doc && (!!doc.hidden || !!doc.querySelector?.('[data-live-busy]'));

/* فاصل استطلاع موزَّع: 10ث ± حتى 3ث، كي لا تتزامن أجهزة القاعة كلها */
export const pollDelay = (base = 10000, spread = 3000, rnd = Math.random) => Math.round(base + (rnd() * 2 - 1) * spread);

const SS_KEY = 'sama_bank_signed';
export function signCache({ sign, storage = null, ttl = 5 * 3600e3, now = () => Date.now(), batch = 100 } = {}){
  const map = new Map();       // المسار ← { url, until }
  const flying = new Map();    // المسار ← وعد التوقيع الجاري
  try { Object.entries(JSON.parse(storage?.getItem(SS_KEY) || '{}')).forEach(([p, v]) => { if(v && v.until > now()) map.set(p, v); }); } catch(_){}
  const persist = () => { if(!storage) return; try { const o = {}; map.forEach((v, p) => { if(v.until > now()) o[p] = v; }); storage.setItem(SS_KEY, JSON.stringify(o)); } catch(_){} };
  const get = p => { const c = map.get(p); return c && c.until > now() ? c.url : ''; };
  async function ensure(paths){
    const want = [...new Set((paths || []).filter(Boolean))];
    const need = want.filter(p => !get(p) && !flying.has(p));
    for(let i = 0; i < need.length; i += batch){
      const part = need.slice(i, i + batch);
      const pr = (async () => { try { const m = await sign(part); Object.entries(m || {}).forEach(([p, url]) => url && map.set(p, { url, until: now() + ttl })); persist(); } catch(_){} })();
      part.forEach(p => flying.set(p, pr));
      pr.finally(() => part.forEach(p => flying.get(p) === pr && flying.delete(p)));
    }
    await Promise.all(want.map(p => flying.get(p)).filter(Boolean));
    return Object.fromEntries(want.map(p => [p, get(p)]));
  }
  return { get, ensure, size: () => map.size };
}
