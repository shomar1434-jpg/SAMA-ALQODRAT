// الخطوة CS (حادثة 7 ديسمبر): التحديث الحي ببث خاص من القاعدة بدل postgres_changes،
// وبدء الاختبار يعرض الأسئلة من رد البدء نفسه دون إعادة تحميل البوابة كاملة (portal_data)
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
import { watchData } from '../src/data_sync.js';
import { applyQuizBegin } from '../src/learning_logic.js';
const { ok, failed } = reporter();
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 1) watchData: قناة خاصة ببث «rev» لا postgres_changes
{ let name, cfg, kind, filt, onMsg; const calls = [];
  const target = new EventTarget(), doc = new EventTarget(); doc.hidden = false;
  const channel = { on(k, f, cb) { kind = k; filt = f; onMsg = cb; return this; }, subscribe() { return this; } };
  const store = { mode: 'cloud', sb: { channel: (n, c) => { name = n; cfg = c; return channel; }, removeChannel() {},
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { version: 1, tables: { plans: 1 } } }) }) }) }) } };
  const stop = watchData(store, x => calls.push(x), { target, doc, pollMs: 100000 });
  await sleep(5);
  ok(name === 'app-data-revision' && cfg?.config?.private === true, 'قناة الإصدار خاصة (لا يرسل إليها أحد من المتصفح)');
  ok(kind === 'broadcast' && filt?.event === 'rev', 'الاستماع لبث المشغّل، لا لـ postgres_changes');
  onMsg({ payload: { version: 2, tables: { plans: 1, sub_attendance: 2 } } });
  ok(JSON.stringify(calls[0]) === '["sub_attendance"]', 'رسالة البث تحمل الجداول المتغيّرة');
  onMsg({ payload: { version: 2, tables: { plans: 2 } } });
  ok(calls.length === 1, 'الرقم نفسه لا يعيد التحميل (رسائل المعاملة الواحدة)');
  onMsg({ payload: { version: 1 } });
  ok(calls.length === 1, 'رقم أقدم يُتجاهل');
  stop(); }

// 2) دمج رد البدء في بيانات البوابة
{ const D = { assignments: [{ id: 'A', kind: 'quiz', quiz: null, quiz_count: 2 }], submissions: [{ assignment_id: 'B', trainee_id: 'T' }] };
  ok(!applyQuizBegin(D, 'T', 'A', { status: 'graded', again: true }), 'رد بلا أسئلة (مسلَّم) = إعادة تحميل البوابة');
  ok(!applyQuizBegin(D, 'T', 'A', null), 'فشل البدء = إعادة تحميل البوابة');
  const r = { status: 'draft', quiz: [{ id: 'q1', text: 'س', options: ['a', 'b'] }, { id: 'q2', text: 'ص', options: ['a', 'b'] }],
    submission: { id: 'S', status: 'draft', started_at: '2026-12-07T10:00:00Z', deadline: '2026-12-07T10:04:00Z', answers: {} } };
  ok(applyQuizBegin(D, 'T', 'A', r) && D.assignments[0].quiz.length === 2 && D.submissions.length === 2
     && D.submissions.find(x => x.assignment_id === 'A').trainee_id === 'T', 'الأسئلة والمسودة تُدمجان في البيانات الحالية');
  applyQuizBegin(D, 'T', 'A', r);
  ok(D.submissions.filter(x => x.assignment_id === 'A').length === 1, 'لا تكرار للتسليم عند إعادة الضغط'); }

// 3) الترحيلات
const mig = readFileSync(new URL('../supabase/migrations/20261207100000_realtime_broadcast.sql', import.meta.url), 'utf8');
ok(/realtime\.send/.test(mig) && /drop table public\.app_data_revision/.test(mig) && /drop table public\.live_events/.test(mig), 'البث من المشغّل، والجدولان خارج منشور WAL');
ok(/for select to anon, authenticated/.test(mig) && !/for (insert|all)/.test(mig), 'قراءة القنوات بسياسة، ولا سياسة إرسال');
const qb = readFileSync(new URL('../supabase/migrations/20261207200000_quiz_begin.sql', import.meta.url), 'utf8');
ok(/q - 'correct' - 'explanation'/.test(qb) && /quiz_access\(/.test(qb), 'رد البدء بلا مفاتيح وبتحقق المتدرب');
const cloud = readFileSync(new URL('../src/data2.js', import.meta.url), 'utf8');
ok(!/postgres_changes/.test(cloud) && /channel\('live:'\+id, \{config:\{private:true\}\}\)/.test(cloud), 'قاعة البث على قناة خاصة ببث المشغّل');

// beginQuiz السحابية من المصدر نفسه (data2.js لا يُستورد في Node لأصوله)
{ const body = cloud.match(/async beginQuiz\(f\)(\{ const r=await this\.sb\.rpc\('student_quiz_begin'.*?\}),/)[1];
  const run = async code => { const calls = []; const st = { sb: { rpc: async n => { calls.push(n); return { error: code ? { code } : null, data: { status: 'draft' } }; } },
      startQuiz: async () => { calls.push('startQuiz'); return { status: 'draft' }; }, _e: r => { if (r.error) throw new Error('x'); return r.data; } };
    let err = false; try { await Function('return async function(f)' + body)().call(st, {}); } catch (_) { err = true; } return { calls: calls.join(), err }; };
  const a = await run('PGRST202'), b2 = await run('P0001'), c = await run(null);
  ok(a.calls === 'student_quiz_begin,startQuiz' && !a.err, 'قبل تطبيق الترحيل يبدأ الاختبار بالدالة السابقة');
  ok(b2.err && b2.calls === 'student_quiz_begin' && !c.err && c.calls === 'student_quiz_begin', 'أي خطأ آخر يظهر ولا يكرر البدء'); }

// 4) في البوابة: «ابدأ» يعرض الأسئلة دون طلب بيانات البوابة كاملة
const { server, origin: U } = serveDist();
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const data = () => p.evaluate(() => JSON.parse(localStorage.getItem('sama_qudrat_v4')));
const login = async (role, phone) => { await p.goto(U + role + '/'); await p.waitForTimeout(700);
  if (await p.$('#logoutBtn:not([hidden])')) { await p.click('#logoutBtn'); await p.waitForTimeout(400); }
  await p.fill('#pl-phone', phone); await p.click('#plB'); await p.waitForTimeout(300); await p.fill('#pl-code', '1234'); await p.click('#plB'); await p.waitForTimeout(900); };
const tab = async (attr, k) => { await p.click(`[${attr}="${k}"]`); await p.waitForTimeout(500); };
await p.goto(U); await p.waitForTimeout(800);
let D = await data();
const T = D.teachers.find(t => t.section === 'boys' && t.subjects.includes('كمي'));
const sub = D.subscriptions.find(s => ['pending', 'active'].includes(s.status) && s.section === 'boys' && s.subjects.includes('كمي') && D.trainees.filter(t => t.phone === D.trainees.find(x => x.id === s.trainee_id).phone).length === 1);
const st = D.trainees.find(t => t.id === sub.trainee_id);
await login('teacher', T.phone); await tab('data-tt', 'hw');
await p.click('#hwAdd'); await p.waitForTimeout(300); await p.fill('#hf-t', 'اختبار البدء السريع'); await p.check('#hf [name=kind][value=quiz]'); await p.waitForTimeout(200); await p.fill('#hf-n', '3'); await p.click('#hfS'); await p.waitForTimeout(900);
D = await data(); const q = D.assignments.find(a => a.title === 'اختبار البدء السريع');
ok(!!q, 'المدرب نشر الاختبار');
await login('student', st.phone); await tab('data-st', 'hw');
await p.evaluate(() => { const S = window.__SAMA_PORTAL__.Store; window.__pd = 0; const f = S.portalData.bind(S); S.portalData = (...a) => { window.__pd++; return f(...a); }; });
await p.click(`[data-qs="${q.id}"]`); await p.click('#qsGo'); await p.waitForSelector(`.hw-quiz[data-qz="${q.id}"]`);
ok(await p.evaluate(() => window.__pd) === 0, 'الأسئلة تظهر من رد البدء دون إعادة تحميل البوابة');
ok((await p.$$(`.hw-quiz[data-qz="${q.id}"] fieldset.q`)).length === q.quiz.length, 'كل الأسئلة معروضة');
const html = await p.content();
ok(!q.quiz.some(x => x.explanation && html.includes(x.explanation)), 'لا تفسير ولا مفتاح في الصفحة قبل التسليم');
await p.check(`.hw-quiz[data-qz="${q.id}"] input[type=radio][data-q="${q.quiz[0].id}"][value="${q.quiz[0].correct}"]`); await p.waitForTimeout(800);
D = await data(); const sb = D.submissions.find(s => s.assignment_id === q.id && s.trainee_id === st.id);
ok(sb?.status === 'draft' && sb.answers?.[q.quiz[0].id] === q.quiz[0].correct, 'الإجابة تُحفظ كالمعتاد بعد البدء السريع');
await p.click(`.hw-quiz[data-qz="${q.id}"] button.pri`); await p.waitForTimeout(400);
if (await p.$(`.hw-quiz[data-qz="${q.id}"]`)) { await p.click(`.hw-quiz[data-qz="${q.id}"] button.pri`); }
await p.waitForTimeout(1200);
D = await data();
ok(D.submissions.find(s => s.assignment_id === q.id && s.trainee_id === st.id)?.status === 'graded', 'التسليم والتصحيح كالمعتاد');
ok(!errs.length, 'لا أخطاء في الصفحات' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close();

if (failed()) { console.error(`\n${failed()} FAIL`); process.exit(1); }
console.log('\nrealtime_light OK');
