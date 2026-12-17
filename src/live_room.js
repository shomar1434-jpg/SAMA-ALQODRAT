/* =====================================================================
   واجهة قاعة البث الداخلية (الخطوة CH): نافذة ملء الشاشة للمدرب والمتدرب، والإشارة الخضراء ونغمة بدء البث في بوابة المتدرب.
   المدرب: «مشاركة الشاشة وبدء البث» (هي نفسها لحظة التنبيه)، الكاميرا في زاوية قابلة للسحب، المايك، فتح المايكات وإغلاقها،
   الحاضرون والأيدي والمحادثة والتفاعلات، والتسجيل أجزاءً. المتدرب: المشاهدة، اليد، التفاعلات، المحادثة، ومايكه إن فتحه المدرب.
   ===================================================================== */
import { $, $$, esc, fmtNum } from './utils.js';
import { ic, toast } from './views2_head.js';
import { createMedia, createRecorder } from './live_media.js';
import { createBoard } from './live_board.js';
import { openDeviceCheck } from './live_check.js';
import { liveState, clampPip, PIP_DEFAULT, REACTIONS, raisedHands, PART_SECONDS, untilTxt } from './live_logic.js';

/* ======================= نغمة بدء البث ======================= */
let chimeCtx = null;
export function liveChime(){
  try { if(localStorage.getItem('sama_sound') === 'off') return; } catch(e){}
  try {
    chimeCtx = chimeCtx || new (window.AudioContext || window.webkitAudioContext)();
    const c = chimeCtx, t0 = c.currentTime + 0.02;
    if(c.state === 'suspended') c.resume();
    // ثلاث نغمات صاعدة واضحة (مختلفة عن صوت الإشعار العادي) ثم رنين أطول
    [[523.25, 0], [659.25, 0.16], [783.99, 0.32], [1046.5, 0.5]].forEach(([f, d], i) => {
      const o = c.createOscillator(), g = c.createGain(); o.type = i === 3 ? 'sine' : 'triangle'; o.frequency.value = f;
      const len = i === 3 ? 0.9 : 0.22; g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.28, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + len);
      o.connect(g).connect(c.destination); o.start(t0 + d); o.stop(t0 + d + len + 0.05); });
  } catch(e){}
}

/* محاضرات القاعة الداخلية الجارية الآن للمتدرب (لا يوتيوب) */
export const liveNow = D => (D.lectures || []).filter(l => !l.youtube_id && liveState(l) === 'on');

/* الإشارة الخضراء أعلى بوابة المتدرب في كل التبويبات، والنغمة مرة واحدة لكل بث في الجلسة */
export function liveBannerHtml(D){
  const on = liveNow(D); if(!on.length) return '';
  const l = on[0];
  return `<div class="live-banner" role="status" data-livebanner="${l.id}"><span class="live-dot" aria-hidden="true"></span>
    <div class="lb-txt"><b>البث المباشر بدأ الآن</b><span>${esc(l.title)}</span></div>
    <button class="btn lb-go" type="button" data-livejoin="${l.id}">${ic('tv')} انضم الآن</button></div>`;
}
export function liveBannerChime(D){
  for(const l of liveNow(D)){
    const k = 'sama_live_chimed_' + l.id;
    try { if(sessionStorage.getItem(k)) continue; sessionStorage.setItem(k, '1'); } catch(e){}
    liveChime(); if(navigator.vibrate) try { navigator.vibrate([120, 60, 120]); } catch(e){}
    break;
  }
}

/* ======================= النافذة ======================= */
let current = null;
export const roomOpen = () => !!current;

export async function openRoom(store, lecture, role, { onClose } = {}){
  if(current) return;
  let J;
  try { J = await store.liveJoin(lecture.id); } catch(e){ toast(e.message); return; }
  const L = { ...J.lecture }, me = J.me, events = [], seen = new Set();
  let lastId = 0, mics = !!L.mics_open, micAllowed = !!J.mic_allowed, myMic = null, people = J.people || [], expected = J.expected || 0;
  let screen = null, cam = null, mic = null, camOn = true, micOn = true, rec = null, audioCtx = null, startedAt = L.live_started_at ? Date.parse(L.live_started_at) : 0, handUp = false, camMode = false, board = null;
  const box = document.createElement('div');
  box.id = 'liveRoom'; box.className = 'live-room'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'قاعة البث: ' + L.title);
  box.dataset.liveBusy = '1'; box.dataset.role = role;
  box.innerHTML = `
    <header class="lr-head"><div class="lr-title"><span class="lr-state" id="lrState"></span><b>${esc(L.title)}</b><span class="lr-timer num" id="lrTimer"></span></div>
      <div class="lr-head-acts">${role === 'teacher' ? `<span class="lr-count" id="lrCount" title="الحاضرون"></span><button class="btn sm danger" id="lrEnd" hidden>${ic('x')} إنهاء البث</button>` : ''}
        <button class="btn sm" id="lrFs" title="ملء الشاشة">${ic('expand')}</button><button class="btn sm" id="lrClose">${role === 'teacher' ? 'إغلاق النافذة' : 'مغادرة'}</button></div></header>
    <div class="lr-body">
      <section class="lr-stage" id="lrStage" aria-label="البث">
        <video id="lrScreen" class="lr-screen" autoplay playsinline muted></video>
        <div class="lr-pip" id="lrPip" hidden><video id="lrCam" autoplay playsinline muted></video>${role === 'teacher' ? '<span class="lr-pip-grip" aria-hidden="true">⋮⋮</span>' : ''}</div>
        <div class="lr-wait" id="lrWait"></div>
        <div class="lr-react" id="lrReact" aria-hidden="true"></div>
        <button class="btn sm lr-present-x" id="lrPresentX">${ic('x')} الخروج من وضع العرض</button>
        <div class="lr-audio" id="lrAudio" hidden></div>
      </section>
      <aside class="lr-side">
        <div class="tabs lr-tabs" role="tablist">${[['chat', 'المحادثة'], ['hands', 'الأيدي'], ...(role === 'teacher' ? [['people', 'الحاضرون']] : [])].map(([k, t], i) =>
          `<button class="tab ${i ? '' : 'on'}" role="tab" data-lrt="${k}" aria-selected="${!i}">${t} <span class="lr-badge" id="lrB-${k}"></span></button>`).join('')}</div>
        <div class="lr-pane" id="lrP-chat"><ul class="lr-chat" id="lrChat" aria-live="polite"></ul>
          <form id="lrChatF" class="lr-chatf"><input class="inp" id="lrMsg" maxlength="300" placeholder="اكتب رسالة…" aria-label="رسالة" autocomplete="off"><button class="btn pri" id="lrSend">${ic('send')}</button></form></div>
        <div class="lr-pane" id="lrP-hands" hidden><ul class="lr-list" id="lrHands"></ul></div>
        ${role === 'teacher' ? `<div class="lr-pane" id="lrP-people" hidden><div class="lr-mics"><button class="btn sm" id="lrMics"></button></div><ul class="lr-list" id="lrPeople"></ul></div>` : ''}
      </aside>
    </div>
    <footer class="lr-bar" id="lrBar"></footer>`;
  document.body.appendChild(box); document.body.classList.add('lr-lock');
  current = box;
  /* إغلاق احتياطي يعمل حتى لو تعذّر تجهيز القاعة (يُستبدل بالإغلاق الكامل في آخر التجهيز) */
  const bail = () => { box.remove(); document.body.classList.remove('lr-lock'); current = null; onClose?.(); };
  $('#lrClose', box).onclick = bail;
  const media = createMedia(store, L.id, role, { selfTrainee: me.trainee_id || null,
    onRemote: ({ kind, stream, trainee_id }) => {
      if(kind === 'screen'){ $('#lrScreen', box).srcObject = stream; showWait(); }
      else if(kind === 'cam'){ $('#lrCam', box).srcObject = stream; $('#lrPip', box).hidden = false; }
      else { const a = document.createElement('audio'); a.autoplay = true; a.dataset.k = kind + (trainee_id ? ':' + trainee_id : ''); a.srcObject = stream;
        $$(`#lrAudio audio[data-k="${a.dataset.k}"]`, box).forEach(x => x.remove()); $('#lrAudio', box).appendChild(a); a.play?.().catch(() => {});
        if(role === 'teacher' && rec) rec.addAudio(stream); } },
    onClear: () => { if(role !== 'teacher'){ $('#lrScreen', box).srcObject = null; $('#lrPip', box).hidden = true; } showWait(); },
    onSpeakerOff: tid => $$(`#lrAudio audio[data-k="speaker:${tid}"]`, box).forEach(x => x.remove()),
    onError: e => console.warn('live media', e) });

  /* ---------- الحالة والعداد ---------- */
  const st = () => L.live_ended_at ? 'done' : L.live_started_at ? 'on' : 'idle';
  function showWait(){
    const w = $('#lrWait', box), s = st(), hasScreen = !!$('#lrScreen', box).srcObject;
    $('#lrState', box).className = 'lr-state ' + s; $('#lrState', box).textContent = s === 'on' ? 'مباشر' : s === 'done' ? 'انتهى' : 'لم يبدأ';
    box.dataset.state = s;
    if(role === 'teacher'){ w.hidden = !!screen || !!board; w.innerHTML = s === 'done' ? '<p>انتهى البث.</p>' : canScreen() ? `<div><p class="lr-big">${ic('monitor')}</p><p>اضغط «مشاركة الشاشة وبدء البث»، أو افتح «لوحة الشرح» لتعرض ملفك وتكتب عليه. لحظة البدء يصل التنبيه لمتدربيك وتضيء الإشارة الخضراء عندهم.</p></div>`
        : `<div data-noscreen><p class="lr-big">${ic('monitor')}</p><p>هذا الجهاز لا يدعم مشاركة الشاشة (iPad وiPhone لا يسمحان بها في المتصفح).</p><p>افتح <b>«لوحة الشرح»</b>: تعرض ملف الشرح (PDF أو صور) وتكتب عليه بالقلم، فيراه البروجكتور ومتدربوك معًا. أو ابدأ البث بكاميرا هذا الجهاز، أو افتح البوابة من حاسب لمشاركة الشاشة.</p></div>`; }
    else { w.hidden = hasScreen && s === 'on'; w.innerHTML = s === 'done' ? '<p>انتهى البث. شكرًا لحضورك.</p>' : s === 'on' ? '<p>جارٍ الاتصال بالبث…</p>' : `<div><p class="lr-big">${ic('clock')}</p><p>بانتظار المدرب لبدء البث${Date.parse(L.starts_at) > Date.now() ? ' (' + untilTxt(L) + ')' : ''}.</p><p class="hint">ستسمع نغمة وتضيء الإشارة الخضراء عند البدء.</p></div>`; }
    if($('#lrEnd', box)) $('#lrEnd', box).hidden = s !== 'on';
    drawBar();
  }
  const timer = setInterval(() => { const el = $('#lrTimer', box); if(!el) return; if(!startedAt || L.live_ended_at){ el.textContent = ''; return; }
    const s = Math.floor((Date.now() - startedAt) / 1000); el.textContent = `${Math.floor(s / 3600) ? Math.floor(s / 3600) + ':' : ''}${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }, 1000);

  /* ---------- الشريط السفلي ---------- */
  let barHtml = null;
  function drawBar(){
    const s = st(), bar = $('#lrBar', box);
    if(role === 'teacher'){
      bar.innerHTML = s === 'done' ? `<span class="hint">انتهى البث${L.recording ? ' · يُرفع التسجيل إلى مكتبة متدربيك' : ''}.</span><button class="btn sm danger soft" id="lrDel">${ic('trash')} حذف البث</button>`
        : !screen && board ? `<button class="btn pri lr-go" id="lrBoardStart">${ic('tv')} بدء البث الآن</button><button class="btn" id="lrPresent">${ic('expand')} وضع العرض</button><button class="btn" id="lrBoardX">إغلاق اللوحة</button>`
        : !screen ? `<button class="btn" id="lrCheck" title="تجربة المايك والكاميرا على جهازك؛ لا يصل لأي متدرب">${ic('mic')} البث التجريبي</button>` + (canScreen() ? `<button class="btn pri lr-go" id="lrShare">${ic('monitor')} مشاركة الشاشة وبدء البث</button><button class="btn lr-go" id="lrBoardGo">${ic('edit')} لوحة الشرح</button>`
          : `<button class="btn pri lr-go" id="lrBoardGo">${ic('edit')} لوحة الشرح</button><button class="btn lr-go" id="lrCamGo">${ic('cam')} بدء البث بالكاميرا</button><span class="hint">مشاركة الشاشة تحتاج حاسبًا بمتصفح Chrome أو Edge</span>`)
        : `<button class="btn ${micOn ? '' : 'danger soft'}" id="lrMic" aria-pressed="${micOn}">${ic(micOn ? 'mic' : 'micoff')} ${micOn ? 'المايك يعمل' : 'المايك مغلق'}</button>
           <button class="btn ${camOn && camVid() ? '' : 'soft'}" id="lrCamB" aria-pressed="${camOn && !!camVid()}" ${camVid() ? '' : 'disabled'}>${ic('cam')} ${camVid() ? (camOn ? 'الكاميرا تعمل' : 'الكاميرا مغلقة') : 'لا كاميرا'}</button>
           ${board ? `<button class="btn" id="lrPresent">${ic('expand')} وضع العرض</button>` : camMode ? `<span class="hint" data-cammode>البث بكاميرا هذا الجهاز؛ مشاركة الشاشة تحتاج حاسبًا بمتصفح Chrome أو Edge</span>` : `<button class="btn" id="lrReshare">${ic('refresh')} تغيير الشاشة</button>`}
           <span class="lr-rec" id="lrRec">${L.recording ? '● يُسجَّل' : 'بلا تسجيل'}</span>`;
    } else {
      const html = s !== 'on' ? '' : `<button class="btn ${handUp ? 'pri' : ''}" id="lrHand" aria-pressed="${handUp}">${ic('hand')} ${handUp ? 'أنزل يدك' : 'ارفع يدك'}</button>
        <div class="lr-reacts" role="group" aria-label="تفاعلات">${REACTIONS.map(e => `<button class="btn sm lr-e" data-e="${e}" aria-label="تفاعل ${e}">${e}</button>`).join('')}</div>
        <button class="btn ${myMic ? 'pri' : ''}" id="lrMyMic" ${micAllowed ? '' : 'disabled'} title="${micAllowed ? '' : 'المايك مغلق من المدرب'}">${ic(myMic ? 'mic' : 'micoff')} ${myMic ? 'مايكي يعمل' : micAllowed ? 'تشغيل مايكي' : 'المايك مغلق'}</button>`;
      if(html === barHtml) return;   // التحديث الدوري لا يستبدل الأزرار أثناء الضغط فتضيع ضغطة المتدرب
      bar.innerHTML = barHtml = html;
    }
    bindBar();
  }
  function bindBar(){
    const b = id => $('#' + id, box);
    if(b('lrShare')) b('lrShare').onclick = () => startShare();
    if(b('lrReshare')) b('lrReshare').onclick = () => startShare(true);
    if(b('lrCamGo')) b('lrCamGo').onclick = () => startShare(false, true);
    if(b('lrBoardGo')) b('lrBoardGo').onclick = openBoard;
    if(b('lrCheck')) b('lrCheck').onclick = () => openDeviceCheck();
    if(b('lrBoardStart')) b('lrBoardStart').onclick = () => startShare(false, false, true);
    if(b('lrBoardX')) b('lrBoardX').onclick = () => { board?.destroy(); board = null; $('#lrStage', box).classList.remove('has-board'); showWait(); };
    if(b('lrPresent')) b('lrPresent').onclick = () => present(true);
    if(b('lrDel')) b('lrDel').onclick = delLive;
    if(b('lrMic')) b('lrMic').onclick = () => { micOn = !micOn; mic?.getAudioTracks().forEach(t => t.enabled = micOn); drawBar(); };
    if(b('lrCamB')) b('lrCamB').onclick = () => { camOn = !camOn; camVid()?.getVideoTracks().forEach(t => t.enabled = camOn); if(!camMode) $('#lrPip', box).classList.toggle('off', !camOn); drawBar(); };
    if(b('lrHand')) b('lrHand').onclick = async () => { try { await store.liveSend(L.id, handUp ? 'unhand' : 'hand'); handUp = !handUp; drawBar(); } catch(e){ toast(e.message); } };
    $$('.lr-e', box).forEach(x => x.onclick = async () => { x.disabled = true; setTimeout(() => x.disabled = false, 1500); try { await store.liveSend(L.id, 'react', { e: x.dataset.e }); } catch(e){ toast(e.message); } });
    if(b('lrMyMic')) b('lrMyMic').onclick = async () => {
      if(myMic){ myMic.getTracks().forEach(t => t.stop()); myMic = null; await media.unpublishMic(); drawBar(); return; }
      try { myMic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); await media.publishMic(myMic); drawBar(); }
      catch(e){ myMic?.getTracks().forEach(t => t.stop()); myMic = null; toast(e.name === 'NotAllowedError' ? 'اسمح للمتصفح باستخدام المايك' : e.message); drawBar(); } };
  }

  /* ---------- المدرب: مشاركة الشاشة = بدء البث ---------- */
  /* في البث بالكاميرا (iPad/iPhone) الكاميرا هي الصورة الرئيسية، فزر الكاميرا يتحكم بها */
  function camVid(){ return camMode ? screen : cam; }
  function fakeScreen(){ try { return store.liveMode() === 'local' && localStorage.getItem('sama_fake_screen') === '1'; } catch(e){ return false; } }
  function canScreen(){ return fakeScreen() || !!navigator.mediaDevices?.getDisplayMedia; }
  async function getScreen(){
    const fake = fakeScreen();
    if(fake){ const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); let n = 0;
      const draw = () => { g.fillStyle = '#0f766e'; g.fillRect(0, 0, 640, 360); g.fillStyle = '#fff'; g.font = '32px sans-serif'; g.fillText('شاشة تجريبية ' + (n++), 180, 190); };
      draw(); setInterval(draw, 500); return c.captureStream(5); }
    if(!navigator.mediaDevices?.getDisplayMedia){ const e = new Error('هذا الجهاز لا يدعم مشاركة الشاشة؛ استخدم حاسبًا بمتصفح Chrome أو Edge'); e.name = 'NoScreen'; throw e; }
    return navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15, width: { ideal: 1920 } }, audio: true });
  }
  /* لوحة الشرح: تُفتح للتحضير، ثم «بدء البث الآن» يبثها */
  function openBoard(){
    if(board) return; board = createBoard($('#lrStage', box)); $('#lrStage', box).classList.add('has-board'); showWait();
  }
  function present(on){
    box.classList.toggle('present', on);
    if(on){ try { (box.requestFullscreen || box.webkitRequestFullscreen)?.call(box)?.catch?.(() => {}); } catch(e){} }
    else if(document.fullscreenElement || document.webkitFullscreenElement){ try { (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {}); } catch(e){} }
  }
  async function delLive(){
    if(!confirm('حذف هذا البث نهائيًا؟ يُحذف التسجيل والمحادثة وإشعار بدء البث عند المتدربين، ولا يمكن التراجع.')) return;
    const b = $('#lrDel', box); if(b){ b.disabled = true; b.setAttribute('aria-busy', 'true'); }
    try { await store.deleteLecture(L.id); toast('حُذف البث'); await close(true); }
    catch(e){ if(b){ b.disabled = false; b.removeAttribute('aria-busy'); } toast(e.message); }
  }
  async function startShare(again, camOnly, useBoard){
    const b = $('#lrShare', box) || $('#lrCamGo', box) || $('#lrBoardStart', box) || $('#lrReshare', box); if(b){ b.disabled = true; b.setAttribute('aria-busy', 'true'); }
    let s;
    if(camOnly){
      /* جهاز بلا مشاركة شاشة (iPad/iPhone): الكاميرا هي الصورة الرئيسية والمايك صوتها */
      try { const u = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: 15 } });
        s = new MediaStream(u.getVideoTracks()); mic = new MediaStream(u.getAudioTracks()); cam = null; }
      catch(e){ if(b){ b.disabled = false; b.removeAttribute('aria-busy'); } toast(e.name === 'NotAllowedError' ? 'اسمح للمتصفح باستخدام الكاميرا والمايك ثم أعد المحاولة' : 'تعذّر تشغيل الكاميرا: ' + e.message); return; }
      camMode = true;
    } else if(useBoard){
      if(!board) openBoard(); s = board.stream();
    } else {
      try { s = await getScreen(); }
      catch(e){ if(b){ b.disabled = false; b.removeAttribute('aria-busy'); } toast(e.name === 'NotAllowedError' ? 'لم تُشارَك الشاشة، فلم يبدأ البث' : e.name === 'NoScreen' ? e.message : 'تعذّرت مشاركة الشاشة: ' + e.message); showWait(); return; }
    }
    if(!again && !camOnly){
      try { const u = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: 15 } });
        mic = new MediaStream(u.getAudioTracks()); cam = u.getVideoTracks().length ? new MediaStream(u.getVideoTracks()) : null; }
      catch(e){ try { mic = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch(x){ mic = null; } cam = null; }
    }
    if(!again){
      try { await store.teacherLive(L.id, 'start'); }
      catch(e){ if(!useBoard) s.getTracks().forEach(t => t.stop()); [mic, cam].forEach(x => x?.getTracks().forEach(t => t.stop())); mic = cam = null; camMode = false; if(b){ b.disabled = false; b.removeAttribute('aria-busy'); } toast(e.message); return; }
      L.live_started_at = L.live_started_at || new Date().toISOString(); startedAt = Date.parse(L.live_started_at);
    } else screen?.getTracks().forEach(t => t.stop());
    screen = s;
    if(!useBoard) $('#lrScreen', box).srcObject = s;
    if(cam){ $('#lrCam', box).srcObject = cam; $('#lrPip', box).hidden = false; }
    s.getVideoTracks()[0]?.addEventListener('ended', () => { if(st() === 'on') toast('توقفت مشاركة الشاشة. اضغط «تغيير الشاشة» لاستئنافها، أو «إنهاء البث».'); });
    try { await media.publish({ screen: s, cam, mic }); } catch(e){ toast('تعذّر إرسال البث: ' + e.message); }
    if(!again && L.recording && window.MediaRecorder){
      if(!MediaRecorder.isTypeSupported?.('video/webm')) toast('هذا المتصفح لا يدعم تسجيل البث؛ البث يعمل دون تسجيل. للتسجيل استخدم Chrome أو Edge على حاسب.');
      else try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
        rec = createRecorder({ video: s, audioCtx, partSec: PART_SECONDS, upload: (i, blob, sec) => store.liveUploadPart(L.id, i, blob, sec),
          onState: x => { const r = $('#lrRec', box); if(r && x.failed) r.textContent = `● يُسجَّل · تعذّر رفع ${fmtNum(x.failed)}`; } });
        rec.addAudio(mic); rec.addAudio(s); rec.start(); } catch(e){ rec = null; toast('تعذّر بدء التسجيل؛ البث مستمر دون تسجيل.'); }
    } else if(again && rec){ toast('ملاحظة: التسجيل يكمل بالشاشة الأولى حتى نهاية الجزء الحالي.'); }
    showWait(); refresh();
  }
  async function endLive(){
    const b = $('#lrEnd', box); if(b){ b.disabled = true; b.setAttribute('aria-busy', 'true'); }
    try { await store.teacherLive(L.id, 'end'); } catch(e){ toast(e.message); if(b){ b.disabled = false; b.removeAttribute('aria-busy'); } return; }
    L.live_ended_at = new Date().toISOString();
    [screen, cam, mic].forEach(x => x?.getTracks().forEach(t => t.stop()));
    present(false); board?.destroy(); board = null; $('#lrStage', box).classList.remove('has-board');
    showWait();
    if(rec){ toast('جارٍ رفع التسجيل…'); const left = await rec.stop(); rec = null;
      if(left.length){ const r = $('#lrRec', box) || $('#lrBar', box); r.insertAdjacentHTML('beforeend', ` <button class="btn sm" id="lrRetry">إعادة رفع التسجيل (${fmtNum(left.length)})</button>`);
        $('#lrRetry', box).onclick = async () => { const f = await rec?.retry?.() || left; toast(f.length ? 'ما زال الرفع متعذرًا' : 'رُفع التسجيل'); }; }
      else toast('انتهى البث ورُفع التسجيل'); }
    else toast('انتهى البث');
  }

  /* ---------- الكاميرا القابلة للسحب ---------- */
  function placePip(p){ const q = clampPip(p || L.pip || PIP_DEFAULT), el = $('#lrPip', box);
    el.style.width = (q.w * 100) + '%'; el.style.right = (q.x * 100) + '%'; el.style.top = (q.y * 100) + '%'; }
  placePip();
  if(role === 'teacher'){
    const el = $('#lrPip', box), stage = $('#lrStage', box);
    let drag = null;
    el.addEventListener('pointerdown', e => { const r = stage.getBoundingClientRect(), pr = el.getBoundingClientRect();
      drag = { dx: e.clientX - pr.left, dy: e.clientY - pr.top, r }; el.setPointerCapture(e.pointerId); el.classList.add('drag'); });
    el.addEventListener('pointermove', e => { if(!drag) return; const { r } = drag, w = el.offsetWidth / r.width;
      const left = (e.clientX - drag.dx - r.left) / r.width, top = (e.clientY - drag.dy - r.top) / r.height;
      L.pip = clampPip({ x: 1 - left - w, y: top, w }); placePip(L.pip); });
    el.addEventListener('pointerup', () => { if(!drag) return; drag = null; el.classList.remove('drag'); if(st() === 'on') store.teacherLive(L.id, 'pip', L.pip).catch(() => {}); });
  }

  /* ---------- الأحداث ---------- */
  function addEvent(e, live){
    if(!e || seen.has(e.id)) return; seen.add(e.id); events.push(e); lastId = Math.max(lastId, e.id);
    if(e.kind === 'chat') drawChat(e);
    else if(['hand', 'unhand', 'lower'].includes(e.kind)){ if(e.kind === 'lower' && (!e.data?.trainee_id || e.data.trainee_id === me.trainee_id) && role === 'student'){ if(handUp && live) toast('أنزل المدرب يدك'); handUp = false; drawBar(); }
      if(e.kind === 'hand' && role === 'teacher' && live) toast(`رفع ${e.name} يده`); drawHands(); }
    else if(e.kind === 'react' && live) floatReact(e.data?.e, e.name);
    else if(e.kind === 'state' && live){ if(e.data?.state === 'on'){ L.live_started_at = L.live_started_at || e.at; startedAt = Date.parse(L.live_started_at); if(role === 'student'){ liveChime(); media.hello(); refresh(); } }
      if(e.data?.state === 'done'){ L.live_ended_at = e.at; if(role === 'student'){ media.close(); $('#lrScreen', box).srcObject = null; $('#lrPip', box).hidden = true; } }
      showWait(); }
    else if(e.kind === 'mic' && live){ if(e.data?.all !== undefined) mics = !!e.data.all; refresh(); }
    else if(e.kind === 'pip'){ L.pip = e.data; placePip(L.pip); }
    else if(e.kind === 'media' && live) refresh();
  }
  function drawChat(e){
    const ul = $('#lrChat', box), mine = e.sender === role && (role === 'teacher' || e.trainee_id === me.trainee_id);
    ul.insertAdjacentHTML('beforeend', `<li class="${e.sender === 'teacher' ? 'tch' : ''} ${mine ? 'mine' : ''}"><b>${esc(e.name)}</b><span>${esc(e.data?.body || '')}</span></li>`);
    while(ul.children.length > 150) ul.firstElementChild.remove();
    ul.scrollTop = ul.scrollHeight;
    if($('#lrP-chat', box).hidden){ const bdg = $('#lrB-chat', box); bdg.textContent = String((+bdg.textContent || 0) + 1); }
  }
  function drawHands(){
    const H = raisedHands(events);
    $('#lrB-hands', box).textContent = H.length ? fmtNum(H.length) : '';
    $('#lrHands', box).innerHTML = H.length ? H.map(h => `<li>${ic('hand')} <b>${esc(h.name)}</b>${role === 'teacher' ? ` <span class="lr-acts"><button class="btn sm" data-allow="${h.trainee_id}">${ic('mic')} سماح بالمايك</button><button class="btn sm" data-lower="${h.trainee_id}">إنزال</button></span>` : ''}</li>`).join('')
      : '<li class="hint">لا أيدي مرفوعة.</li>';
    if(role === 'teacher'){
      $$('[data-lower]', box).forEach(x => x.onclick = () => store.teacherLive(L.id, 'lower', { trainee_id: x.dataset.lower }).catch(e => toast(e.message)));
      $$('[data-allow]', box).forEach(x => x.onclick = async () => { try { await store.teacherLive(L.id, 'mic', { trainee_id: x.dataset.allow, allowed: true }); await store.teacherLive(L.id, 'lower', { trainee_id: x.dataset.allow }); toast('فُتح المايك'); refresh(); } catch(e){ toast(e.message); } });
    }
  }
  function drawPeople(){
    if(role !== 'teacher') return;
    $('#lrCount', box).textContent = `${fmtNum(people.length)} من ${fmtNum(expected)}`;
    $('#lrB-people', box).textContent = people.length ? fmtNum(people.length) : '';
    $('#lrMics', box).innerHTML = mics ? `${ic('micoff')} إغلاق كل المايكات` : `${ic('mic')} فتح المايكات للجميع`;
    $('#lrMics', box).onclick = async () => { try { await store.teacherLive(L.id, 'mics', { open: !mics }); mics = !mics; refresh(); } catch(e){ toast(e.message); } };
    $('#lrPeople', box).innerHTML = people.length ? people.map(p => `<li><b>${esc(p.name)}</b><button class="btn sm ${p.allowed ? 'pri' : ''}" data-pmic="${p.trainee_id}" data-on="${p.allowed ? 1 : 0}" aria-pressed="${p.allowed}">${ic(p.allowed ? 'mic' : 'micoff')} ${p.allowed ? 'المايك مفتوح' : 'المايك مغلق'}</button></li>`).join('')
      : `<li class="hint">${st() === 'on' ? 'لم ينضم أحد بعد.' : 'يظهر الحاضرون بعد بدء البث.'}</li>`;
    $$('[data-pmic]', box).forEach(x => x.onclick = async () => { try { await store.teacherLive(L.id, 'mic', { trainee_id: x.dataset.pmic, allowed: x.dataset.on !== '1' }); refresh(); } catch(e){ toast(e.message); } });
  }
  function floatReact(e, name){
    if(!e) return; const layer = $('#lrReact', box); if(!layer || layer.children.length > 25) return;
    const s = document.createElement('span'); s.className = 'lr-fly'; s.style.insetInlineStart = (8 + Math.random() * 30) + '%'; s.innerHTML = `${esc(e)}<small>${esc(name || '')}</small>`;
    layer.appendChild(s); setTimeout(() => s.remove(), 3200);
  }

  /* ---------- التحديث الدوري (حضور + احتياط عند انقطاع Realtime) ---------- */
  let busy = false;
  async function refresh(){
    if(busy || !current) return; busy = true;
    try { const j = await store.liveJoin(L.id); Object.assign(L, j.lecture); mics = !!L.mics_open;
      if(role === 'student'){ const was = micAllowed; micAllowed = !!j.mic_allowed;
        if(was && !micAllowed && myMic){ myMic.getTracks().forEach(t => t.stop()); myMic = null; media.unpublishMic(); toast('أغلق المدرب المايك'); }
        else if(!was && micAllowed) toast('فتح المدرب المايك لك. اضغط «تشغيل مايكي» للتحدث.'); }
      people = j.people || people; expected = j.expected || expected; (j.events || []).forEach(e => addEvent(e, false));
      if(st() === 'on') media.refresh(j.media); drawPeople(); drawHands(); showWait();
    } catch(e){} finally { busy = false; }
  }
  (J.events || []).forEach(e => addEvent(e, false)); lastId = Math.max(lastId, J.last_id || 0);
  const unsub = store.liveSubscribe(L.id, e => addEvent(e, true));
  const poll = setInterval(async () => { try { (await store.liveEventsSince(L.id, lastId)).forEach(e => addEvent(e, true)); } catch(e){} }, 8000);
  const ping = setInterval(refresh, role === 'teacher' ? 15000 : 25000);
  if(st() === 'on'){ media.hello(); media.refresh(J.media); }
  drawPeople(); drawHands(); showWait();

  /* ---------- التبويبات والمحادثة والإغلاق ---------- */
  $$('[data-lrt]', box).forEach(t => t.onclick = () => { $$('[data-lrt]', box).forEach(x => { x.classList.toggle('on', x === t); x.setAttribute('aria-selected', x === t); });
    $$('.lr-pane', box).forEach(p => p.hidden = p.id !== 'lrP-' + t.dataset.lrt); if(t.dataset.lrt === 'chat') $('#lrB-chat', box).textContent = ''; });
  $('#lrChatF', box).onsubmit = async e => { e.preventDefault(); const i = $('#lrMsg', box), v = i.value; if(!v.trim()) return;
    try { await store.liveSend(L.id, 'chat', { body: v }); i.value = ''; } catch(x){ toast(x.message); } };
  $('#lrFs', box).onclick = () => { const st = $('#lrStage', box); (document.fullscreenElement ? document.exitFullscreen() : (st.requestFullscreen || st.webkitRequestFullscreen)?.call(st))?.catch?.(() => {}); };
  if($('#lrEnd', box)) $('#lrEnd', box).onclick = () => { if(confirm('إنهاء البث لكل المتدربين؟')) endLive(); };
  const close = async force => {
    if(force !== true && role === 'teacher' && st() === 'on' && !confirm('البث ما زال جاريًا. إغلاق النافذة يوقف إرسال الشاشة، ويمكنك العودة إليه من «البث المباشر». هل تغلق؟')) return;
    clearInterval(timer); clearInterval(poll); clearInterval(ping); unsub?.();
    if(rec){ await rec.stop().catch(() => {}); rec = null; }
    [screen, cam, mic, myMic].forEach(x => x?.getTracks().forEach(t => t.stop()));
    present(false); board?.destroy(); board = null;
    if(myMic) media.unpublishMic();
    media.close(); box.remove(); document.body.classList.remove('lr-lock'); current = null; onClose?.();
  };
  $('#lrClose', box).onclick = close;
  $('#lrPresentX', box).onclick = () => present(false);
  box.addEventListener('keydown', e => { if(e.key === 'Escape'){ if(box.classList.contains('present')){ present(false); return; } if(!document.fullscreenElement) close(); } });
  $('#lrClose', box).focus();
  return { close };
}

/* ======================= مكتبة التسجيلات: تشغيل الأجزاء متتابعة ======================= */
export async function playParts(store, el, parts, opts = {}){
  const paths = parts.map(p => p.path); let urls = {};
  try { urls = await store.liveSignedUrls(paths); } catch(e){ el.innerHTML = `<p class="hint">${esc(e.message)}</p>`; return; }
  const list = parts.filter(p => urls[p.path]);
  if(!list.length){ el.innerHTML = '<p class="hint">التسجيل غير متاح بعد.</p>'; return; }
  el.innerHTML = `<video class="lr-playback" controls playsinline preload="metadata"></video>
    <div class="lr-parts">${list.map((p, i) => `<button class="btn sm ${i ? '' : 'pri'}" data-part="${i}">الجزء ${fmtNum(i + 1)}</button>`).join('')}</div>`;
  const v = $('video', el); let i = 0;
  const go = n => { i = n; v.src = urls[list[n].path]; $$('[data-part]', el).forEach(b => b.classList.toggle('pri', +b.dataset.part === n)); };
  v.addEventListener('ended', () => { if(i + 1 < list.length){ go(i + 1); v.play().catch(() => {}); } });
  $$('[data-part]', el).forEach(b => b.onclick = () => { go(+b.dataset.part); v.play().catch(() => {}); });
  go(0);
  if(typeof opts.report === 'function') trackWatch(v, el, opts.report, opts.start || 0);
}
/* مشاهدة التسجيل (الخطوة CT): يُعدّ الوقت المشاهَد فعلًا (التشغيل بسرعة عادية، لا القفز)، ويُرسل كل 30ث وعند الإيقاف والإغلاق */
function trackWatch(v, el, report, start){
  let watched = +start || 0, last = null, sent = watched, busy = true;
  Promise.resolve(report(0)).then(r => { if(r && r.seconds > watched){ watched += r.seconds; sent = r.seconds; } }).catch(() => {}).finally(() => { busy = false; });   // يُستأنف من المحفوظ
  const flush = () => { if(busy || watched - sent < 5) return; busy = true; const s = Math.round(watched);
    Promise.resolve(report(s)).then(r => { sent = s; if(r && r.seconds > watched) watched = r.seconds; }).catch(() => {}).finally(() => { busy = false; }); };
  v.addEventListener('timeupdate', () => { const t = v.currentTime; if(last !== null && !v.paused && !v.seeking){ const d = t - last; if(d > 0 && d <= 2.5) watched += d / Math.max(1, v.playbackRate || 1); } last = t; if(watched - sent >= 30) flush(); });
  ['seeking', 'emptied'].forEach(e => v.addEventListener(e, () => { last = null; }));
  ['pause', 'ended'].forEach(e => v.addEventListener(e, () => { last = null; flush(); }));
  const vis = () => { if(document.visibilityState === 'hidden') flush(); }; document.addEventListener('visibilitychange', vis);
  const mo = new MutationObserver(() => { if(!el.contains(v)){ flush(); document.removeEventListener('visibilitychange', vis); mo.disconnect(); } }); mo.observe(el, { childList:true });
}

/* مدة التسجيل */
export const partsTime = parts => { const s = (parts || []).reduce((a, p) => a + (+p.seconds || 0), 0), m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)} ساعة ${m % 60 ? 'و' + (m % 60) + ' دقيقة' : ''}` : `${Math.max(1, m)} دقيقة`; };
