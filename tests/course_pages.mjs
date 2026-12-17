// الخطوة CW: صفحات المقررات — المحتوى والإتمام والنقاش والبلاغات، وتقدم ولي الأمر، وأحداث FutureX (experienced/commented)
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
import { checkItem, checkUnit, ytOf, subjectKey, cohortKey, keyParts, unitVisible, checkFile } from '../src/course_logic.js';
import { buildStatement, VERB_IRI } from '../src/xapi_logic.js';
const { server, origin: U } = serveDist();
const { ok, failed } = reporter();

// المنطق
ok(subjectKey('boys', 'كمي') === 'boys:كمي' && keyParts('boys:كمي').subject === 'كمي' && keyParts(cohortKey('x-1')).cohort_id === 'x-1', 'مفاتيح المقررات');
ok(ytOf('https://youtu.be/abcdefghijk') === 'abcdefghijk' && ytOf('https://www.youtube.com/watch?v=abcdefghijk&t=3') === 'abcdefghijk' && ytOf('https://x.sa/v') === null, 'روابط يوتيوب');
const thr = (f) => { try { f(); return ''; } catch(e){ return e.message; } };
ok(/3 إلى 120/.test(thr(() => checkUnit({ title:'و' }))), 'عنوان الوحدة');
ok(/https/.test(thr(() => checkItem({ kind:'link', title:'رابط مفيد', url:'http://x.sa' }))) && checkItem({ kind:'link', title:'رابط مفيد', url:'https://x.sa' }).url === 'https://x.sa', 'الرابط https فقط');
ok(/أرفق/.test(thr(() => checkItem({ kind:'file', title:'ملف الوحدة' }))) && /نص الدرس/.test(thr(() => checkItem({ kind:'text', title:'درس أول', body:'' }))), 'العناصر الإلزامية');
ok(/غير مدعوم/.test(thr(() => checkFile({ type:'application/zip', size:10 }))) && /ميغابايت/.test(thr(() => checkFile({ type:'application/pdf', size:2e6 }, true))), 'نوع الملف وحجمه');
ok(!unitVisible({ published:true, release_on:'2999-01-01' }, '2026-12-17') && unitVisible({ published:true, release_on:null }, '2026-12-17') && !unitVisible({ published:false }, '2026-12-17'), 'الإتاحة بالنشر والتاريخ');
const cfg = { futurex:{ platform:'SAMA-001' }, lms_url:'https://smaalgodrat.com' };
const tr = { national_id:'1234567890', full_name:'سالم', phone:'0551234567', email:'s@x.sa', nationality:'السعودية', birth_date:'2000-01-01' };
const pl = { code:'PLAN1', name:'باقة', description:'وصف', hours:30, instructor:{ name:'عادل', email:'a@x.sa' } };
const ex = buildStatement({ id:'r1', verb:'completed', detail:{ scope:'lesson' }, ref_kind:'plan', trainee:tr, object:pl, item:{ id:'I1', unit_id:'U1', kind:'file', title:'ملخص' } }, cfg).statement;
ok(ex.verb.id === VERB_IRI.completed && ex.object.id.endsWith('/course/plan-PLAN1/module/U1/lesson/I1') && ex.object.definition.type.endsWith('/lesson') && ex.result.duration === 'PT0H10M00S'
  && ex.context.contextActivities.parent[0].id.endsWith('/course/plan-PLAN1') && !ex.context.contextActivities.parent[0].definition.description, 'عبارة إتمام الدرس (الخطوة CX)');
ok(!VERB_IRI.commented && !VERB_IRI.experienced, 'النقاش والاطلاع ليسا من أفعال الدليل');

// الواجهة
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const text = async s => ((await p.textContent(s).catch(() => '')) || '').trim();
const login = async (path, phone) => { await p.goto(U + path); await p.waitForTimeout(700);
  if (await p.$('#logoutBtn:not([hidden])')) { await p.click('#logoutBtn'); await p.waitForTimeout(400); }
  await p.fill('#pl-phone', phone); await p.click('#plB'); await p.waitForTimeout(300); await p.fill('#pl-code', '1234'); await p.click('#plB'); await p.waitForTimeout(900); };
await p.goto(U); await p.waitForTimeout(700);
const setup = await p.evaluate(() => { const S = window.__SAMA__.LocalStore, D = S.data;
  const te = D.teachers.find(x => x.phone === '0501000003'), st = D.trainees.find(x => x.phone === '0550000001'), sub = D.subscriptions.find(x => x.trainee_id === st.id);
  st.is_test = false; D.plans.find(x => x.id === sub.plan_id).elearning_licensed = true; S.save();
  return { te:te.phone, tr:st.phone, key:'boys:كمي', inScope:(sub.subjects || []).includes('كمي') && sub.section === 'boys' }; });
ok(setup.inScope, 'المتدرب التجريبي في مقرر الكمي للبنين');

// 1) المدرب: وحدة ودرس ورابط
await login('teacher/', setup.te);
await p.click('[data-tt="courses"]'); await p.waitForSelector('#cNewU');
ok(/صفحة المقرر/.test(await text('#tBody')) && (await p.$$('[data-csec]')).length === 3, 'صفحة المقرر للمدرب بأقسامها');
await p.click('#cNewU'); await p.fill('#cu-t', 'الوحدة الأولى — النسب'); await p.check('#cu-p'); await p.click('#cuS'); await p.waitForSelector('[data-ciadd]');
await p.click('[data-ciadd]'); await p.selectOption('#ci-k', 'text'); await p.fill('#ci-t', 'مقدمة في النسب'); await p.fill('#ci-b', 'النسبة مقارنة بين كميتين.'); await p.click('#ciS'); await p.waitForTimeout(400);
await p.click('[data-ciadd]'); await p.selectOption('#ci-k', 'link'); await p.fill('#ci-t', 'مرجع خارجي'); await p.fill('#ci-u', 'http://x.sa'); await p.click('#ciS');
ok(/https/.test(await text('#ciE')), 'رفض رابط بلا https في النموذج');
await p.fill('#ci-u', 'https://example.com/ratio'); await p.click('#ciS'); await p.waitForTimeout(400);
ok((await p.$$('[data-citem]')).length === 2 && /منشورة/.test(await text('[data-cunit]')), 'وحدة منشورة بعنصرين');
await p.click('[data-ciadd]'); await p.selectOption('#ci-k', 'file'); await p.fill('#ci-t', 'ملخص الوحدة PDF');
await p.setInputFiles('#ci-f', { name:'summary.pdf', mimeType:'application/pdf', buffer:Buffer.from('%PDF-1.4 test') }); await p.click('#ciS'); await p.waitForTimeout(600);
const fileOk = await p.evaluate(() => { const D = JSON.parse(localStorage.getItem('sama_qudrat_v4')), it = (D.course_items || []).find(i => i.kind === 'file'); return !!(it && /^[0-9a-f-]{36}\/[A-Za-z0-9]{8,40}\.pdf$/.test(it.path) && (D.course_files || {})[it.path]); });
ok(fileOk && (await p.$$('[data-citem]')).length === 3, 'رفع ملف PDF عنصرًا في الوحدة');
// المسودة: وحدة ثانية غير منشورة
await p.click('#cNewU'); await p.fill('#cu-t', 'الوحدة الثانية (مسودة)'); await p.click('#cuS'); await p.waitForTimeout(400);
await p.click('[data-cudn]'); await p.waitForTimeout(300);

// 2) المتدرب: يرى المنشور فقط، ويتم، ويفتح نقاشًا
await login('student/', setup.tr);
await p.click('[data-st="courses"]'); await p.waitForSelector(`[data-ckey="${setup.key}"]`);
await p.click(`[data-ckey="${setup.key}"]`); await p.waitForSelector('[data-csec="forum"]');
const body = await text('#sBody');
ok(body.includes('الوحدة الأولى') && !body.includes('مسودة'), 'المتدرب يرى المنشور ولا يرى المسودة');
ok((await p.$$('[data-csec]')).length === 4, 'صفحة المقرر للمتدرب: المحتوى والنقاش والواجبات والبث');
await p.click('[data-citog]'); await p.waitForTimeout(200);
ok(/مقارنة بين كميتين/.test(await text('.crs-ib:not([hidden])')), 'نص الدرس يظهر');
await p.click('[data-cdone]'); await p.waitForTimeout(500);
ok(/(33|٣٣)٪/.test(await text('.crs-head')), 'التقدم 33٪ بعد إتمام عنصر من ثلاثة');
await p.click('[data-csec="forum"]'); await p.click('#cNewT'); await p.fill('#ct-t', 'سؤال عن النسبة'); await p.fill('#ct-b', 'كيف أبسّط النسبة 12:18؟'); await p.click('#ctS'); await p.waitForTimeout(500);
ok(/سؤال عن النسبة/.test(await text('.crs-topic')), 'نُشر الموضوع');

// 3) المدرب: الرد واعتماده، والتقدم
await login('teacher/', setup.te);
await p.click('[data-tt="courses"]'); await p.waitForSelector('[data-csec="forum"]');
await p.click('[data-csec="forum"]'); await p.click('[data-ctopic]'); await p.waitForSelector('#c-rep');
await p.fill('#c-rep', 'اقسم الطرفين على 6: تصبح 2:3.'); await p.click('#cRepB'); await p.waitForTimeout(600);
await p.click('[data-csec="forum"]'); await p.click('[data-ctopic]'); await p.waitForSelector('[data-cmod^="post:"]');
await p.click('[data-cmod$=":accept"]'); await p.waitForTimeout(600);
await p.click('[data-csec="forum"]'); await p.click('[data-ctopic]'); await p.waitForTimeout(300);
ok(/إجابة معتمدة/.test(await text('.crs-topic')), 'اعتماد الإجابة');
await p.click('[data-csec="progress"]'); await p.waitForTimeout(300);
ok(/(33|٣٣)٪/.test(await text('#tBody')), 'المدرب يرى تقدم المتدرب');

// 4) المتدرب: يرى الإجابة المعتمدة ويبلّغ، والإشعارات
await login('student/', setup.tr);
await p.click('[data-st="courses"]'); await p.click(`[data-ckey="${setup.key}"]`); await p.click('[data-csec="forum"]'); await p.click('[data-ctopic]'); await p.waitForSelector('[data-crep^="post:"]');
ok(/إجابة معتمدة/.test(await text('.crs-topic')), 'المتدرب يرى الإجابة المعتمدة');
await p.click('[data-crep^="post:"]'); await p.fill('#crp-r', 'اختبار البلاغ'); await p.click('#crpS'); await p.waitForTimeout(400);
await p.goto(U); await p.waitForFunction(() => window.__SAMA__ && window.__SAMA__.LocalStore, null, { timeout:15000 });
const st = await p.evaluate(ph => { const D = window.__SAMA__.LocalStore.data, t = D.trainees.find(x => x.phone === ph); return {
  content:(D.notifications || []).some(n => n.kind === 'content' && n.trainee_id === t.id), forum:(D.notifications || []).some(n => n.kind === 'forum' && n.trainee_id === t.id),
  teacher:(D.notifications || []).some(n => n.kind === 'forum' && n.to === 'teacher'), reports:(D.forum_reports || []).length }; }, setup.tr);
ok(st.content && st.forum && st.teacher && st.reports === 1, 'إشعارات المحتوى والرد وسؤال المدرب، والبلاغ');

// 5) ولي الأمر: بطاقة تقدم المحتوى
await login('guardian/', '0509000010');
await p.waitForTimeout(500);
ok(/تقدمه في محتوى المقررات/.test(await text('[data-gcourses]')) && /(33|٣٣)٪/.test(await text('[data-gcourses]')), 'بطاقة تقدم المحتوى لولي الأمر');

// 6) الإدارة: البلاغ والمقررات، وأحداث FutureX
await p.goto(U + 'admin/#admin-courses'); await p.waitForTimeout(500);
if (await p.$('[name=p]')) { await p.fill('[name=p]', '1234'); await p.click('#lf button'); await p.waitForTimeout(1200); }
await p.waitForSelector('[data-crsrep]');
ok(/اختبار البلاغ/.test(await text('[data-crsrep]')) && /كمي/.test(await text('#crsAdm table')), 'صفحة المحتوى والنقاش بالبلاغ والمقرر');
await p.click('[data-repa$=":hide"]'); await p.waitForTimeout(600);
ok(/لا بلاغات مفتوحة/.test(await text('[data-crsrep]')), 'إخفاء المشاركة يحسم البلاغ');
await p.goto(U + 'admin/#admin-futurex'); await p.waitForSelector('[data-fxmode]');
const tb = await text('#main table');
ok(/completed/.test(tb) && tb.includes('مقدمة في النسب'), 'إتمام الدرس في الطابور');
ok(/initialized/.test(tb) && !/commented/.test(tb), 'البدء في الطابور، والنقاش لا');

// 7) الجوال: لا تمرير أفقي في صفحة المقرر
const m = await (await b.newContext({ viewport:{ width:360, height:780 }, isMobile:true, hasTouch:true })).newPage();
await m.goto(U + 'student/'); await m.waitForTimeout(700);
if (!(await m.$('[data-st="courses"]'))) { await m.fill('#pl-phone', setup.tr); await m.click('#plB'); await m.waitForTimeout(300); await m.fill('#pl-code', '1234'); await m.click('#plB'); await m.waitForTimeout(900); }
await m.click('[data-st="courses"]'); await m.click(`[data-ckey="${setup.key}"]`); await m.waitForTimeout(400);
const ow = await m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
ok(ow <= 1, 'لا تمرير أفقي على 360px' + (ow > 1 ? ': ' + ow : ''));
ok(!errs.length, 'لا أخطاء في الصفحات' + (errs.length ? ': ' + errs.join(' | ') : ''));

await b.close(); server.close();
if (failed()) process.exit(1);
console.log('PASS course_pages');
