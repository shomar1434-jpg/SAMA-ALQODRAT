// الخطوة CR: سجل حضور البث، والحضور من البث للبرامج المرخّصة إلكترونيًا، وجدولة محاضرات الدفعات، وكشف حضور البث للمدرب، وحدث attended
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
import { logPresence, attendedSeconds, attendanceSheet, cohortLectures, creditNeeded, needSeconds, durTxt, PRESENCE_GAP_S, liveMinPct } from '../src/live_attendance.js';
import { buildAttended, isoSeconds } from '../src/xapi_logic.js';
const { server, origin: U } = serveDist();
const { ok, failed } = reporter();

// المنطق
const at = m => new Date(Date.UTC(2026, 11, 11, 13, 0) + m * 60000).toISOString();
const S = [];
for (let i = 0; i <= 35; i++) logPresence(S, 'L', 'a', at(i));
ok(S.filter(x => x.trainee_id === 'a').length === 1 && attendedSeconds(S, 'L', 'a') === 35 * 60, 'النبضات المتصلة فترة واحدة بمدتها');
logPresence(S, 'L', 'b', at(0)); logPresence(S, 'L', 'b', at(1)); logPresence(S, 'L', 'b', at(1 + (PRESENCE_GAP_S + 30) / 60)); logPresence(S, 'L', 'b', at(3.5));
ok(S.filter(x => x.trainee_id === 'b').length === 2, 'انقطاع أطول من المهلة يبدأ فترة جديدة');
logPresence(S, 'L', 'a', at(20));
ok(attendedSeconds(S, 'L', 'a') === 35 * 60, 'نبضة متأخرة الوصول لا تُنقص المدة');
const lec = { id:'L', minutes:60, title:'جلسة' };
ok(needSeconds(lec) === 2700 && liveMinPct({ cert_threshold: 80 }) === 80 && liveMinPct({}) === 75 && needSeconds(lec, 50) === 1800 && creditNeeded(lec, 2100, 50) && !creditNeeded(lec, 1700, 50) && !creditNeeded({ ...lec, test_only:true }, 3600, 50), 'نسبة الاحتساب، والبث التجريبي لا يُحتسب');
const sheet = attendanceSheet(S, lec, [{ id:'a', full_name:'أحمد' }, { id:'b', full_name:'بدر' }, { id:'c', full_name:'جابر' }], ['a', 'b', 'c'], 50);
ok(sheet.length === 3 && sheet.find(r => r.trainee_id === 'a').credited && !sheet.find(r => r.trainee_id === 'b').credited && sheet.find(r => r.trainee_id === 'c').segments === 0, 'الكشف: الحاضر، والمتقطع دون النسبة، والغائب');
ok(durTxt(2100) === '35 د' && durTxt(3900) === '1 س 5 د' && isoSeconds(2105) === 'PT0H35M05S', 'صيغ المدة');
const D0 = { programs:[{ id:'p', name:'برنامج', elearning_licensed:true }, { id:'q', name:'حضوري' }], lectures:[],
  cohorts:[{ id:'c1', program_id:'p', number:3, teacher_id:'t', start_date:'2026-12-11', end_date:'2026-12-31', days:[0, 1, 2, 3, 4, 5, 6], start_time:'16:00', end_time:'17:30' },
    { id:'c2', program_id:'q', number:1, teacher_id:'t', start_date:'2026-12-11', end_date:'2026-12-31', days:[0, 1, 2, 3, 4, 5, 6], start_time:'16:00', end_time:'17:00' },
    { id:'c3', program_id:'p', number:4, teacher_id:null, start_date:'2026-12-11', end_date:'2026-12-31', days:[0, 1, 2, 3, 4, 5, 6] }] };
let C = cohortLectures(D0, '2026-12-11', 8);
ok(C.add.length === 8 && C.add.every(l => l.cohort_id === 'c1' && l.minutes === 90 && l.teacher_id === 't' && l.pkg_key.startsWith('coh:c1:')) && C.add[0].starts_at === '2026-12-11T13:00:00.000Z', 'جدولة الدفعة المرخّصة ذات المدرب فقط، بموعدها ومدتها');
D0.lectures = C.add.map((l, i) => ({ id:'x' + i, ...l })); D0.cohorts[0].days = [];
C = cohortLectures(D0, '2026-12-11', 8);
ok(!C.add.length && C.update.length === 8 && C.update.every(u => u.status === 'cancelled'), 'حذف أيام الدفعة يلغي محاضراتها غير المبدوءة');
const row = { id:'7c9e6679-7425-40de-944b-e07fc1f90ae7', verb:'attended', ref_kind:'program', occurred_at:at(60), lecture:{ id:'L1', title:'جلسة اليوم', minutes:60, seconds:2105 }, module:{ key:'C1' },
  trainee:{ national_id:'1234567890', full_name:'سالم', phone:'0551234567', email:'s@x.sa', nationality:'السعودية', birth_date:'2000-01-01' },
  object:{ code:'p25212', name:'برنامج', description:'وصف', hours:30, instructor:{ name:'عادل', email:'a@x.sa' } } };
const st = buildAttended(row, { futurex:{ platform:'SAMA-001' }, lms_url:'https://smaalgodrat.com' }).statement;
ok(st.verb.id === 'http://adlnet.gov/expapi/verbs/attended' && st.object.id === 'https://smaalgodrat.com/course/p25212/module/C1/virtual-classroom/L1' && st.object.definition.type.includes('virtual-classroom')
  && st.result.duration === 'PT0H35M05S' && st.context.contextActivities.parent[0].id === 'https://smaalgodrat.com/course/p25212', 'عبارة attended: الفصل الافتراضي تحت الوحدة والمقرر، والمدة الفعلية');

// الواجهة: محاضرات الدفعة المرخّصة تُجدول في قاعة مدربها، والحضور من البث يُحتسب، والكشف للمدرب، والحدث في الطابور
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const text = async s => ((await p.textContent(s).catch(() => '')) || '').trim();
await p.goto(U); await p.waitForTimeout(700);
const setup = await p.evaluate(() => { const S = window.__SAMA__.LocalStore, D = S.data, t = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const te = D.teachers.find(x => x.active !== false); const c = D.cohorts.find(x => !x.archived_at && D.enrollments.some(e => e.cohort_id === x.id && e.status !== 'ملغى'));
  const pr = D.programs.find(x => x.id === c.program_id); pr.elearning_licensed = true; c.teacher_id = te.id; c.days = [0, 1, 2, 3, 4, 5, 6]; if(c.start_date > t) c.start_date = t; if(c.end_date < t) c.end_date = t;
  const now = new Date(Date.now() + 3 * 3600e3), hh = String(now.getUTCHours()).padStart(2, '0'); c.start_time = hh + ':00'; c.end_time = String((now.getUTCHours() + 1) % 24).padStart(2, '0') + ':00';
  if(c.end_time <= c.start_time){ c.start_time = '22:00'; c.end_time = '23:00'; }
  S.ensureLectures(); const l = D.lectures.find(x => x.pkg_key === `coh:${c.id}:${t}`);
  const e = D.enrollments.find(x => x.cohort_id === c.id && x.status !== 'ملغى'); const tr = D.trainees.find(x => x.id === e.trainee_id);
  l.live_started_at = new Date(Date.now() - 58 * 60000).toISOString(); D.live_attendance = D.live_attendance || []; D.settings = { ...(D.settings || {}), cert_threshold: 75 };
  D.attendance = D.attendance.filter(a => !(a.enrollment_id === e.id && a.att_date === t));   // البيانات التجريبية قد تضم حضور اليوم حسب الساعة؛ نبدأ بلا حضور
  const base = Date.now() - 56 * 60000, cnt = () => D.attendance.filter(a => a.enrollment_id === e.id && a.att_date === t).length, had = cnt();
  // 40 دقيقة (دون 75٪ من 60) لا تُحتسب، ثم 10 دقائق أخرى بعد انقطاع: 50 دقيقة تبلغ حد الاجتياز الموحّد
  D.live_attendance.push({ id:1, lecture_id:l.id, trainee_id:tr.id, joined_at:new Date(base).toISOString(), left_at:new Date(base + 40 * 60000).toISOString() });
  S._liveCredit(l, tr.id); const short = cnt();
  D.live_attendance.push({ id:2, lecture_id:l.id, trainee_id:tr.id, joined_at:new Date(base + 42 * 60000).toISOString(), left_at:new Date(base + 52 * 60000).toISOString() });
  S._liveCredit(l, tr.id); const after = cnt(); S._liveCredit(l, tr.id); const again = cnt(); S.save();
  return { te:te.phone, lec:l.id, lecTitle:l.title, minutes:l.minutes, tr:tr.full_name, below:short === had && had === 0, credited:after === 1, once:again === 1 }; });
ok(!!setup.lec && setup.lecTitle.includes('الدفعة'), 'محاضرة اليوم مجدولة تلقائيًا لدفعة البرنامج المرخّص');
ok(setup.below, '40 دقيقة من 60 (دون حد الاجتياز 75٪) لا تُحتسب حضورًا');
ok(setup.credited && setup.once, 'بلوغ 75٪ يسجّل حضور اليوم مرة واحدة');
// المدرب يرى الكشف
await p.goto(U + 'teacher/'); await p.waitForTimeout(700);
if (await p.$('#logoutBtn:not([hidden])')) { await p.click('#logoutBtn'); await p.waitForTimeout(400); }
await p.fill('#pl-phone', setup.te); await p.click('#plB'); await p.waitForTimeout(300); await p.fill('#pl-code', '1234'); await p.click('#plB'); await p.waitForTimeout(900);
await p.click('[data-tt="live"]'); await p.waitForSelector(`[data-lvatt="${setup.lec}"]`);
await p.click(`[data-lvatt="${setup.lec}"]`); await p.waitForSelector('[data-lvattbox]');
const box = await text('[data-lvattbox]');
ok(box.includes(setup.tr) && /(50|٥٠) د/.test(box) && /(75|٧٥)٪/.test(box) && /بلغ (1|١)/.test(box), 'كشف حضور البث: الاسم والمدة ومن بلغ النسبة');
ok(!(await p.$eval('[data-lvattbox]', el => /[12]\d{9}|05\d{8}/.test(el.textContent))), 'الكشف بلا هوية ولا جوال');
// الطابور
await p.goto(U + 'admin/#admin-futurex'); await p.waitForTimeout(500);
if (await p.$('[name=p]')) { await p.fill('[name=p]', '1234'); await p.click('#lf button'); await p.waitForTimeout(1200); }
await p.waitForSelector('[data-fxmode]');
ok(/attended/.test(await text('#main table')) && (await text('#main table')).includes(setup.lecTitle), 'حدث attended في الطابور باسم المحاضرة');
ok(!errs.length, 'لا أخطاء في الصفحات' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close();
if (failed()) process.exit(1);
console.log('PASS live_attendance');
