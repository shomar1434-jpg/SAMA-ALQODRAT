/* =====================================================================
   التقرير التفصيلي للمتدرب (الخطوة CZ، طلب المالك 22 ديسمبر): من بوابة ولي الأمر، طباعة A4 / PDF
   بالنموذج المعتمد (docShell: الشعارات والترويسة والتذييل والتوقيع والختم).
   الأقسام: ملخص الأداء العام، الحضور والغياب، الواجبات وأداؤها، الاختبارات ونتائجها، تحليل المهارات، التوصيات.
   عرض فقط من بيانات البوابة نفسها (portalData('guardian'))؛ لا حفظ ولا هوية ولا بيانات زملاء.
   ===================================================================== */
import { addDays, riyadhNow, fmtNum, fmtShort, esc, DAYS } from './utils.js';
import { sessionOn, planName, SECTIONS } from './qudurat.js';
import { isTargeted, HW_TYPES } from './learning_logic.js';
import { answerLog, analyze, LEVEL } from './analysis_logic.js';
import { pct } from './sim_logic.js';

const fmtGreg = d => new Date(d + 'T12:00:00Z').toLocaleDateString('ar-SA-u-ca-gregory', { day:'numeric', month:'long', year:'numeric', timeZone:'UTC' });
const dateOf = ts => ts ? new Date(Date.parse(ts) + 3 * 3600e3).toISOString().slice(0, 10) : '';
const inR = (d, r) => !!d && d >= r.from && d <= r.to;
const dow = d => new Date(d + 'T12:00:00Z').getUTCDay();
export const VERDICT = p => p == null ? ['—', 'g'] : p >= 90 ? ['ممتاز', 'ok'] : p >= 75 ? ['جيد جدًا', 'ok'] : p >= 60 ? ['جيد', 'info'] : p >= 50 ? ['مقبول', 'warn'] : ['يحتاج مراجعة', 'bad'];
const avg = xs => xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null;

/* بداية التقرير الافتراضية: أول حضور فعلي للمتدرب (طلب المالك 22 ديسمبر)، وإن لم يحضر بعد فبداية أول خدمة */
export function firstDate(D, id, n = riyadhNow()){
  const subIds = new Set((D.subscriptions || []).filter(s => s.trainee_id === id).map(s => s.id)), enrIds = new Set((D.enrollments || []).filter(e => e.trainee_id === id).map(e => e.id));
  const att = [...(D.sub_attendance || []).filter(a => subIds.has(a.subscription_id) || a.trainee_id === id).map(a => a.att_date),
    ...(D.attendance || []).filter(a => enrIds.has(a.enrollment_id)).map(a => a.att_date)].filter(Boolean).sort();
  if(att.length) return att[0] < n.date ? att[0] : n.date;
  const ds = [...(D.subscriptions || []).filter(s => s.trainee_id === id).map(s => s.start_date || s.created_at?.slice(0, 10)),
    ...(D.enrollments || []).filter(e => e.trainee_id === id).map(e => e.created_at?.slice(0, 10))].filter(Boolean).sort();
  return ds[0] && ds[0] < n.date ? ds[0] : n.date;
}

/* قراءة سجل الاختبار: الصحيحة والخاطئة والمتروكة (من المراجعة إن وُجدت) */
function quizRow(a, s){
  const total = (a.quiz || []).length || a.quiz_count || (a.question_ids || []).length || 0, ans = s?.answers || {};
  const p = s?.score != null && a.max_score ? Math.round(s.score / a.max_score * 100) : null;
  let right = null, wrong = null, blank = null;
  if(Array.isArray(s?.review) && total){ const key = Object.fromEntries(s.review.map(x => [x.id, x.correct]));
    const answered = Object.values(ans).filter(v => v !== null && v !== undefined && v !== '').length;
    right = Object.entries(ans).filter(([k, v]) => v != null && key[k] === v).length; blank = Math.max(0, total - answered); wrong = Math.max(0, total - right - blank); }
  else if(p != null && total){ right = Math.round(p / 100 * total); }
  return { total, right, wrong, blank, pct:p };
}

export function detailedReport(D, id, range, n = riyadhNow()){
  const t = (D.trainees || []).find(x => x.id === id) || { id };
  const r = { from:range.from, to:range.to < n.date ? range.to : n.date };
  const subs = (D.subscriptions || []).filter(s => s.trainee_id === id && s.status !== 'cancelled');
  // الحضور: جلسات الباقات المنعقدة في الفترة، ثم دفعات البرامج
  const days = [];
  for(const s of subs){ if(!s.start_date) continue;
    const a0 = [s.start_date, s.track_from, r.from].filter(Boolean).sort().pop(), a1 = [s.end_date || r.to, r.to].sort()[0];
    for(let d = a0; d <= a1; d = addDays(d, 1)){ const ses = sessionOn(D, s.section, d); if(!ses) continue;
      if(d === n.date && n.hm < String(ses.end).slice(0, 5)) continue;
      const a = (D.sub_attendance || []).find(x => x.subscription_id === s.id && x.att_date === d);
      days.push({ date:d, label:planName((D.plans || []).find(p => p.id === s.plan_id)), status:a ? a.status : 'غائب', time:a?.time ? String(a.time).slice(0, 5) : '' }); } }
  for(const e of (D.enrollments || []).filter(x => x.trainee_id === id && x.status !== 'ملغى')){
    const c = (D.cohorts || []).find(x => x.id === e.cohort_id), pr = (D.programs || []).find(x => x.id === (c?.program_id || e.program_id));
    for(const a of (D.attendance || []).filter(x => x.enrollment_id === e.id && inR(x.att_date, r))) days.push({ date:a.att_date, label:pr?.name || 'برنامج', status:a.status || 'حاضر', time:a.time ? String(a.time).slice(0, 5) : '' }); }
  days.sort((a, b) => a.date.localeCompare(b.date));
  const present = days.filter(d => d.status !== 'غائب').length, late = days.filter(d => d.status === 'متأخر').length, absent = days.length - present;
  let consec = 0, maxConsec = 0; for(const d of days){ if(d.status === 'غائب'){ consec++; maxConsec = Math.max(maxConsec, consec); } else consec = 0; }
  // أسبوعيًا (من الأحد) للرسم
  const weeks = []; for(const d of days){ const w = addDays(d.date, -dow(d.date)); let x = weeks.find(y => y.from === w); if(!x){ x = { from:w, present:0, late:0, absent:0 }; weeks.push(x); }
    x[d.status === 'غائب' ? 'absent' : d.status === 'متأخر' ? 'late' : 'present']++; }
  const attendance = { held:days.length, present, late, absent, rate:days.length ? pct(present, days.length) : null, consec, maxConsec, days, weeks:weeks.slice(-12) };
  // الواجبات والاختبارات المرسلة له في الفترة
  /* الواجبات والاختبارات: النتيجة تُحتسب بتاريخ تسليمها الفعلي داخل الفترة (لا بموعد الاستحقاق)؛
     والمستحق في الفترة بلا تسليم داخلها يُعرض كما كان حاله في نهايتها (الخطوة DA، ملاحظة المالك 22 ديسمبر) */
  const mine = a => isTargeted(a, id) && subs.some(s => s.section === a.section && (s.subjects || []).includes(a.subject));
  const subOf = a => (D.submissions || []).find(x => x.assignment_id === a.id && x.trainee_id === id && x.status !== 'draft');
  const items = (D.assignments || []).filter(mine).map(a => { const s0 = subOf(a), at = dateOf(s0?.submitted_at || s0?.graded_at);
      const inSub = !!s0 && inR(at, r), dueIn = !!a.publish_date && a.publish_date <= r.to && inR(a.due_date || a.publish_date, r);
      if(!inSub && !dueIn) return null;
      const s = inSub ? s0 : null, done = !!s && ['submitted', 'graded', 'needs_revision'].includes(s.status), q = a.kind === 'quiz' ? quizRow(a, s) : null;
      const p = s?.status === 'graded' && s.score != null && a.max_score ? Math.round(s.score / a.max_score * 100) : null;
      return { id:a.id, title:a.title, subject:a.subject, type:HW_TYPES[a.type] || (a.kind === 'quiz' ? 'اختبار' : 'واجب'), quiz:a.kind === 'quiz', due:a.due_date, done, late:!!s?.late,
        graded:p != null, pct:p, score:p != null ? `${fmtNum(s.score)} / ${fmtNum(a.max_score)}` : '', overdue:!done && !!a.due_date && a.due_date < r.to, after:!inSub && !!s0 && at > r.to, q, at:inSub ? at : '' }; })
    .filter(Boolean).sort((a, b) => String(a.due || a.at).localeCompare(String(b.due || b.at)));
  const graded = items.filter(x => x.graded);
  const hw = { list:items, total:items.length, done:items.filter(x => x.done).length, late:items.filter(x => x.late).length, missing:items.filter(x => x.overdue && !x.after).length, after:items.filter(x => x.after).length,
    avg:avg(graded.map(x => x.pct)), completion:items.length ? pct(items.filter(x => x.done).length, items.length) : null };
  // الاختبارات: اختبارات الواجبات المصححة، والمحاكي، والتدريب
  const tests = items.filter(x => x.quiz);
  const ats = (D.attempts || []).filter(a => a.trainee_id === id && a.submitted_at && inR(dateOf(a.submitted_at), r));
  const sims = ats.filter(a => a.kind === 'sim').map(a => ({ date:dateOf(a.submitted_at), pct:pct(a.score, a.total), right:a.score || 0, total:a.total, focus:a.focus || '' }));
  const practice = ats.filter(a => a.kind !== 'sim'), pAns = practice.reduce((s, a) => s + (a.total || 0), 0), pRight = practice.reduce((s, a) => s + (a.score || 0), 0);
  const trend = [...tests.filter(x => x.graded).map(x => ({ date:x.at, pct:x.pct, kind:'اختبار' })), ...sims.map(x => ({ date:x.date, pct:x.pct, kind:'محاكٍ' }))].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const testAvg = avg(trend.map(x => x.pct));
  const exams = { list:tests, sims, practice:{ attempts:practice.length, answered:pAns, right:pRight, pct:pAns ? pct(pRight, pAns) : null }, trend, avg:testAvg,
    best:trend.length ? Math.max(...trend.map(x => x.pct)) : null, last:trend.length ? trend[trend.length - 1].pct : null };
  // المهارات من إجابات الفترة نفسها (بتاريخ التسليم)
  const an = analyze(answerLog(D, id).filter(x => inR(dateOf(x.at), r)));
  const parts = [attendance.rate, hw.avg ?? hw.completion, exams.avg].filter(x => x != null), overall = avg(parts);
  const rep = { trainee:{ id, name:t.full_name || '', first:String(t.full_name || '').split(' ')[0] }, range:r, attendance, hw, exams, analysis:an, overall,
    sections:[...new Set(subs.map(s => SECTIONS[s.section]))], plans:[...new Set(subs.map(s => planName((D.plans || []).find(p => p.id === s.plan_id))).filter(Boolean))],
    programs:[...new Set((D.enrollments || []).filter(e => e.trainee_id === id && e.status !== 'ملغى').map(e => { const c = (D.cohorts || []).find(x => x.id === e.cohort_id); return (D.programs || []).find(x => x.id === (c?.program_id || e.program_id))?.name; }).filter(Boolean))] };
  rep.summary = summaryOf(rep); return rep;
}

/* جمل الملخص والتوصيات */
export function summaryOf(r){
  const nm = r.trainee.first || 'المتدرب', A = r.attendance, H = r.hw, E = r.exams, lines = [], tips = [];
  lines.push(A.held ? `حضر ${nm} ${fmtNum(A.present)} من ${fmtNum(A.held)} جلسة بنسبة ${fmtNum(A.rate)}٪${A.late ? `، منها ${fmtNum(A.late)} بتأخر` : ''}${A.absent ? `، وغاب ${fmtNum(A.absent)} ${A.absent === 1 ? 'جلسة' : 'جلسات'}` : ''}.` : 'لم تنعقد جلسات في هذه الفترة.');
  if(H.total) lines.push(`سلّم ${fmtNum(H.done)} من ${fmtNum(H.total)} واجبًا واختبارًا${H.avg != null ? `، بمتوسط أداء ${fmtNum(H.avg)}٪` : ''}${H.missing ? `، وفاته ${fmtNum(H.missing)}` : ''}.`);
  if(E.trend.length) lines.push(`متوسط نتائج الاختبارات والمحاكي ${fmtNum(E.avg)}٪، وأعلاها ${fmtNum(E.best)}٪، وآخرها ${fmtNum(E.last)}٪.`);
  if(r.analysis.weakest.length) lines.push(`أضعف المهارات: ${r.analysis.weakest.map(w => `${w.category} (${fmtNum(w.pct)}٪)`).join('، ')}.`);
  if(A.absent && (A.rate ?? 100) < 85) tips.push('الانتظام في الحضور؛ نسبة الحضور تؤثر في الاستيعاب وفي استحقاق الإفادة.');
  if(A.consec >= 2) tips.push(`متابعة الغياب المتتالي الحالي (${fmtNum(A.consec)} جلسات) والتواصل مع المركز.`);
  if(H.missing) tips.push('إكمال الواجبات الفائتة وتسليم الجديدة في موعدها.');
  if(H.avg != null && H.avg < 60) tips.push('مراجعة الواجبات المصححة وملاحظات المدرب قبل الاختبار التالي.');
  if(r.analysis.weakest.length) tips.push(`التدريب على: ${r.analysis.weakest.map(w => w.category).join('، ')} من «قياس مستواي» ← «تدرّب على هذه».`);
  if(!E.sims.length) tips.push('أداء محاكٍ واحد على الأقل كل أسبوعين لقياس الجاهزية.');
  if(!tips.length) tips.push('الاستمرار على المستوى نفسه، والتدرّب على أسئلة أصعب في المهارات القوية.');
  return { lines, tips };
}

/* ---------- الرسوم (SVG ثابت يُطبع كما هو) ---------- */
const C = { ok:'#12824F', warn:'#B35A0A', bad:'#BF342B', brand:'#1A746B', info:'#2F6FB0', grid:'#e1ecea', mute:'#5d7375' };
export const tone = p => p == null ? 'mute' : p >= 75 ? 'ok' : p >= 50 ? 'warn' : 'bad';
export function ring(p, label, sub){
  const R = 30, L = 2 * Math.PI * R, v = p == null ? 0 : Math.max(0, Math.min(100, p)), col = C[tone(p)];
  return `<div class="dr-ring"><svg viewBox="0 0 80 80" width="80" height="80" role="img" aria-label="${esc(label)} ${p == null ? 'لا بيانات' : fmtNum(p) + '٪'}"><circle cx="40" cy="40" r="${R}" fill="none" stroke="${C.grid}" stroke-width="9"/>
    <circle cx="40" cy="40" r="${R}" fill="none" stroke="${col}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(v / 100 * L).toFixed(1)} ${L.toFixed(1)}" transform="rotate(-90 40 40)"/>
    <text x="40" y="45" text-anchor="middle" font-size="16" font-weight="700" fill="#16282a">${p == null ? '—' : fmtNum(p) + '٪'}</text></svg><b>${esc(label)}</b><small>${esc(sub || '')}</small></div>`;
}
/* أعمدة متراكبة أسبوعية: حاضر/متأخر/غائب (الأحدث يسارًا، القراءة من اليمين) */
export function weekBars(weeks){
  if(!weeks.length) return '<div class="pempty">لا جلسات منعقدة في الفترة.</div>';
  const W = 520, H = 112, pad = 22, bw = Math.min(34, (W - pad * 2) / weeks.length * 0.6), step = (W - pad * 2) / weeks.length, max = Math.max(...weeks.map(w => w.present + w.late + w.absent), 1);
  const y = v => (H - 26) * v / max;
  return `<svg class="dr-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="الحضور أسبوعيًا">${[0.5, 1].map(f => `<line x1="${pad}" x2="${W - pad}" y1="${(H - 20 - (H - 26) * f).toFixed(1)}" y2="${(H - 20 - (H - 26) * f).toFixed(1)}" stroke="${C.grid}"/>`).join('')}
    ${weeks.map((w, i) => { const x = W - pad - step * i - step / 2 - bw / 2; let b = H - 20; const seg = (v, c) => { if(!v) return ''; const h = y(v); b -= h; return `<rect x="${x.toFixed(1)}" y="${b.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="${c}" rx="2"/>`; };
      return seg(w.present, C.ok) + seg(w.late, C.warn) + seg(w.absent, C.bad) + `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="9" fill="${C.mute}">${fmtShort(w.from)}</text>`; }).join('')}</svg>
    <div class="dr-legend"><i style="background:${C.ok}"></i>حاضر <i style="background:${C.warn}"></i>متأخر <i style="background:${C.bad}"></i>غائب <span>(كل عمود أسبوع يبدأ بالأحد)</span></div>`;
}
/* خط الاتجاه لنتائج الاختبارات والمحاكي */
export function trendLine(pts){
  if(pts.length < 2) return pts.length ? `<div class="pempty">نتيجة واحدة حتى الآن: ${fmtNum(pts[0].pct)}٪</div>` : '<div class="pempty">لا نتائج اختبارات في الفترة.</div>';
  const W = 520, H = 118, px = 26, py = 14, step = (W - px * 2) / (pts.length - 1), Y = v => py + (H - py - 22) * (1 - v / 100);
  const X = i => W - px - step * i, path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.pct).toFixed(1)}`).join(' ');
  return `<svg class="dr-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="اتجاه نتائج الاختبارات">${[0, 50, 75, 100].map(v => `<line x1="${px}" x2="${W - px}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${v === 75 ? '#9cc9c0' : C.grid}" ${v === 75 ? 'stroke-dasharray="4 3"' : ''}/><text x="${W - 4}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end" font-size="8.5" fill="${C.mute}">${fmtNum(v)}</text>`).join('')}
    <path d="${path}" fill="none" stroke="${C.brand}" stroke-width="2.2" stroke-linejoin="round"/>
    ${pts.map((p, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.pct).toFixed(1)}" r="3.6" fill="${p.kind === 'محاكٍ' ? C.info : C[tone(p.pct)]}" stroke="#fff" stroke-width="1.2"/><text x="${X(i).toFixed(1)}" y="${(Y(p.pct) - 7).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="#16282a">${fmtNum(p.pct)}</text><text x="${X(i).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="8" fill="${C.mute}">${fmtShort(p.date)}</text>`).join('')}</svg>
    <div class="dr-legend"><i style="background:${C.ok}"></i>اختبار <i style="background:${C.info}"></i>محاكٍ <span>· الخط المتقطع حد 75٪</span></div>`;
}
/* أشرطة أفقية (المهارات أو الواجبات) */
export const hbars = rows => `<div class="dr-hb">${rows.map(x => `<div><span>${esc(x.label)}</span><em><i style="width:${Math.max(2, x.pct ?? 0)}%;background:${C[tone(x.pct)]}"></i></em><b>${x.pct == null ? '—' : fmtNum(x.pct) + '٪'}</b>${x.note ? `<small>${esc(x.note)}</small>` : ''}</div>`).join('')}</div>`;

const card = (label, value, sub, t = '') => `<div class="dr-card ${t}"><span>${label}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
const sec = (no, title, ico) => `<h2 class="dr-sec"><em>${no}</em>${title}${ico ? `<small>${ico}</small>` : ''}</h2>`;
const ST = { 'حاضر':'ok', 'متأخر':'warn', 'غائب':'bad' };

export function detailedBody(r){
  const A = r.attendance, H = r.hw, E = r.exams, an = r.analysis, [ov, ovT] = VERDICT(r.overall);
  const absList = A.days.filter(d => d.status !== 'حاضر');
  return `<div class="dr">
    ${sec('1', 'ملخص الأداء العام', `من ${fmtGreg(r.range.from)} إلى ${fmtGreg(r.range.to)}`)}
    <div class="dr-top"><div class="dr-rings">${ring(A.rate, 'الحضور', A.held ? `${fmtNum(A.present)} من ${fmtNum(A.held)}` : 'لا جلسات')}${ring(H.avg ?? H.completion, 'الواجبات', H.total ? `سلّم ${fmtNum(H.done)} من ${fmtNum(H.total)}` : 'لا واجبات')}${ring(E.avg, 'الاختبارات', E.trend.length ? `${fmtNum(E.trend.length)} نتيجة` : 'لا نتائج')}</div>
      <div class="dr-ov"><span>المؤشر العام</span><b class="${ovT}">${r.overall == null ? '—' : fmtNum(r.overall) + '٪'}</b><em class="pst ${ovT === 'info' ? 'ok' : ovT}">${ov}</em><small>متوسط الحضور والواجبات والاختبارات</small></div></div>
    <div class="dr-sum">${r.summary.lines.map(x => `<p>${esc(x)}</p>`).join('')}</div>

    ${sec('2', 'الحضور والغياب')}
    <div class="dr-cards">${card('الجلسات المنعقدة', fmtNum(A.held))}${card('حاضر في الموعد', fmtNum(A.present - A.late), '', 'ok')}${card('التأخر', fmtNum(A.late), '', 'warn')}${card('الغياب', fmtNum(A.absent), '', 'bad')}${card('نسبة الحضور', A.rate == null ? '—' : fmtNum(A.rate) + '٪', VERDICT(A.rate)[0])}${card('أطول غياب متتالٍ', fmtNum(A.maxConsec), A.consec ? `الحالي ${fmtNum(A.consec)}` : 'لا غياب حالي')}</div>
    <h3 class="dr-h">الحضور أسبوعيًا</h3>${weekBars(A.weeks)}
    <h3 class="dr-h">سجل الأيام</h3>${A.days.length ? `<div class="dr-cal">${A.days.map(d => `<span class="${ST[d.status] || 'ok'}" title="${esc(d.status)}"><b>${fmtNum(+d.date.slice(8))}/${fmtNum(+d.date.slice(5, 7))}</b>${DAYS[dow(d.date)].replace('ال', '').slice(0, 3)}</span>`).join('')}</div>` : '<div class="pempty">لا أيام.</div>'}
    ${absList.length ? `<table class="ptab dr-t"><thead><tr><th style="width:28px">م</th><th>التاريخ</th><th>اليوم</th><th>الخدمة</th><th style="width:70px">الحالة</th><th style="width:70px">وقت الحضور</th></tr></thead><tbody>${absList.map((d, i) => `<tr class="${d.status === 'غائب' ? 'abs' : ''}"><td>${fmtNum(i + 1)}</td><td>${fmtGreg(d.date)}</td><td>${DAYS[dow(d.date)]}</td><td>${esc(d.label)}</td><td><span class="pst ${ST[d.status]}">${esc(d.status)}</span></td><td dir="ltr">${d.time || '—'}</td></tr>`).join('')}</tbody></table>` : ''}

    ${sec('3', 'الواجبات ونسبة أدائها')}
    <div class="dr-cards">${card('المرسلة', fmtNum(H.total))}${card('المسلّمة', fmtNum(H.done), H.completion == null ? '' : `إنجاز ${fmtNum(H.completion)}٪`, 'ok')}${card('سُلّمت متأخرة', fmtNum(H.late), '', 'warn')}${card('فائتة', fmtNum(H.missing), '', 'bad')}${card('متوسط الأداء', H.avg == null ? '—' : fmtNum(H.avg) + '٪', VERDICT(H.avg)[0])}</div>
    ${H.list.filter(x => x.graded).length ? `<h3 class="dr-h">أداء كل واجب مصحَّح</h3>${hbars(H.list.filter(x => x.graded).slice(-14).map(x => ({ label:x.title, pct:x.pct, note:x.subject })))}` : ''}
    ${H.total ? `<table class="ptab dr-t"><thead><tr><th style="width:28px">م</th><th>العنوان</th><th style="width:56px">المقرر</th><th style="width:62px">النوع</th><th style="width:74px">الاستحقاق</th><th style="width:84px">الحالة</th><th style="width:62px">الدرجة</th><th style="width:46px">النسبة</th></tr></thead><tbody>${H.list.map((x, i) => `<tr class="${x.overdue ? 'abs' : ''}"><td>${fmtNum(i + 1)}</td><td class="nm">${esc(x.title)}</td><td>${esc(x.subject)}</td><td>${esc(x.type)}</td><td>${x.due ? fmtShort(x.due) : '—'}</td>
      <td><span class="pst ${x.done ? (x.late ? 'warn' : 'ok') : x.overdue ? 'bad' : ''}">${x.done ? (x.graded ? 'مصحَّح' : x.late ? 'سُلّم متأخرًا' : 'سُلّم') : x.after ? 'سُلّم بعد الفترة' : x.overdue ? 'لم يُسلَّم' : 'لم يحن موعده'}</span></td><td dir="ltr">${x.score || '—'}</td><td>${x.pct == null ? '—' : fmtNum(x.pct) + '٪'}</td></tr>`).join('')}</tbody></table>` : '<div class="pempty">لم تُرسل واجبات في هذه الفترة.</div>'}

    ${sec('4', 'الاختبارات ونتائجها')}
    <div class="dr-cards">${card('الاختبارات', fmtNum(E.list.length))}${card('المحاكي', fmtNum(E.sims.length))}${card('متوسط النتائج', E.avg == null ? '—' : fmtNum(E.avg) + '٪', VERDICT(E.avg)[0])}${card('أعلى نتيجة', E.best == null ? '—' : fmtNum(E.best) + '٪', '', 'ok')}${card('آخر نتيجة', E.last == null ? '—' : fmtNum(E.last) + '٪')}${card('أسئلة التدريب', fmtNum(E.practice.answered), E.practice.pct == null ? '' : `دقة ${fmtNum(E.practice.pct)}٪`)}</div>
    <h3 class="dr-h">اتجاه النتائج</h3>${trendLine(E.trend)}
    ${E.list.length ? `<table class="ptab dr-t"><thead><tr><th style="width:28px">م</th><th>الاختبار</th><th style="width:56px">المقرر</th><th style="width:50px">الأسئلة</th><th style="width:50px">الصحيحة</th><th style="width:50px">الخاطئة</th><th style="width:50px">المتروكة</th><th style="width:46px">النسبة</th><th style="width:74px">التقدير</th></tr></thead><tbody>${E.list.map((x, i) => { const [v, vt] = VERDICT(x.pct); return `<tr><td>${fmtNum(i + 1)}</td><td class="nm">${esc(x.title)}</td><td>${esc(x.subject)}</td><td>${fmtNum(x.q?.total || 0)}</td><td>${x.q?.right == null ? '—' : fmtNum(x.q.right)}</td><td>${x.q?.wrong == null ? '—' : fmtNum(x.q.wrong)}</td><td>${x.q?.blank == null ? '—' : fmtNum(x.q.blank)}</td><td>${x.pct == null ? (x.done ? 'بانتظار التصحيح' : x.after ? 'بعد الفترة' : 'لم يُؤدَّ') : fmtNum(x.pct) + '٪'}</td><td>${x.pct == null ? '—' : `<span class="pst ${vt === 'info' ? 'ok' : vt}">${v}</span>`}</td></tr>`; }).join('')}</tbody></table>` : ''}
    ${E.sims.length ? `<table class="ptab dr-t"><thead><tr><th style="width:28px">م</th><th>محاكي الاختبار</th><th style="width:90px">التاريخ</th><th style="width:70px">الصحيحة</th><th style="width:56px">النسبة</th><th style="width:74px">التقدير</th></tr></thead><tbody>${E.sims.map((x, i) => { const [v, vt] = VERDICT(x.pct); return `<tr><td>${fmtNum(i + 1)}</td><td>${esc(x.focus || 'محاكٍ شامل')}</td><td>${fmtShort(x.date)}</td><td>${fmtNum(x.right)} / ${fmtNum(x.total)}</td><td>${fmtNum(x.pct)}٪</td><td><span class="pst ${vt === 'info' ? 'ok' : vt}">${v}</span></td></tr>`; }).join('')}</tbody></table>` : ''}

    ${sec('5', 'تحليل المهارات')}
    ${an.subjects.length ? `<div class="dr-sk">${an.subjects.map(s => `<div class="dr-skc"><h4>${esc(s.subject)} <b>${fmtNum(s.pct)}٪</b><small>${fmtNum(s.total)} إجابة</small></h4>${hbars(s.skills.filter(k => k.total).slice(0, 7).map(k => ({ label:k.category, pct:k.pct, note:k.ranked ? LEVEL[k.level][1] : 'بيانات قليلة' })))}</div>`).join('')}</div>` : '<div class="pempty">لا إجابات كافية لتحليل المهارات بعد.</div>'}

    ${sec('6', 'التوصيات')}
    <ul class="dr-tips">${r.summary.tips.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
  </div>`;
}

