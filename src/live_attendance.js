/* =====================================================================
   سجل حضور قاعة البث الداخلية (الخطوة CR، طلب المالك 11 ديسمبر).
   - logPresence ↔ live_presence_log: نبضة الحضور (كل 25ث) تمدّ الفترة الجارية، وانقطاع أطول من PRESENCE_GAP_S يبدأ فترة جديدة.
   - attendedSeconds ↔ live_attended_seconds، وcreditNeeded ↔ live_credit: الحضور من البث بنسبة من مدة المحاضرة.
   - attendanceSheet ↔ teacher_live_attendance: كشف لكل محاضرة بالأسماء والدخول والخروج والمدة والنسبة.
   - cohortLectures ↔ ensure_cohort_lectures: محاضرات دفعات البرامج المرخّصة إلكترونيًا من أيام الدفعة وموعدها.
   ===================================================================== */
export const PRESENCE_GAP_S = 70;
export const LIVE_ATT_MIN_PCT = 75;
/* مشاهدة التسجيل (الخطوة CT): «مُشاهَد» عند 90٪ من مدته (حد NELC) ↔ student_watch_progress */
export const WATCH_PCT = 90;
export const watchNeed = total => Math.ceil((+total || 0) * WATCH_PCT / 100);
/* ↔ student_watch_progress: لا تزيد أكثر من الوقت المنقضي + 30ث، ولا تنقص، ولا تتجاوز المدة */
export function watchStep(prev, reported, total, nowMs = Date.now()){
  const sec0 = +(prev && prev.seconds) || 0, at = prev && prev.updated_at ? Date.parse(prev.updated_at) : nowMs - 60000;
  const cap = sec0 + Math.ceil((nowMs - at) / 1000) + 30;
  return Math.min(total, Math.max(sec0, Math.min(Math.max(+reported || 0, 0), cap)));
}
/* نسبة موحّدة (الخطوة CS، قرار المالك): يوم البث يُحتسب حضورًا ببلوغ حد الاجتياز نفسه ↔ live_min_pct() */
export const liveMinPct = s => Math.min(100, Math.max(1, +(s && s.cert_threshold) || LIVE_ATT_MIN_PCT));
const addD = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const hmMin = s => { const [h, m] = String(s || '00:00').split(':').map(Number); return h * 60 + (m || 0); };
const riyadhIso = (date, hm) => new Date(`${date}T${String(hm).slice(0, 5)}:00+03:00`).toISOString();
const dowOf = d => new Date(d + 'T12:00:00Z').getUTCDay();

export function logPresence(segs, lecture_id, trainee_id, iso){
  const t = Date.parse(iso), mine = segs.filter(s => s.lecture_id === lecture_id && s.trainee_id === trainee_id).sort((a, b) => b.joined_at.localeCompare(a.joined_at))[0];
  if(mine && t - Date.parse(mine.left_at) <= PRESENCE_GAP_S * 1000){ if(t > Date.parse(mine.left_at)) mine.left_at = iso; return mine; }
  const s = { id:(segs.reduce((m, x) => Math.max(m, +x.id || 0), 0) + 1), lecture_id, trainee_id, joined_at:iso, left_at:iso }; segs.push(s); return s;
}
export const attendedSeconds = (segs, lecture_id, trainee_id) => Math.round(segs.filter(s => s.lecture_id === lecture_id && s.trainee_id === trainee_id).reduce((a, s) => a + (Date.parse(s.left_at) - Date.parse(s.joined_at)) / 1000, 0));
export const needSeconds = (l, pct = LIVE_ATT_MIN_PCT) => Math.ceil((+l.minutes || 0) * 60 * pct / 100);
export const creditNeeded = (l, secs, pct = LIVE_ATT_MIN_PCT) => !!l && !l.test_only && secs >= needSeconds(l, pct);
export const pctOf = (secs, minutes) => minutes > 0 ? Math.min(100, Math.round(secs / (minutes * 60) * 100)) : 0;
export const durTxt = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} س ${m} د` : `${m} د`; };

/* الكشف: كل متوقَّع (expectedIds) وكل من حضر، بالاسم فقط */
export function attendanceSheet(segs, l, trainees, expectedIds = [], pct = LIVE_ATT_MIN_PCT){
  const ids = [...new Set([...expectedIds, ...segs.filter(s => s.lecture_id === l.id).map(s => s.trainee_id)])];
  return ids.map(id => { const t = trainees.find(x => x.id === id), mine = segs.filter(s => s.lecture_id === l.id && s.trainee_id === id), secs = attendedSeconds(segs, l.id, id);
    return { trainee_id:id, name:t?.full_name || '—', segments:mine.length, first:mine.length ? mine.map(s => s.joined_at).sort()[0] : null, last:mine.length ? mine.map(s => s.left_at).sort().at(-1) : null, seconds:secs }; })
    .map(r => ({ ...r, pct:pctOf(r.seconds, l.minutes), credited:creditNeeded(l, r.seconds, pct) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}

/* ↔ ensure_cohort_lectures */
export function cohortLectures(D, from, days = 8){
  const add = [], update = [], byKey = new Map((D.lectures || []).filter(l => l.pkg_key).map(l => [l.pkg_key, l]));
  for(const c of (D.cohorts || []).filter(x => !x.archived_at)){
    const p = (D.programs || []).find(x => x.id === c.program_id), mins = Math.min(300, Math.max(15, hmMin(c.end_time || '19:00') - hmMin(c.start_time || '16:00')));
    for(let i = 0; i < days; i++){ const d = addD(from, i), key = `coh:${c.id}:${d}`, have = byKey.get(key), at = riyadhIso(d, c.start_time || '16:00');
      const ok = !!p?.elearning_licensed && !!c.teacher_id && d >= c.start_date && d <= c.end_date && (c.days || [0, 1, 2, 3, 4]).includes(dowOf(d));
      if(!ok){ if(have && !have.live_started_at && have.status === 'scheduled') update.push({ id:have.id, status:'cancelled' }); continue; }
      if(have){ if(have.live_started_at || have.status === 'ended') continue;
        if(have.starts_at !== at || have.minutes !== mins || have.teacher_id !== c.teacher_id || have.status === 'cancelled') update.push({ id:have.id, starts_at:at, minutes:mins, teacher_id:c.teacher_id, status:'scheduled' });
        continue; }
      add.push({ pkg_key:key, teacher_id:c.teacher_id, section:'all', subject:null, cohort_id:c.id, title:`${String(p.name).slice(0, 100)} · الدفعة ${c.number}`,
        starts_at:at, minutes:mins, recording:true, youtube_id:'', status:'scheduled' }); } }
  return { add, update };
}
