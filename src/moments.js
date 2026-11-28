/* لحظات الواجهة (UI Moments، رخصة MIT، معاد بناؤها بهوية سِجِل): عدّاد دوّار، زر ضغط مطوّل، نسخ بتأكيد، جرس يتأرجح،
   إرسال بطائرة ورقية، تجهيز الطباعة بحلقة. كلها تحترم «تقليل الحركة»، ولا شيفرة تُنفَّذ عند التحميل. */
import { ic } from './views2_head.js';
import { liveSay } from './features.js';

export const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch(_) { return false; } };
const play = (el, frames, opts) => { if(!el || reduced() || !el.animate) return null; try { return el.animate(frames, opts); } catch(_) { return null; } };

/* ---------- العدّاد الدوّار: خانات تدور من الصفر إلى القيمة (CSS)، والنص المقروء للقارئ الشاشي ---------- */
const AR = '٠١٢٣٤٥٦٧٨٩';
export function odoHtml(text){
  const s = String(text), strip = AR.split('').join('<br>');
  const cells = [...s].map(ch => { const d = AR.indexOf(ch) >= 0 ? AR.indexOf(ch) : '0123456789'.indexOf(ch);
    return d < 0 ? `<span class="odo-x">${ch}</span>` : `<span class="odo-c"><span class="odo-s" style="--d:${d}">${strip}</span></span>`; }).join('');
  return `<span class="sr-only">${s}</span><span class="odo-r" dir="ltr" aria-hidden="true">${cells}</span>`;
}

/* ---------- النسخ: الزر يتحول إلى «نُسخ» بعلامة صح لحظة ثم يعود ---------- */
export async function copyFeedback(btn, text, msg = 'نُسخ'){
  try { await navigator.clipboard.writeText(text); } catch(_) { liveSay('تعذّر النسخ في هذا المتصفح؛ انسخ يدويًا'); return false; }
  liveSay(msg);
  if(btn && btn.isConnected && !btn.dataset.copied){
    const w = btn.offsetWidth, html = btn.innerHTML; btn.dataset.copied = '1'; btn.style.minWidth = w + 'px';
    btn.innerHTML = `<span class="cp-ok">${ic('check', 'cp-chk')}نُسخ</span>`;
    setTimeout(() => { if(!btn.isConnected) return; btn.innerHTML = html; delete btn.dataset.copied; btn.style.minWidth = ''; }, 1600);
  }
  return true;
}

/* ---------- الضغط المطوّل للتأكيد: يمتلئ الزر خلال ms، والإفلات قبل الاكتمال يلغي ---------- */
export function holdToConfirm(btn, onConfirm, ms = 1200){
  let t = null; const fill = btn.querySelector('.hold-fill');
  btn.style.setProperty('--hold', ms + 'ms');
  const start = () => { if(btn.disabled || t) return; btn.dataset.holding = ''; liveSay('استمر بالضغط'); t = setTimeout(() => { t = null; delete btn.dataset.holding; onConfirm(); }, ms); };
  const cancel = () => { if(!t) return; clearTimeout(t); t = null; delete btn.dataset.holding; };
  btn.addEventListener('pointerdown', e => { if(e.button > 0) return; try { btn.setPointerCapture(e.pointerId); } catch(_) {} start(); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => btn.addEventListener(ev, cancel));
  btn.addEventListener('keydown', e => { if(e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); if(!e.repeat) start(); });
  btn.addEventListener('keyup', e => { if(e.key === 'Enter' || e.key === ' ') cancel(); });
  btn.addEventListener('blur', cancel);
  btn.addEventListener('contextmenu', e => e.preventDefault());
  btn.addEventListener('click', e => { e.preventDefault(); if(!btn.disabled && !t) liveSay('اضغط مطولًا حتى يمتلئ الزر'); });
  return fill;
}

/* ---------- الجرس: يتأرجح مرة وتقفز الشارة عند وصول جديد ---------- */
export function ringBell(btn){
  if(!btn) return; const sw = [0, 16, -13, 9, -6, 3, 0].map(d => ({ transform:`rotate(${d}deg)` }));
  play(btn.querySelector('.ic'), sw, { duration:760, easing:'ease-out' });
  play(btn.querySelector('.bdg'), [{ transform:'scale(.35)' }, { transform:'scale(1.15)', offset:.6 }, { transform:'scale(1)' }], { duration:420, easing:'cubic-bezier(.3,1.45,.5,1)' });
}

/* ---------- الإرسال: الطائرة تطير عند الضغط، وبعد النجاح «أُرسلت» لحظة ثم تعود ---------- */
export function flyOut(btn){
  play(btn?.querySelector('.ic'), [{ transform:'none', opacity:1 }, { transform:'translate(-4px,3px) rotate(-8deg)', opacity:1, offset:.2 }, { transform:'translate(60px,-40px) rotate(12deg) scale(.5)', opacity:0 }],
    { duration:600, easing:'cubic-bezier(.4,0,1,1)', fill:'forwards' });
}
export function sentFlash(btn, label = 'أُرسلت'){
  if(!btn) return; const html = btn.innerHTML, w = btn.offsetWidth; btn.style.minWidth = w + 'px'; btn.dataset.sent = '';
  btn.innerHTML = `<span class="cp-ok">${ic('check', 'cp-chk')}${label}</span>`; liveSay(label);
  setTimeout(() => { if(!btn.isConnected) return; btn.innerHTML = html; delete btn.dataset.sent; btn.style.minWidth = '';
    play(btn.querySelector('.ic'), [{ transform:'translate(-40px,14px) rotate(-10deg) scale(.6)', opacity:0 }, { transform:'none', opacity:1 }], { duration:400, easing:'cubic-bezier(.3,1.45,.5,1)' }); }, 1600);
}

/* ---------- تجهيز الطباعة: حلقة تمتلئ بتحميل صور المستند وخطوطه، ثم علامة اكتمال ---------- */
const RING = '<svg class="ic dl-ring" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle class="trk" cx="12" cy="12" r="9"/><circle class="bar" cx="12" cy="12" r="9" pathLength="100"/></svg>';
export async function printReady(btn, root, idleHtml){
  if(!btn) return; btn.disabled = true; btn.dataset.state = 'busy'; btn.innerHTML = `${RING}<span>جارٍ التجهيز</span>`;
  const bar = btn.querySelector('.bar'), imgs = [...(root?.querySelectorAll('img') || [])]; let done = 0;
  const step = () => { done++; bar.style.strokeDashoffset = String(100 - 100 * done / (imgs.length + 1)); };
  const t0 = performance.now();
  await Promise.all([...imgs.map(i => (i.decode ? i.decode() : Promise.resolve()).catch(() => {}).then(step)), (document.fonts?.ready || Promise.resolve()).then(step)]);
  const wait = reduced() ? 0 : Math.max(0, 350 - (performance.now() - t0)); if(wait) await new Promise(r => setTimeout(r, wait));
  if(!btn.isConnected) return;
  btn.dataset.state = 'done'; btn.innerHTML = `${ic('check', 'cp-chk')}<span>جاهز للطباعة</span>`; btn.disabled = false; liveSay('المستند جاهز للطباعة');
  setTimeout(() => { if(!btn.isConnected) return; delete btn.dataset.state; btn.innerHTML = idleHtml; }, 1200);
}

/* ---------- اختيار الباقة: إطار بعلامة صح ينتقل إلى البطاقة المختارة ---------- */
export function placeRing(box, animate = true){
  const ring = box?.querySelector('.en-ring'), on = box?.querySelector('input:checked')?.closest('.en-plan');
  if(!ring) return; if(!on){ ring.hidden = true; return; }
  const first = ring.hidden; ring.hidden = false;
  if(first || !animate || reduced()) ring.style.transition = 'none';
  ring.style.transform = `translate(${on.offsetLeft}px,${on.offsetTop}px)`; ring.style.width = on.offsetWidth + 'px'; ring.style.height = on.offsetHeight + 'px';
  if(!first && animate) play(ring, [{ scale:'1 1' }, { scale:'1.03 .97', offset:.4 }, { scale:'1 1' }], { duration:500, easing:'ease-out' });
  requestAnimationFrame(() => { ring.style.transition = ''; });
}
