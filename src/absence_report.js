/* تقرير الغياب المفصّل لكل متدرب (الخطوة CB، طلب المالك 2 ديسمبر)
   عرض فقط (لا يُحفظ): لكل اشتراك في باقة أو تسجيل في دفعة برنامج، أيام الغياب بتواريخها وأيام التأخر،
   بالحساب نفسه الذي يراه المتدرب وولي أمره (subStats ↔ sub_stats، enrollmentStats ↔ enr_stats):
   لا تُعد الجلسة الملغاة غيابًا ولا ما قبل بداية الاشتراك أو التسجيل، والمنتظر أول حضور خارج التقرير.
   والإشعار لولي الأمر نصّ موحّد (noticeText) يُرسل بواتساب من جهاز المسؤول أو إلى بوابة ولي الأمر، ويُطبع رسميًا. */
import { CENTER } from './catalog.js';
import { SECTIONS, planName, sectionOfGender, sessionsBetween, subStats } from './qudurat.js';
import { enrollmentStats, sessionDays } from './data2.js';
import { DAYS, dowOf, fmtShort, fmtNum, riyadhNow, toMin } from './utils.js';

/* بداية نص الإشعار: بها يُعرف ما أُرسل منه في صندوق ولي الأمر (sentNotice) */
export const NOTICE_HEAD = 'إشعار غياب';
export const NOTICE_ASK = 'نأمل منكم حث {ابنكم} على الالتزام بالحضور والانضباط بهدف الحصول على المستوى المطلوب من البرنامج.';
export const PORTAL_MAX = 600;   // حد نص الرسالة في admin_notify

const done = (date, end, n) => date < n.date || (date === n.date && toMin(n.hm) >= toMin(end));
/* تمييز العدد: يومًا واحدًا، يومين، 3–10 أيام، 11+ يومًا */
export const daysWord = n => n === 1 ? 'يومًا واحدًا' : n === 2 ? 'يومين' : n >= 3 && n <= 10 ? 'أيام' : 'يومًا';
const dayTxt = d => `${DAYS[dowOf(d)]} ${fmtShort(d)}`;

/* صفوف التقرير. f = { from, to, tests } (التاريخان اختياريان؛ tests يُظهر الحسابات التجريبية) */
export function absenceRows(D, f = {}, n = riyadhNow()){
  const hi = f.to && f.to < n.date ? f.to : n.date, out = [], thr = D.settings?.cert_threshold ?? 75;
  const ok = t => t && (f.tests || !t.is_test);
  for(const s of D.subscriptions || []){
    if(s.status === 'cancelled' || !s.start_date) continue;
    const t = (D.trainees || []).find(x => x.id === s.trainee_id); if(!ok(t)) continue;
    const st = subStats(D, s, n), track = s.track_from && s.track_from > s.start_date ? s.track_from : s.start_date;
    const lo = f.from && f.from > track ? f.from : track, top = st.end && st.end < hi ? st.end : hi;
    const has = d => st.att.some(a => a.att_date === d);
    const ses = lo <= top ? sessionsBetween(D, s.section, lo, top).filter(x => done(x.date, x.end, n) || has(x.date)) : [];
    out.push({ key:'s:' + s.id, kind:'pkg', t, label:planName(st.plan), section:s.section,
      absent: ses.filter(x => !has(x.date)).map(x => ({ date:x.date, start:x.start, end:x.end })),
      late: st.att.filter(a => a.status === 'متأخر' && a.att_date >= lo && a.att_date <= top).map(a => ({ date:a.att_date, time:String(a.time || '').slice(0, 5) })),
      prior: !f.from || f.from <= s.start_date ? st.priorAbsences || 0 : 0,
      held:st.held, attended:st.attended, rate:st.rate, threshold:thr });
  }
  for(const e of D.enrollments || []){
    if(e.status === 'ملغى') continue;
    const c = (D.cohorts || []).find(x => x.id === e.cohort_id), p = c && (D.programs || []).find(x => x.id === c.program_id);
    const t = (D.trainees || []).find(x => x.id === e.trainee_id); if(!c || !p || !ok(t)) continue;
    const es = enrollmentStats(D, e, c), from = e.created_at.slice(0, 10), att = (D.attendance || []).filter(a => a.enrollment_id === e.id);
    const cut = c.archived_at && !c.archived_auto && c.archived_at.slice(0, 10) < c.end_date ? c.archived_at.slice(0, 10) : c.end_date;
    const lo = f.from && f.from > from ? f.from : from, top = cut < hi ? cut : hi, et = String(c.end_time).slice(0, 5), stt = String(c.start_time).slice(0, 5);
    const has = d => att.some(a => a.att_date === d);
    const days = sessionDays(c).filter(d => d >= lo && d <= top && (done(d, et, n) || has(d)));
    out.push({ key:'e:' + e.id, kind:'program', t, label:`${p.name} · الدفعة ${fmtNum(c.number)}`, section:sectionOfGender(t.gender),
      absent: days.filter(d => !has(d)).map(d => ({ date:d, start:stt, end:et })),
      late: att.filter(a => a.status === 'متأخر' && a.att_date >= lo && a.att_date <= top).map(a => ({ date:a.att_date, time:String(a.time || '').slice(0, 5) })),
      prior:0, held:es.held, attended:es.attended, rate:es.rate, threshold:thr });
  }
  return out.map(r => ({ ...r, days: r.absent.length + r.prior, last: r.absent.length ? r.absent[r.absent.length - 1].date : null }));
}

/* آخر إشعار غياب أُرسل إلى بوابة ولي أمر المتدرب، ووقت اطّلاعه عليه */
export const sentNotice = (D, traineeId) => (D.notifications || [])
  .filter(x => x.to === 'guardian' && x.trainee_id === traineeId && x.sender === 'admin' && String(x.text || '').startsWith(NOTICE_HEAD))
  .sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;
export const guardianLinked = (D, traineeId) => (D.guardian_links || []).some(l => l.status === 'verified' && l.trainee_id === traineeId);

/* نص الإشعار لولي الأمر. max يقصّر قائمة التواريخ لتناسب حد رسالة البوابة */
export function noticeText(r, { from, to, max } = {}){
  const girl = r.t.gender === 'أنثى', son = girl ? 'ابنتكم' : 'ابنكم';
  const span = from || to ? ` خلال الفترة${from ? ` من ${fmtShort(from)}` : ''}${to ? ` إلى ${fmtShort(to)}` : ''}` : '';
  const head = `${NOTICE_HEAD} من ${CENTER.name}\nالسلام عليكم ورحمة الله وبركاته\nولي أمر ${girl ? 'المتدربة' : 'المتدرب'}: ${r.t.full_name}\n`
    + `نفيدكم بغياب ${son} عن ${r.label} (${fmtNum(r.days)}) ${daysWord(r.days)}${span}`;
  const prior = r.prior ? `\nمنها (${fmtNum(r.prior)}) ${daysWord(r.prior)} مسجّلة في كشوف المركز قبل بدء المتابعة الإلكترونية.` : '';
  const tail = `\n${NOTICE_ASK.replace('{ابنكم}', son)}\nللاستفسار عبر واتساب المركز: ${CENTER.whatsappLink}`;
  const list = r.absent.map(a => `- ${dayTxt(a.date)}`);
  const build = k => `${head}${r.absent.length ? '، وهي:\n' + list.slice(0, k).join('\n') + (k < list.length ? `\n- و(${fmtNum(list.length - k)}) أيام أخرى مفصّلة في الإشعار المطبوع لدى المركز` : '') : '.'}${prior}${tail}`;
  if(!max) return build(list.length);
  for(let k = list.length; k >= 0; k--){ const s = build(k); if(s.length <= max) return s; }
  return build(0).slice(0, max);
}
export const sectionTxt = k => SECTIONS[k] || '';
