/* =====================================================================
   وسائط قاعة البث (الخطوة CH): نشر المدرب (الشاشة، الكاميرا، المايك، صوت الشاشة) واستقبال المتدربين،
   ومايك المتدرب المسموح له.
   • السحابي: Cloudflare Realtime SFU عبر دالة الخادم «live» (Store.liveSfu) التي تتحقق من الصلاحية لكل طلب.
   • التجريبي: WebRTC مباشر بين ألسنة المتصفح نفسه، والإشارات عبر BroadcastChannel («sama-live-sig»).
   أسماء المسارات: screen (فيديو الشاشة)، sys (صوت الشاشة إن شُورك)، cam، mic؛ ومايك المتدرب speaker.
   ===================================================================== */
const ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const waitIce = pc => pc.iceGatheringState === 'complete' ? Promise.resolve() : new Promise(r => {
  const t = setTimeout(r, 2500); pc.addEventListener('icegatheringstatechange', () => { if(pc.iceGatheringState === 'complete'){ clearTimeout(t); r(); } }); });

/* ======================= السحابي (Cloudflare) ======================= */
function cloudMedia(store, lectureId, role, on){
  let pub = null, pull = null, pullSid = null, mic = null, pulling = Promise.resolve(), closed = false;
  async function push(tracks, kind){
    const pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle' });
    const tx = tracks.map(({ name, track }) => ({ name, t: pc.addTransceiver(track, { direction: 'sendonly' }) }));
    await pc.setLocalDescription(await pc.createOffer());
    const r = await store.liveSfu({ action: 'push', lecture_id: lectureId, kind, sdp: pc.localDescription.sdp, tracks: tx.map(x => ({ mid: x.t.mid, trackName: x.name })) });
    await pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
    return pc;
  }
  /* يستقبل كل مسارات القاعة المعلنة (عدا مساراته) في اتصال واحد؛ يُعاد بناؤه عند تغيّر الوسائط */
  function refresh(media){
    pulling = pulling.then(async () => {
      if(closed) return;
      try { pull?.close(); } catch(e){} pull = null;
      const want = [];
      for(const m of media || []){
        if(role === 'teacher' && m.kind === 'teacher') continue;
        if(m.kind === 'speaker' && on.selfTrainee && m.trainee_id === on.selfTrainee) continue;
        for(const t of m.tracks || []) want.push({ session_id: m.session_id, trackName: t, kind: m.kind === 'teacher' ? t : 'speaker', trainee_id: m.trainee_id || null });
      }
      if(!want.length){ on.onClear?.(); return; }
      const pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle' }); pull = pc;
      const r = await store.liveSfu({ action: 'pull', lecture_id: lectureId, tracks: want.map(w => ({ sessionId: w.session_id, trackName: w.trackName })) });
      pullSid = r.session_id;
      const byMid = new Map((r.tracks || []).map(t => [t.mid, want.find(w => w.session_id === t.sessionId && w.trackName === t.trackName)]));
      pc.ontrack = e => { const w = byMid.get(e.transceiver.mid); if(w) on.onRemote?.({ kind: w.kind, trainee_id: w.trainee_id, stream: new MediaStream([e.track]) }); };
      await pc.setRemoteDescription({ type: 'offer', sdp: r.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await store.liveSfu({ action: 'renegotiate', lecture_id: lectureId, session_id: pullSid, sdp: pc.localDescription.sdp });
    }).catch(e => on.onError?.(e));
    return pulling;
  }
  return {
    async publish(s){ const tracks = [];
      if(s.screen){ const v = s.screen.getVideoTracks()[0], a = s.screen.getAudioTracks()[0]; if(v) tracks.push({ name: 'screen', track: v }); if(a) tracks.push({ name: 'sys', track: a }); }
      if(s.cam?.getVideoTracks()[0]) tracks.push({ name: 'cam', track: s.cam.getVideoTracks()[0] });
      if(s.mic?.getAudioTracks()[0]) tracks.push({ name: 'mic', track: s.mic.getAudioTracks()[0] });
      try { pub?.close(); } catch(e){} pub = await push(tracks, 'teacher'); },
    async publishMic(stream){ try { mic?.close(); } catch(e){} mic = await push([{ name: 'speaker', track: stream.getAudioTracks()[0] }], 'speaker'); },
    async unpublishMic(){ try { mic?.close(); } catch(e){} mic = null; try { await store.liveSfu({ action: 'unpush', lecture_id: lectureId, kind: 'speaker' }); } catch(e){} },
    refresh, hello(){},
    close(){ closed = true; for(const pc of [pub, pull, mic]) try { pc?.close(); } catch(e){} }
  };
}

/* ======================= التجريبي (بين ألسنة المتصفح) ======================= */
function localMedia(store, lectureId, role, on){
  const me = Math.random().toString(36).slice(2), bc = new BroadcastChannel('sama-live-sig'), peers = new Map();
  let streams = null, micPc = null, closed = false;
  const send = m => { try { bc.postMessage({ lid: lectureId, from: me, ...m }); } catch(e){} };
  const kindOf = new Map();   // معرّف المسار البعيد ← نوعه
  async function offerTo(peer){                     // المدرب يرسل وسائطه لمتدرب
    if(!streams) return;
    try { peers.get(peer)?.close(); } catch(e){}
    const pc = new RTCPeerConnection(); peers.set(peer, pc);
    const map = {};
    for(const [k, st] of Object.entries(streams)) if(st) st.getTracks().forEach(t => { pc.addTrack(t, st); map[t.id] = k === 'screen' ? (t.kind === 'audio' ? 'sys' : 'screen') : k; });
    pc.ontrack = e => on.onRemote?.({ kind: 'speaker', trainee_id: null, stream: e.streams[0] || new MediaStream([e.track]) });
    await pc.setLocalDescription(await pc.createOffer()); await waitIce(pc);
    send({ t: 'offer', to: peer, sdp: pc.localDescription.sdp, map });
  }
  bc.onmessage = async ({ data: m }) => {
    if(closed || !m || m.lid !== lectureId || m.from === me || (m.to && m.to !== me)) return;
    try {
      if(role === 'teacher'){
        if(m.t === 'hello') await offerTo(m.from);
        else if(m.t === 'answer') await peers.get(m.from)?.setRemoteDescription({ type: 'answer', sdp: m.sdp });
        else if(m.t === 'mic-offer'){                // مايك متدرب مسموح له
          const pc = new RTCPeerConnection(); peers.set('mic:' + m.from, pc);
          pc.ontrack = e => on.onRemote?.({ kind: 'speaker', trainee_id: m.trainee_id || null, stream: e.streams[0] || new MediaStream([e.track]) });
          await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp }); await pc.setLocalDescription(await pc.createAnswer()); await waitIce(pc);
          send({ t: 'mic-answer', to: m.from, sdp: pc.localDescription.sdp });
        } else if(m.t === 'mic-off'){ try { peers.get('mic:' + m.from)?.close(); } catch(e){} peers.delete('mic:' + m.from); on.onSpeakerOff?.(m.trainee_id); }
      } else {
        if(m.t === 'ready') send({ t: 'hello' });
        else if(m.t === 'offer'){
          try { peers.get('t')?.close(); } catch(e){}
          const pc = new RTCPeerConnection(); peers.set('t', pc);
          Object.entries(m.map || {}).forEach(([id, k]) => kindOf.set(id, k));
          pc.ontrack = e => on.onRemote?.({ kind: kindOf.get(e.track.id) || (e.track.kind === 'audio' ? 'mic' : 'screen'), trainee_id: null, stream: new MediaStream([e.track]) });
          await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp }); await pc.setLocalDescription(await pc.createAnswer()); await waitIce(pc);
          send({ t: 'answer', to: m.from, sdp: pc.localDescription.sdp });
        } else if(m.t === 'mic-answer') await micPc?.setRemoteDescription({ type: 'answer', sdp: m.sdp });
        else if(m.t === 'gone') on.onClear?.();
      }
    } catch(e){ on.onError?.(e); }
  };
  return {
    async publish(s){ streams = { screen: s.screen || null, cam: s.cam || null, mic: s.mic || null }; send({ t: 'ready' }); },
    async publishMic(stream){ try { micPc?.close(); } catch(e){} micPc = new RTCPeerConnection(); stream.getTracks().forEach(t => micPc.addTrack(t, stream));
      await micPc.setLocalDescription(await micPc.createOffer()); await waitIce(micPc); send({ t: 'mic-offer', sdp: micPc.localDescription.sdp, trainee_id: on.selfTrainee || null }); },
    async unpublishMic(){ try { micPc?.close(); } catch(e){} micPc = null; send({ t: 'mic-off', trainee_id: on.selfTrainee || null }); },
    refresh(){}, hello(){ if(role !== 'teacher') send({ t: 'hello' }); },
    close(){ closed = true; if(role === 'teacher') send({ t: 'gone' }); for(const pc of peers.values()) try { pc.close(); } catch(e){} try { micPc?.close(); } catch(e){} try { bc.close(); } catch(e){} }
  };
}

export function createMedia(store, lectureId, role, on = {}){
  return store.liveMode?.() === 'cloud' ? cloudMedia(store, lectureId, role, on) : localMedia(store, lectureId, role, on);
}

/* ======================= التسجيل (المدرب) ======================= */
/* يسجّل الشاشة مع الصوت المدموج (مايك المدرب + صوت الشاشة + المتحدثون) أجزاءً كل partSec ثانية، ويرفع كل جزء عند اكتماله */
export function createRecorder({ video, audioCtx, upload, partSec = 600, onState }){
  const dest = audioCtx.createMediaStreamDestination();
  let rec = null, idx = 0, started = 0, chunks = [], stopped = false, timer = null, queue = Promise.resolve(), failed = [];
  const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(t => window.MediaRecorder?.isTypeSupported?.(t)) || 'video/webm';
  const addAudio = stream => { try { if(stream?.getAudioTracks().length) audioCtx.createMediaStreamSource(stream).connect(dest); } catch(e){} };
  function startPart(){
    const ms = new MediaStream([...video.getVideoTracks(), ...dest.stream.getAudioTracks()]);
    rec = new MediaRecorder(ms, { mimeType: type, videoBitsPerSecond: 450000, audioBitsPerSecond: 48000 });
    chunks = []; started = Date.now(); const my = idx;
    rec.ondataavailable = e => { if(e.data?.size) chunks.push(e.data); };
    rec.onstop = () => { const blob = new Blob(chunks, { type: 'video/webm' }), sec = (Date.now() - started) / 1000;
      if(blob.size) queue = queue.then(() => upload(my, blob, sec).then(() => onState?.({ uploaded: my + 1 }))
        .catch(() => { failed.push({ idx: my, blob, sec }); onState?.({ failed: failed.length }); }));
      if(!stopped){ idx++; startPart(); } };
    rec.start(5000);
    clearTimeout(timer); timer = setTimeout(() => { try { rec.state !== 'inactive' && rec.stop(); } catch(e){} }, partSec * 1000);
  }
  return {
    addAudio,
    start(){ if(!window.MediaRecorder) return false; startPart(); return true; },
    async stop(){ stopped = true; clearTimeout(timer); if(rec && rec.state !== 'inactive'){ await new Promise(r => { rec.addEventListener('stop', r, { once: true }); rec.stop(); }); } await queue; return failed; },
    async retry(){ const f = failed.splice(0); for(const x of f) await upload(x.idx, x.blob, x.sec).catch(() => failed.push(x)); return failed; },
    failedBlobs: () => failed.slice()
  };
}
