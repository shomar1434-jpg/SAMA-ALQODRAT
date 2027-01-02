/* كلمات المرور المسرّبة (الخطوة DS): تُرفض أي كلمة ظهرت في تسريب معروف.
   لا تخرج الكلمة ولا بصمتها الكاملة من الجهاز: يُرسل أول 5 أحرف من بصمة SHA-1 فقط إلى Pwned Passwords، والمطابقة هنا.
   تعذّر الخدمة أو بطؤها لا يمنع الحفظ (بقية الشروط والحدود على الخادم). */
export const LEAK_MSG = 'هذه الكلمة ظهرت في تسريبات معروفة ويسهل تخمينها. اختر كلمة مرور أخرى.';
const API = 'https://api.pwnedpasswords.com/range/';
export async function leaked(p, get = globalThis.fetch){
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
  try {
    const b = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(String(p))));
    const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
    const r = await get(API + h.slice(0, 5), { signal:ctl.signal, credentials:'omit', referrerPolicy:'no-referrer' });
    if(!r.ok) return false;
    return (await r.text()).split('\n').some(l => { const [s, n] = l.trim().split(':'); return s === h.slice(5) && +n > 0; });
  } catch(_){ return false; } finally { clearTimeout(t); }
}
export async function rejectLeaked(p){ if(await leaked(p)) throw new Error(LEAK_MSG); }
