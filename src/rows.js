/* =====================================================================
   القوائم الطويلة في لوحة الإدارة (الخطوة DM): يُرسم أول 50 صفًا، ثم «عرض 50 أخرى» أو «عرض الكل».
   البحث والتصفية والإجماليات والتصدير والطباعة والعمليات الجماعية تبقى على القائمة كاملة؛ المختصر هو المرسوم فقط.
   العدد المعروض يبقى بعد حفظ أو تحديث حي، ويعود إلى 50 حين تتغير التصفية (sig).
   ===================================================================== */
import { $, fmtNum } from './utils.js';

export const ROWS = 50;
const seen = new Map();   // key → { sig, n, total }

export function pageOf(key, list, sig = ''){
  const s = JSON.stringify(sig), old = seen.get(key), cur = old && old.sig === s ? old : { sig:s, n:ROWS };
  cur.total = list.length; seen.set(key, cur);
  return list.slice(0, cur.n);
}
export function moreHtml(key){
  const c = seen.get(key); if(!c || c.total <= ROWS) return '';
  const left = c.total - c.n;
  return `<div class="rows-more" data-rows="${key}"><span class="hint" aria-live="polite">المعروض ${fmtNum(Math.min(c.n, c.total))} من ${fmtNum(c.total)}</span>${left > 0
    ? `<button type="button" class="btn sm" data-more="${ROWS}">عرض ${fmtNum(Math.min(ROWS, left))} أخرى</button>${left > ROWS ? '<button type="button" class="btn sm" data-more="all">عرض الكل</button>' : ''}` : ''}</div>`;
}
/* يعيد رسم القائمة بعدد أكبر، ويبقي موضع التمرير، وينقل التركيز إلى أول صف جديد */
export function bindMore(key, redraw){
  const box = $(`[data-rows="${key}"]`); if(!box) return;
  box.querySelectorAll('[data-more]').forEach(b => b.onclick = () => {
    const c = seen.get(key), from = c.n, y = window.scrollY, root = document.documentElement;
    c.n = b.dataset.more === 'all' ? Infinity : c.n + ROWS;
    root.classList.add('live-redraw'); try { redraw(); } finally { requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('live-redraw'))); }
    window.scrollTo(0, y);
    const tr = $(`[data-rows="${key}"]`)?.closest('.rows-w, .card, .tbw')?.querySelectorAll('tbody tr')[from]; if(tr){ tr.tabIndex = -1; tr.focus({ preventScroll:true }); }
  });
}
