// الخطوة CX: مطابقة عبارات xAPI لدليل الربط الرسمي وقائمة التحقق الآلي، وتقييم البرنامج، وصفحة الإفادة العامة
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
import { buildStatement, validateJourney, VERB_IRI, EXT, NID_RX } from '../src/xapi_logic.js';
import { ratingDue, checkRating } from '../src/rating_logic.js';
const { server, origin: U } = serveDist();
const { ok, failed } = reporter();

// 1) رحلة كاملة تجتاز كل بنود قائمة التحقق
const cfg = { futurex:{ platform:'SAMA-001' }, lms_url:'https://smaalgodrat.com' };
const tr = { id:'T1', national_id:'1234567890', full_name:'سالم محمد علي', phone:'0551234567', email:'s@x.sa', nationality:'السعودية', birth_date:'2000-01-01' };
const prog = { code:'p25212', name:'مهارات التواصل', description:'برنامج تدريبي في مهارات التواصل الفعّال في بيئة العمل', hours:30, instructor:{ name:'عادل', email:'a@x.sa' } };
let t = Date.parse('2026-12-17T08:00:00Z');
const at = () => new Date(t += 60e3).toISOString();
const R = (verb, extra = {}) => ({ id:'', verb, ref_kind:'program', trainee:tr, object:prog, occurred_at:at(), ...extra });
const rows = [
  R('registered'), R('initialized'),
  R('watched', { module:{ key:'U1' }, lecture:{ id:'L1', title:'تسجيل المحاضرة', seconds:1100, total:1200 } }),
  R('completed', { detail:{ scope:'lesson' }, item:{ id:'I1', unit_id:'U1', kind:'text', title:'الدرس الأول' } }),
  R('progressed', { detail:{ scaled:0.5 } }),
  R('attempted', { module:{ key:'U1' }, result:{ assignment_id:'Q1', title:'اختبار الوحدة', score:3, max_score:10, attempt_no:1 } }),
  R('attempted', { module:{ key:'U1' }, result:{ assignment_id:'Q1', title:'اختبار الوحدة', score:8, max_score:10, attempt_no:2 } }),
  R('completed', { detail:{ scope:'lesson' }, item:{ id:'I2', unit_id:'U1', kind:'file', title:'الدرس الثاني' } }),
  R('completed', { detail:{ scope:'module' }, unit:{ id:'U1', title:'الوحدة الأولى' } }),
  R('progressed', { detail:{ scaled:1 } }),
  R('attended', { module:{ key:'U1' }, lecture:{ id:'L2', title:'لقاء مباشر', seconds:3000 } }),
  R('completed'), R('rated', { rating:{ stars:4, review:'برنامج مفيد' } }),
  R('earned', { certificate:{ id:'C1', serial:'SQ-1', token:'a'.repeat(40) } })];
const built = rows.map(r => buildStatement(r, cfg));
ok(built.every(b => !b.issues.length), 'عبارات الرحلة مكتملة البيانات');
const S = built.map(b => b.statement), checks = validateJourney(S);
ok(checks.every(c => c.ok), 'كل بنود قائمة التحقق متحققة: ' + checks.filter(c => !c.ok).map(c => c.rule).join('، '));
const reg = S[0], others = S.slice(1);
ok(reg.object.definition.description && reg.context.extensions['https://nelc.gov.sa/extensions/lms_url'] && others.every(s => !s.object.definition.description && !Object.keys(s.context.extensions || {}).some(k => k.startsWith('https://nelc.gov.sa/'))), 'الوصف وامتدادات المركز في التسجيل وحده');
ok(others.filter(s => s.context.contextActivities).every(s => s.context.contextActivities.parent[0].id === reg.object.id && !s.context.contextActivities.parent[0].definition.description), 'parent هو المقرر بلا وصف');
const q2 = S[6];
ok(q2.object.id === 'https://smaalgodrat.com/course/p25212/module/U1/quiz/Q1' && q2.context.extensions[EXT.attempt] === 2 && q2.result.score.min === 5 && q2.result.success === true && S[5].result.success === false, 'المحاولة: النوع والرقم والحد والنجاح');
const er = S.at(-1);
ok(er.object.id === 'https://smaalgodrat.com/course/p25212/certificate/C1' && er.context.extensions[EXT.cert] === 'https://smaalgodrat.com/#cert-' + 'a'.repeat(40), 'الإفادة: معرّف النسخة والرابط العام مختلفان');
ok(S[12].result.score.scaled === 0.8 && S[12].result.response === 'برنامج مفيد' && S[12].verb.id === VERB_IRI.rated, 'التقييم بين 0 و1 مع نص');
ok(S[1].timestamp !== S[0].timestamp, 'البدء بعد التسجيل');

// 2) ما تكشفه قائمة التحقق
const bad = rule => !validateJourney(S2).find(c => c.rule === rule).ok;
let S2 = [...S, S[3]]; ok(bad('لا عبارات مكررة'), 'العبارة المكررة تُكشف');
S2 = S.map((s, i) => i === 9 ? { ...s, result:{ ...s.result, score:{ scaled:0.4 } } } : s); ok(bad('التقدم متزايد'), 'التقدم المتناقص يُكشف');
S2 = S.map((s, i) => i === 6 ? { ...s, context:{ ...s.context, extensions:{ [EXT.attempt]:3 } } } : s); ok(bad('أرقام المحاولات متسلسلة'), 'قفز رقم المحاولة يُكشف');
S2 = S.map((s, i) => i === 2 ? { ...s, context:{ ...s.context, extensions:{ 'https://nelc.gov.sa/extensions/lms_url':'x' } } } : s); ok(bad('الوصف والامتدادات في التسجيل وحده'), 'الامتداد خارج التسجيل يُكشف');
const b3 = buildStatement(R('registered', { trainee:{ ...tr, national_id:'3123456789' } }), cfg);
ok(!NID_RX.test('3123456789') && NID_RX.test('4123456789') && b3.issues.some(x => /1 أو 2 أو 4/.test(x)), 'الهوية: 10 أرقام تبدأ بـ1 أو 2 أو 4');
ok(buildStatement(R('registered', { object:{ ...prog, description:prog.name } }), cfg).issues.some(x => /مطابق لاسمه/.test(x)), 'الوصف المطابق للاسم يُرفض');

// 3) استحقاق التقييم
const D = { program_ratings:[], certificates:[{ enrollment_id:'E1', revoked:false }], enrollments:[{ id:'E1', trainee_id:'T1', program_id:'P1', cohort_id:'C1', status:'مسجل' }, { id:'E2', trainee_id:'T1', program_id:'P2', cohort_id:'C2', status:'مسجل' }],
  cohorts:[{ id:'C1', end_date:'2026-12-30' }, { id:'C2', end_date:'2026-12-30' }], programs:[{ id:'P1', name:'أ' }, { id:'P2', name:'ب' }], subscriptions:[], plans:[] };
ok(ratingDue(D, 'T1', '2026-12-17').map(x => x.ref_id).join() === 'P1', 'البرنامج ذو الإفادة مستحق، والجاري لا');
D.program_ratings.push({ trainee_id:'T1', ref_kind:'program', ref_id:'P1' });
ok(!ratingDue(D, 'T1', '2026-12-17').length, 'مرة واحدة');
const thr = f => { try { f(); return ''; } catch(e){ return e.message; } };
ok(/1 إلى 5/.test(thr(() => checkRating({ stars:0, review:'جيد جدًا' }))) && /3 إلى 1000/.test(thr(() => checkRating({ stars:4, review:'ا' }))), 'تحقق التقييم');

// 4) الواجهة
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const text = async s => ((await p.textContent(s).catch(() => '')) || '').trim();
await p.goto(U); await p.waitForTimeout(700);
const setup = await p.evaluate(() => { const S = window.__SAMA__.LocalStore, D = S.data;
  const st = D.trainees.find(x => x.phone === '0550000001'), sub = D.subscriptions.find(x => x.trainee_id === st.id), plan = D.plans.find(x => x.id === sub.plan_id);
  st.is_test = false; plan.elearning_licensed = true; sub.start_date = '2026-09-01'; sub.end_date = '2026-11-30';
  const prog = D.programs[0], c = D.cohorts.find(x => x.program_id === prog.id) || D.cohorts[0]; prog.elearning_licensed = true;
  const tok = 'b'.repeat(40); D.certificates.push({ id:'cx-cert', serial:'SQ-CX-001', enrollment_id:'cx-enr', cohort_id:c.id, program_id:c.program_id, trainee_id:st.id, rate:88, issued_at:new Date().toISOString(), revoked:false, public_token:tok });
  D.programs.find(x => x.id === c.program_id).elearning_licensed = true; S.save();
  return { phone:st.phone, tok, plan:plan.name }; });

await p.goto(U + 'student/'); await p.waitForTimeout(700);
if (await p.$('#logoutBtn:not([hidden])')) { await p.click('#logoutBtn'); await p.waitForTimeout(400); }
await p.fill('#pl-phone', setup.phone); await p.click('#plB'); await p.waitForTimeout(300); await p.fill('#pl-code', '1234'); await p.click('#plB'); await p.waitForTimeout(900);
await p.waitForSelector('[data-prate]');
ok((await text('[data-prate]')).includes(setup.plan), 'بطاقة «قيّم باقتك» في لوحتي بعد انتهاء الباقة');
await p.click('[data-prate] button'); await p.waitForTimeout(300);
ok(await p.$('[data-prate]'), 'لا إرسال بلا نجوم');
await p.click('[data-prate] label[for$="-4"]'); await p.fill('[data-prate] textarea', 'باقة منظمة ومفيدة'); await p.click('[data-prate] button'); await p.waitForTimeout(900);
ok(!(await p.$('[data-prate]')), 'بعد التقييم تختفي البطاقة');

await p.goto(U + 'admin/#admin-courses'); await p.waitForTimeout(500);
if (await p.$('[name=p]')) { await p.fill('[name=p]', '1234'); await p.click('#lf button'); await p.waitForTimeout(1200); }
await p.waitForSelector('[data-pratings]');
ok((await text('[data-pratings]')).includes('باقة منظمة ومفيدة'), 'التقييم في «المحتوى والنقاش» للإدارة');
await p.goto(U + 'admin/#admin-futurex'); await p.waitForSelector('[data-fxcheck]');
const tb = await text('#main');
ok(/rated/.test(tb) && /earned/.test(tb), 'rated وearned في الطابور');

await p.goto(U + '#cert-' + setup.tok); await p.waitForSelector('#certOk');
ok((await text('#certOk')).includes('SQ-CX-001') && /•••/.test(await text('#certOk')), 'صفحة الإفادة العامة بالرمز والاسم مقنّع');
await p.goto(U + '#cert-' + 'c'.repeat(40)); await p.waitForSelector('#certNo');
ok(true, 'الرمز الخاطئ: لا إفادة');
const m = await (await b.newContext({ viewport:{ width:360, height:780 }, isMobile:true, hasTouch:true })).newPage();
await m.goto(U); await m.waitForTimeout(500);
await m.evaluate(tok => { const S = window.__SAMA__.LocalStore; S.load(); }, setup.tok);
await m.goto(U + '#cert-' + setup.tok); await m.waitForTimeout(800);
ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'صفحة الإفادة بلا تمرير أفقي على الجوال');
ok(!errs.length, 'بلا أخطاء في الصفحة: ' + errs.join(' | '));
await b.close(); server.close();
if (failed()) process.exit(1);
