// الخطوة CT: watched (مشاهدة التسجيل 90٪) وattempted (اختبار مصحَّح في باقة مرخّصة) وcompleted (إفادة في دفعة مرخّصة)
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
import { watchStep, watchNeed, WATCH_PCT } from '../src/live_attendance.js';
import { buildStatement, VERB_IRI } from '../src/xapi_logic.js';
const { server, origin: U } = serveDist();
const { ok, failed } = reporter();

// المنطق
const now = Date.parse('2026-12-12T10:00:00Z');
ok(WATCH_PCT === 90 && watchNeed(1200) === 1080, 'حد المشاهدة 90٪');
ok(watchStep(null, 5000, 1200, now) === 90, 'أول تحديث لا يتجاوز 90 ثانية');
ok(watchStep({ seconds:90, updated_at:new Date(now - 25 * 60000).toISOString() }, 1150, 1200, now) === 1150, 'بعد 25 دقيقة يُقبل 1150');
ok(watchStep({ seconds:1150, updated_at:new Date(now).toISOString() }, 100, 1200, now) === 1150, 'لا ينقص');
ok(watchStep({ seconds:1150, updated_at:new Date(now - 3600e3).toISOString() }, 9999, 1200, now) === 1200, 'لا يتجاوز المدة');
const cfg = { futurex:{ platform:'SAMA-001' }, lms_url:'https://smaalgodrat.com' };
const tr = { national_id:'1234567890', full_name:'سالم', phone:'0551234567', email:'s@x.sa', nationality:'السعودية', birth_date:'2000-01-01' };
const prog = { code:'p25212', name:'برنامج', description:'وصف', hours:30, instructor:{ name:'عادل', email:'a@x.sa' } };
const w = buildStatement({ id:'r1', verb:'watched', ref_kind:'program', trainee:tr, object:prog, lecture:{ id:'L1', title:'محاضرة', seconds:1100, total:1200 }, module:{ key:'كمي' } }, cfg).statement;
ok(w.verb.id === VERB_IRI.watched && w.object.id === 'https://smaalgodrat.com/course/p25212/module/QNT/video/L1' && w.result.duration === 'PT0H18M20S' && w.result.completion && w.context.contextActivities.parent[0].id.endsWith('/course/p25212'), 'عبارة watched');
const pl = { code:'PLAN1', name:'باقة', description:'وصف', hours:30, instructor:{ name:'عادل', email:'a@x.sa' } };
const q = buildStatement({ id:'r2', verb:'attempted', ref_kind:'plan', trainee:tr, object:pl, result:{ assignment_id:'A1', title:'اختبار', score:8, max_score:10, started_at:'2026-12-12T10:00:00Z', submitted_at:'2026-12-12T10:12:30Z', attempt_no:2 }, module:{ key:'كمي' } }, cfg).statement;
ok(q.verb.id === VERB_IRI.attempted && q.object.id.endsWith('/course/plan-PLAN1/module/QNT/quiz/A1') && q.object.definition.type === 'http://id.tincanapi.com/activitytype/unit-test' && q.result.score.scaled === 0.8 && q.result.score.min === 5 && q.result.success && q.result.duration === 'PT0H12M30S' && q.context.extensions['http://id.tincanapi.com/extension/attempt-id'] === 2, 'عبارة attempted');
const c = buildStatement({ id:'r3', verb:'completed', ref_kind:'program', trainee:tr, object:prog, completion:{ rate:82 } }, cfg).statement;
ok(c.verb.id === VERB_IRI.completed && c.object.id.endsWith('/course/p25212') && c.result.success && c.result.completion && !c.context.extensions, 'عبارة completed');

// الواجهة
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const text = async s => ((await p.textContent(s).catch(() => '')) || '').trim();
await p.goto(U); await p.waitForTimeout(700);
const setup = await p.evaluate(() => { const S = window.__SAMA__.LocalStore, D = S.data, t = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10), iso = new Date().toISOString();
  const te = D.teachers.find(x => x.active !== false); const c = D.cohorts.find(x => !x.archived_at && D.enrollments.some(e => e.cohort_id === x.id && e.status !== 'ملغى'));
  const pr = D.programs.find(x => x.id === c.program_id); pr.elearning_licensed = true; c.teacher_id = te.id;
  const e = D.enrollments.find(x => x.cohort_id === c.id && x.status !== 'ملغى'), trn = D.trainees.find(x => x.id === e.trainee_id); trn.is_test = false;
  // تسجيل محاضرة منتهية للدفعة (جزءان 10 دقائق)
  const lid = 'lec-ct-1'; D.lectures = D.lectures || []; D.lectures.push({ id:lid, teacher_id:te.id, section:'all', cohort_id:c.id, title:'محاضرة مسجلة للدفعة', starts_at:new Date(Date.now() - 3 * 3600e3).toISOString(), minutes:60, youtube_id:'', recording:true, status:'ended', live_started_at:new Date(Date.now() - 3 * 3600e3).toISOString(), live_ended_at:new Date(Date.now() - 2 * 3600e3).toISOString() });
  D.lecture_parts = D.lecture_parts || []; D.lecture_parts.push({ lecture_id:lid, idx:0, path:lid + '/0.webm', seconds:600 }, { lecture_id:lid, idx:1, path:lid + '/1.webm', seconds:600 });
  // إفادة في الدفعة المرخّصة
  D.certificates = D.certificates || []; D.certificates.push({ id:'cert-ct-1', serial:'CT-1', enrollment_id:e.id, cohort_id:c.id, program_id:pr.id, trainee_id:trn.id, rate:82, issued_at:iso, revoked:false });
  // اختبار مصحَّح في باقة مرخّصة
  const sub = D.subscriptions.find(x => ['pending', 'active'].includes(x.status) && (x.subjects || []).length && !D.trainees.find(y => y.id === x.trainee_id)?.is_test);
  const plan = D.plans.find(x => x.id === sub.plan_id); plan.elearning_licensed = true;
  const ta = D.teachers.find(x => x.section === sub.section) || te;
  D.assignments = D.assignments || []; D.assignments.push({ id:'as-ct-1', teacher_id:ta.id, section:sub.section, subject:sub.subjects[0], title:'اختبار الأحداث', publish_date:t, due_date:t, kind:'quiz', quiz:[{}, {}], max_score:10 });
  D.submissions = D.submissions || []; D.submissions.push({ id:'sb-ct-1', assignment_id:'as-ct-1', trainee_id:sub.trainee_id, status:'graded', score:8, started_at:new Date(Date.now() - 600e3).toISOString(), submitted_at:iso, graded_at:iso, attempt_no:1 });
  S.save();
  return { te:te.phone, tr:trn.phone, trName:trn.full_name, lid, prog:pr.name }; });

// المتدرب: تقدّم المشاهدة من بوابته (↔ student_watch_progress)
await p.goto(U + 'student/'); await p.waitForTimeout(700);
if (await p.$('#logoutBtn:not([hidden])')) { await p.click('#logoutBtn'); await p.waitForTimeout(400); }
await p.fill('#pl-phone', setup.tr); await p.click('#plB'); await p.waitForTimeout(300); await p.fill('#pl-code', '1234'); await p.click('#plB'); await p.waitForTimeout(900);
await p.goto(U); await p.waitForFunction(() => window.__SAMA__ && window.__SAMA__.LocalStore, null, { timeout:15000 });   // جلسة البوابة مشتركة في الأصل نفسه
const w1 = await p.evaluate(id => window.__SAMA__.LocalStore.watchProgress(id, 5000), setup.lid);
ok(w1.seconds === 90 && w1.total === 1200 && !w1.watched, 'أول تحديث محدود بـ90 ثانية');
const w2 = await p.evaluate(id => { const D = window.__SAMA__.LocalStore.data; D.recording_views.find(v => v.lecture_id === id).updated_at = new Date(Date.now() - 25 * 60000).toISOString(); window.__SAMA__.LocalStore.save(); return window.__SAMA__.LocalStore.watchProgress(id, 1100); }, setup.lid);
ok(w2.seconds === 1100 && w2.watched, '1100 من 1200 = مُشاهَد');
const notMine = await p.evaluate(() => window.__SAMA__.LocalStore.watchProgress('no-such-lecture', 10).then(() => 'ok', e => e.message));
ok(/غير مصرح/.test(notMine), 'محاضرة خارج النطاق مرفوضة');

// المدرب: عمود «مشاهدة التسجيل» في الكشف
await p.goto(U + 'teacher/'); await p.waitForTimeout(700);
if (await p.$('#logoutBtn:not([hidden])')) { await p.click('#logoutBtn'); await p.waitForTimeout(400); }
await p.fill('#pl-phone', setup.te); await p.click('#plB'); await p.waitForTimeout(300); await p.fill('#pl-code', '1234'); await p.click('#plB'); await p.waitForTimeout(900);
await p.click('[data-tt="live"]'); await p.waitForSelector(`[data-lvatt="${setup.lid}"]`);
await p.click(`[data-lvatt="${setup.lid}"]`); await p.waitForSelector('[data-lvattbox]');
const wbox = await p.$$eval('[data-lvwatch]', els => els.map(e => e.textContent.trim()).join(' '));
ok(/مشاهدة التسجيل/.test(await text('[data-lvattbox]')) && /(92|٩٢)٪/.test(wbox), 'عمود مشاهدة التسجيل في كشف المدرب' + (/(92|٩٢)/.test(wbox) ? '' : ': ' + wbox));

// الإدارة: الأحداث الثلاثة في الطابور
await p.goto(U + 'admin/#admin-futurex'); await p.waitForTimeout(500);
if (await p.$('[name=p]')) { await p.fill('[name=p]', '1234'); await p.click('#lf button'); await p.waitForTimeout(1200); }
await p.waitForSelector('[data-fxmode]');
const tb = await text('#main table');
ok(/watched/.test(tb) && tb.includes('محاضرة مسجلة للدفعة'), 'watched في الطابور');
ok(/attempted/.test(tb) && tb.includes('اختبار الأحداث'), 'attempted في الطابور بالنتيجة');
ok(/completed/.test(tb) && /(82|٨٢)٪/.test(tb), 'completed في الطابور بنسبة الحضور');
ok(!errs.length, 'لا أخطاء في الصفحات' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close();
if (failed()) process.exit(1);
console.log('PASS xapi_events');
