// لوحة الشرح (الخطوة CM، طلب المالك 5 ديسمبر): بديل مشاركة الشاشة على iPad/iPhone وعلى أي جهاز.
// المدرب يفتح ملف PDF أو صورًا أو سبورة بيضاء داخل القاعة ويكتب عليها بالقلم، واللوحة نفسها تُبث للمتدربين
// (canvas.captureStream)، فيعرضها البروجكتور الموصول بالجهاز ويراها المتدربون عن بُعد في اللحظة نفسها.
// pdf.js من الموقع نفسه (public/vendor/pdfjs-*، إصدار مثبّت) ويُحمَّل عند فتح أول PDF فقط.
import { $, $$ } from './utils.js';
import { ic, toast } from './views2_head.js';
import { publicBase } from './config.js';

export const BOARD_W = 1280, BOARD_H = 720, BOARD_FPS = 15, PDF_MAX_PAGES = 150, FILE_MAX_MB = 40;
export const PEN_COLORS = [['#111827', 'أسود'], ['#dc2626', 'أحمر'], ['#2563eb', 'أزرق'], ['#16a34a', 'أخضر']];
const PDFJS = 'vendor/pdfjs-4.10.38/';

/* موضع الصفحة داخل اللوحة مع الحفاظ على النسبة (منطق خالص) */
export function fitRect(w, h, W = BOARD_W, H = BOARD_H){
  if(!w || !h) return { x:0, y:0, w:W, h:H };
  const k = Math.min(W / w, H / h), ww = Math.round(w * k), hh = Math.round(h * k);
  return { x:Math.round((W - ww) / 2), y:Math.round((H - hh) / 2), w:ww, h:hh };
}
/* هل تمر الممحاة على الخط؟ (أقرب مسافة لأي نقطة) */
export function strokeHit(stroke, x, y, r = 18){ return (stroke.pts || []).some(([a, b]) => (a - x) ** 2 + (b - y) ** 2 <= r * r); }

let pdfLib = null;
async function loadPdf(){
  if(pdfLib) return pdfLib;
  const base = new URL(PDFJS, publicBase()).href;
  pdfLib = await import(/* @vite-ignore */ base + 'pdf.min.js');
  pdfLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js';
  return pdfLib;
}

export function createBoard(host){
  const cv = document.createElement('canvas'); cv.width = BOARD_W; cv.height = BOARD_H; cv.className = 'lb-canvas';
  cv.setAttribute('aria-label', 'لوحة الشرح'); cv.setAttribute('role', 'img');
  const g = cv.getContext('2d');
  const pages = [{ bg:null, strokes:[] }];
  let cur = 0, tool = 'pen', color = PEN_COLORS[0][0], size = 4, drawing = null, laser = null, pdfDoc = null, alive = true;
  const el = document.createElement('div'); el.className = 'lb';
  el.innerHTML = `<div class="lb-stage"></div>
    <div class="lb-tools" role="toolbar" aria-label="أدوات لوحة الشرح">
      <label class="btn sm lb-open">${ic('plus')} فتح ملف<input type="file" id="lbFile" accept="application/pdf,image/*" hidden></label>
      <button class="btn sm" id="lbBlank" title="صفحة بيضاء جديدة">${ic('form')} صفحة بيضاء</button>
      <span class="lb-sep"></span>
      <button class="btn sm lb-t" data-tool="pen" aria-pressed="true">${ic('edit')} قلم</button>
      ${PEN_COLORS.map(([c, n], i) => `<button class="lb-c${i ? '' : ' on'}" data-color="${c}" style="--c:${c}" aria-label="لون ${n}" aria-pressed="${!i}"></button>`).join('')}
      <button class="btn sm lb-t" data-tool="laser" aria-pressed="false">${ic('target')} مؤشر</button>
      <button class="btn sm lb-t" data-tool="eraser" aria-pressed="false">${ic('x')} ممحاة</button>
      <button class="btn sm" id="lbUndo">تراجع</button>
      <button class="btn sm" id="lbClear">مسح الصفحة</button>
      <span class="lb-sep"></span>
      <button class="btn sm" id="lbPrev" aria-label="الصفحة السابقة">${ic('next')}</button>
      <span class="lb-pg num" id="lbPg"></span>
      <button class="btn sm" id="lbNext" aria-label="الصفحة التالية">${ic('prev')}</button>
    </div>`;
  $('.lb-stage', el).appendChild(cv); host.appendChild(el);

  async function bgOf(p){
    if(p.bg || !p.pdf) return p.bg;
    try { const pg = await pdfDoc.getPage(p.pdf), v1 = pg.getViewport({ scale:1 }), r = fitRect(v1.width, v1.height);
      const vp = pg.getViewport({ scale:r.w / v1.width }), c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      await pg.render({ canvasContext:c.getContext('2d'), viewport:vp }).promise; p.bg = c; }
    catch(e){ toast('تعذّر عرض صفحة الملف'); }
    return p.bg;
  }
  function line(s){
    if(!s.pts.length) return; g.strokeStyle = s.color; g.lineWidth = s.size; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(s.pts[0][0], s.pts[0][1]); if(s.pts.length === 1) g.lineTo(s.pts[0][0] + .1, s.pts[0][1]); else s.pts.forEach(([x, y]) => g.lineTo(x, y)); g.stroke();
  }
  function render(){
    if(!alive) return; const p = pages[cur];
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, BOARD_W, BOARD_H);
    if(p.bg){ const r = fitRect(p.bg.width, p.bg.height); g.drawImage(p.bg, r.x, r.y, r.w, r.h); }
    p.strokes.forEach(line); if(drawing) line(drawing);
    if(laser){ g.fillStyle = 'rgba(220,38,38,.85)'; g.beginPath(); g.arc(laser[0], laser[1], 11, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(220,38,38,.35)'; g.lineWidth = 8; g.beginPath(); g.arc(laser[0], laser[1], 19, 0, Math.PI * 2); g.stroke(); }
    $('#lbPg', el).textContent = `${cur + 1} / ${pages.length}`;
    $('#lbPrev', el).disabled = cur === 0; $('#lbNext', el).disabled = cur >= pages.length - 1;
  }
  async function go(i){ cur = Math.max(0, Math.min(pages.length - 1, i)); render(); if(pages[cur].pdf && !pages[cur].bg){ await bgOf(pages[cur]); render(); bgOf(pages[cur + 1] || {}); } }

  /* الرسم باللمس أو القلم أو الفأرة */
  const pos = e => { const r = cv.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * BOARD_W / r.width), Math.round((e.clientY - r.top) * BOARD_H / r.height)]; };
  cv.addEventListener('pointerdown', e => { e.preventDefault(); cv.setPointerCapture(e.pointerId); const [x, y] = pos(e);
    if(tool === 'pen') drawing = { color, size:e.pointerType === 'pen' && e.pressure ? Math.max(2, size * (0.6 + e.pressure)) : size, pts:[[x, y]] };
    else if(tool === 'laser') laser = [x, y];
    else { const p = pages[cur], n = p.strokes.length; p.strokes = p.strokes.filter(s => !strokeHit(s, x, y)); if(p.strokes.length !== n) render(); drawing = { erase:true }; }
    render(); });
  cv.addEventListener('pointermove', e => { const [x, y] = pos(e);
    if(tool === 'laser' && laser){ laser = [x, y]; render(); }
    else if(drawing?.erase){ const p = pages[cur], n = p.strokes.length; p.strokes = p.strokes.filter(s => !strokeHit(s, x, y)); if(p.strokes.length !== n) render(); }
    else if(drawing){ const last = drawing.pts[drawing.pts.length - 1]; if(Math.abs(last[0] - x) + Math.abs(last[1] - y) > 1){ drawing.pts.push([x, y]); render(); } } });
  const up = () => { if(drawing && !drawing.erase && drawing.pts.length) pages[cur].strokes.push(drawing); drawing = null; laser = null; render(); };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.style.touchAction = 'none';

  /* الأدوات */
  $$('.lb-t', el).forEach(b => b.onclick = () => { tool = b.dataset.tool; $$('.lb-t', el).forEach(x => x.setAttribute('aria-pressed', x === b)); });
  $$('.lb-c', el).forEach(b => b.onclick = () => { color = b.dataset.color; tool = 'pen'; $$('.lb-c', el).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    $$('.lb-t', el).forEach(x => x.setAttribute('aria-pressed', x.dataset.tool === 'pen')); });
  $('#lbUndo', el).onclick = () => { pages[cur].strokes.pop(); render(); };
  $('#lbClear', el).onclick = () => { pages[cur].strokes = []; render(); };
  $('#lbPrev', el).onclick = () => go(cur - 1);
  $('#lbNext', el).onclick = () => go(cur + 1);
  $('#lbBlank', el).onclick = () => { pages.splice(cur + 1, 0, { bg:null, strokes:[] }); go(cur + 1); };
  $('#lbFile', el).onchange = async e => { const f = e.target.files?.[0]; e.target.value = ''; if(!f) return;
    if(f.size > FILE_MAX_MB * 1048576){ toast(`الملف أكبر من ${FILE_MAX_MB} ميغابايت`); return; }
    try { await openFile(f); } catch(x){ toast('تعذّر فتح الملف: ' + (x.message || '')); } };
  async function openFile(f){
    if(/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)){
      toast('جارٍ فتح الملف…'); const lib = await loadPdf();
      pdfDoc = await lib.getDocument({ data:new Uint8Array(await f.arrayBuffer()), isEvalSupported:false, disableFontFace:false }).promise;
      const n = Math.min(pdfDoc.numPages, PDF_MAX_PAGES); pages.splice(0, pages.length, ...Array.from({ length:n }, (_, i) => ({ bg:null, pdf:i + 1, strokes:[] })));
      if(pdfDoc.numPages > PDF_MAX_PAGES) toast(`عُرضت أول ${PDF_MAX_PAGES} صفحة`);
      await go(0); return;
    }
    if(!/^image\//.test(f.type)) throw new Error('اختر ملف PDF أو صورة');
    const img = await createImageBitmap(f); pages.splice(cur + 1, 0, { bg:img, strokes:[] }); await go(cur + 1);
  }

  render();
  const tick = setInterval(render, 1000);   // إطار دوري يضمن وصول الصورة لمن ينضم متأخرًا
  let stream = null;
  return {
    el, canvas:cv, openFile,
    stream(){ if(!stream) stream = cv.captureStream(BOARD_FPS); return stream; },
    destroy(){ alive = false; clearInterval(tick); stream?.getTracks().forEach(t => t.stop()); pdfDoc?.destroy?.(); el.remove(); },
    get page(){ return cur; }, get pages(){ return pages.length; },
  };
}
