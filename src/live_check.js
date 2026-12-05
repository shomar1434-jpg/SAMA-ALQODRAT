// «البث التجريبي» (الخطوة CO، طلب المالك 5 ديسمبر): تجربة المايك والكاميرا على جهاز المدرب قبل البث الحقيقي.
// محلية بالكامل: لا تُنشئ بثًا ولا تصل لأي متدرب ولا تُحفظ في الخادم. معاينة الكاميرا، ومؤشر مستوى المايك،
// واختيار الجهاز، و«سجّل واسمع صوتك» (3 ثوانٍ)، وهل مشاركة الشاشة متاحة على هذا الجهاز.
import { $, esc } from './utils.js';
import { ic, toast } from './views2_head.js';

export const CHECK_REC_SECONDS = 3;
const canScreen = () => !!navigator.mediaDevices?.getDisplayMedia;
/* مستوى الصوت 0..100 من عينات المحلل (منطق خالص) */
export function levelOf(bytes){ let m = 0; for(const v of bytes) m = Math.max(m, Math.abs(v - 128)); return Math.min(100, Math.round(m / 128 * 140)); }

let open = null;
export async function openDeviceCheck(){
  if(open) return;
  const box = document.createElement('div');
  box.id = 'devCheck'; box.className = 'live-room dc'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'البث التجريبي');
  box.innerHTML = `<header class="lr-head"><div class="lr-title"><span class="lr-state idle">تجريبي</span><b>البث التجريبي: تجربة المايك والكاميرا</b></div>
      <div class="lr-head-acts"><button class="btn sm" id="dcClose">إغلاق</button></div></header>
    <div class="dc-body">
      <div class="dc-cam"><video id="dcVid" autoplay playsinline muted></video><div class="dc-novid" id="dcNoVid" hidden>${ic('cam')}<span>لا كاميرا</span></div></div>
      <div class="dc-side">
        <p class="hint">على جهازك فقط: لا يصل لأي متدرب ولا يُسجَّل.</p>
        <div class="field"><label for="dcCamSel">الكاميرا</label><select class="inp" id="dcCamSel"></select></div>
        <div class="field"><label for="dcMicSel">المايك</label><select class="inp" id="dcMicSel"></select></div>
        <div class="dc-meter" aria-label="مستوى صوت المايك"><span id="dcLvl"></span></div>
        <p class="hint" id="dcMicTxt">تكلّم ليتحرك المؤشر.</p>
        <button class="btn" id="dcRec">${ic('mic')} سجّل ${CHECK_REC_SECONDS} ثوانٍ واسمع صوتك</button>
        <ul class="dc-res" id="dcRes" aria-live="polite"></ul>
      </div>
    </div>`;
  document.body.appendChild(box); document.body.classList.add('lr-lock'); open = box;
  let stream = null, ctx = null, raf = 0, heard = false, alive = true;
  const res = () => { const hasV = !!stream?.getVideoTracks().length, hasA = !!stream?.getAudioTracks().length;
    $('#dcRes', box).innerHTML = [
      [hasV, hasV ? 'الكاميرا تعمل' : 'لم تُفتح الكاميرا'],
      [hasA && heard, !hasA ? 'لم يُفتح المايك' : heard ? 'المايك يلتقط صوتك' : 'المايك مفتوح، تكلّم لتجربته'],
      [canScreen(), canScreen() ? 'مشاركة الشاشة متاحة على هذا الجهاز' : 'مشاركة الشاشة غير متاحة هنا؛ استعمل «لوحة الشرح»'],
    ].map(([ok, t]) => `<li class="${ok ? 'ok' : 'warn'}" data-dc="${ok ? 1 : 0}">${ic(ok ? 'check' : 'alert')} ${esc(t)}</li>`).join(''); };
  const stop = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; cancelAnimationFrame(raf); };
  async function start(cam, mic){
    stop();
    const want = { video: cam === 'off' ? false : (cam ? { deviceId:{ exact:cam } } : true), audio: mic ? { deviceId:{ exact:mic } } : true };
    try { stream = await navigator.mediaDevices.getUserMedia(want); }
    catch(e){ try { stream = await navigator.mediaDevices.getUserMedia({ audio:true }); } catch(x){ stream = null; }
      toast(e.name === 'NotAllowedError' ? 'اسمح للمتصفح باستخدام الكاميرا والمايك ثم أعد المحاولة' : 'تعذّر فتح الكاميرا: ' + e.message); }
    if(!alive){ stop(); return; }
    $('#dcVid', box).srcObject = stream?.getVideoTracks().length ? stream : null;
    $('#dcNoVid', box).hidden = !!stream?.getVideoTracks().length;
    await fill(); meter(); res();
  }
  async function fill(){
    const list = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    const cur = k => stream?.[k === 'videoinput' ? 'getVideoTracks' : 'getAudioTracks']()[0]?.getSettings?.().deviceId;
    const opts = (k, none) => list.filter(d => d.kind === k).map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === cur(k) ? 'selected' : ''}>${esc(d.label || (k === 'videoinput' ? 'كاميرا ' : 'مايك ') + (i + 1))}</option>`).join('') + (none || '');
    $('#dcCamSel', box).innerHTML = opts('videoinput', `<option value="off" ${stream?.getVideoTracks().length ? '' : 'selected'}>بلا كاميرا</option>`);
    $('#dcMicSel', box).innerHTML = opts('audioinput');
  }
  function meter(){
    if(!stream?.getAudioTracks().length) return;
    try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); ctx.resume?.(); } catch(e){ return; }
    const an = ctx.createAnalyser(); an.fftSize = 512; ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    const tick = () => { an.getByteTimeDomainData(buf); const v = levelOf(buf); const el = $('#dcLvl', box); if(!el) return;
      el.style.width = v + '%'; if(v > 12 && !heard){ heard = true; $('#dcMicTxt', box).textContent = 'ممتاز، المايك يلتقط صوتك.'; res(); }
      raf = requestAnimationFrame(tick); };
    tick();
  }
  $('#dcCamSel', box).onchange = e => start(e.target.value, $('#dcMicSel', box).value);
  $('#dcMicSel', box).onchange = e => start($('#dcCamSel', box).value, e.target.value);
  $('#dcRec', box).onclick = async () => {
    const b = $('#dcRec', box); if(!stream?.getAudioTracks().length || !window.MediaRecorder){ toast('المايك غير متاح للتجربة'); return; }
    b.disabled = true; b.setAttribute('aria-busy', 'true'); b.textContent = 'جارٍ التسجيل… تكلّم الآن';
    const r = new MediaRecorder(new MediaStream(stream.getAudioTracks())), parts = [];
    r.ondataavailable = e => e.data.size && parts.push(e.data);
    r.onstop = () => { const a = new Audio(URL.createObjectURL(new Blob(parts, { type:r.mimeType || 'audio/webm' }))); a.play().catch(() => {});
      b.disabled = false; b.removeAttribute('aria-busy'); b.innerHTML = `${ic('mic')} سجّل ${CHECK_REC_SECONDS} ثوانٍ واسمع صوتك`; };
    r.start(); setTimeout(() => r.state !== 'inactive' && r.stop(), CHECK_REC_SECONDS * 1000);
  };
  const close = () => { alive = false; stop(); try { ctx?.close(); } catch(e){} box.remove(); document.body.classList.remove('lr-lock'); open = null; };
  $('#dcClose', box).onclick = close;
  box.addEventListener('keydown', e => { if(e.key === 'Escape') close(); });
  $('#dcClose', box).focus();
  await start();
  return { close };
}
