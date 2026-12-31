// الخطوة CZ (طلب المالك 22 ديسمبر): التقرير التفصيلي للمتدرب في بوابة ولي الأمر (A4 / PDF)
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
import { detailedReport, VERDICT, firstDate } from '../src/detailed_report.js';
const { ok, failed } = reporter();

// منطق خالص
const D0 = { trainees:[{ id:'t', full_name:'سعد علي الحربي' }], plans:[{ id:'p', tier:'silver', name:'فضية' }],
  subscriptions:[{ id:'s', trainee_id:'t', status:'active', section:'boys', subjects:['كمي'], plan_id:'p', start_date:'2026-11-01', end_date:'2027-01-30' }],
  schedule_templates:[0, 1, 2, 3, 4].map(dow => ({ section:'boys', dow, start:'16:00', end:'18:00' })),
  sub_attendance:[{ subscription_id:'s', trainee_id:'t', att_date:'2026-11-15', status:'حاضر' }, { subscription_id:'s', trainee_id:'t', att_date:'2026-11-16', status:'متأخر' }],
  assignments:[{ id:'a1', title:'واجب', subject:'كمي', section:'boys', kind:'homework', publish_date:'2026-11-14', due_date:'2026-11-16', max_score:20 },
    { id:'a2', title:'اختبار', subject:'كمي', section:'boys', kind:'quiz', type:'exam', publish_date:'2026-11-14', due_date:'2026-11-17', max_score:4, quiz:[{ id:'q1' }, { id:'q2' }, { id:'q3' }, { id:'q4' }] },
    { id:'a3', title:'لغيره', subject:'كمي', section:'boys', kind:'homework', publish_date:'2026-11-14', due_date:'2026-11-17', max_score:10, targets:['x'] }],
  submissions:[{ assignment_id:'a1', trainee_id:'t', status:'graded', score:15, submitted_at:'2026-11-16T10:00:00Z' },
    { assignment_id:'a2', trainee_id:'t', status:'graded', score:2, answers:{ q1:'a', q2:'b', q3:'a' }, review:[{ id:'q1', correct:'a' }, { id:'q2', correct:'a' }, { id:'q3', correct:'a' }, { id:'q4', correct:'a' }], submitted_at:'2026-11-17T10:00:00Z' }],
  attempts:[{ trainee_id:'t', kind:'sim', total:10, score:6, submitted_at:'2026-11-17T12:00:00Z', snapshot:[], answers:{} }] };
const r = detailedReport(D0, 't', { from:'2026-11-15', to:'2026-11-30' }, { date:'2026-11-17', hm:'19:00' });
ok(r.attendance.held === 3 && r.attendance.present === 2 && r.attendance.late === 1 && r.attendance.absent === 1 && r.attendance.rate === 67, 'الحضور في الفترة: المنعقد والحاضر والمتأخر والغائب والنسبة');
ok(r.hw.total === 2 && r.hw.done === 2 && r.hw.avg === 63, 'الواجبات المستهدَف بها وحدها ومتوسط أدائها');
const q = r.exams.list[0];
ok(r.exams.list.length === 1 && q.q.right === 2 && q.q.wrong === 1 && q.q.blank === 1 && q.pct === 50, 'الاختبار: الصحيحة والخاطئة والمتروكة والنسبة');
ok(r.exams.sims.length === 1 && r.exams.trend.length === 2 && r.exams.avg === 55, 'اتجاه النتائج من الاختبارات والمحاكي');
ok(r.overall === 62 && VERDICT(95)[0] === 'ممتاز' && VERDICT(40)[0] === 'يحتاج مراجعة', 'المؤشر العام والتقدير');
ok(r.summary.lines[0].includes('سعد') && r.summary.tips.length > 0, 'الملخص والتوصيات');
// ملاحظة المالك (الخطوة DA): اختبار موعده 5 ديسمبر سُلّم 10 ديسمبر لا يُحتسب في تقرير 1–7 ديسمبر
const D1 = JSON.parse(JSON.stringify(D0));
D1.assignments.push({ id:'a4', title:'اختبار ديسمبر', subject:'كمي', section:'boys', kind:'quiz', publish_date:'2026-12-01', due_date:'2026-12-05', max_score:4, quiz:[{ id:'w1' }, { id:'w2' }, { id:'w3' }, { id:'w4' }] });
D1.submissions.push({ assignment_id:'a4', trainee_id:'t', status:'graded', score:4, answers:{ w1:'a', w2:'a', w3:'a', w4:'a' }, review:[{ id:'w1', correct:'a' }, { id:'w2', correct:'a' }, { id:'w3', correct:'a' }, { id:'w4', correct:'a' }], submitted_at:'2026-12-10T10:00:00Z' });
const nD = { date:'2026-12-12', hm:'19:00' };
const rw = detailedReport(D1, 't', { from:'2026-12-01', to:'2026-12-07' }, nD), x4 = rw.hw.list.find(x => x.id === 'a4');
ok(x4 && !x4.graded && x4.pct == null && x4.after && rw.hw.avg == null && rw.exams.avg == null && rw.exams.trend.length === 0, 'نتيجة سُلّمت بعد نهاية الفترة لا تُحتسب فيها (تُعرض «سُلّم بعد الفترة»)');
ok(rw.analysis.subjects.length === 0, 'تحليل المهارات من إجابات الفترة نفسها');
const rn = detailedReport(D1, 't', { from:'2026-12-08', to:'2026-12-12' }, nD);
ok(rn.hw.list.find(x => x.id === 'a4')?.pct === 100 && rn.exams.avg === 100, 'وتُحتسب في الفترة التي سُلّمت فيها');
const rAll = detailedReport(D1, 't', { from:firstDate(D1, 't', nD), to:nD.date }, nD);
ok(firstDate(D1, 't', nD) === '2026-11-15' && rAll.hw.done === 3 && rAll.exams.trend.length === 3, 'الفترة الافتراضية من أول حضور حتى اليوم تجمع كل النتائج');

// البوابة
const { server, origin: U } = serveDist();
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(U); await p.waitForTimeout(900);
const link = await p.evaluate(() => { const D = JSON.parse(localStorage.getItem('sama_qudrat_v4')); return D.guardian_links.find(l => l.status === 'verified' && D.subscriptions.some(s => s.trainee_id === l.trainee_id)); });
await p.goto(U + 'guardian/'); await p.waitForTimeout(700);
await p.fill('#pl-phone', link.guardian_phone); await p.click('#plB'); await p.waitForTimeout(300); await p.fill('#pl-code', '1234'); await p.click('#plB'); await p.waitForTimeout(1000);
ok(await p.isVisible('#drCard') && /التقرير التفصيلي/.test(await p.textContent('#drCard')), 'بطاقة «التقرير التفصيلي» في بوابة ولي الأمر');
ok(await p.isHidden('#drC'), 'خانتا التاريخ مخفيتان حتى اختيار «فترة أخرى»');
await p.selectOption('#drK', 'custom'); await p.fill('#drF', '2026-12-10'); await p.fill('#drT', '2026-12-01'); await p.click('#drGo'); await p.waitForTimeout(400);
ok(!(await p.isVisible('#printRoot.on')), 'الفترة المقلوبة مرفوضة');
await p.selectOption('#drK', 'all'); await p.click('#drGo'); await p.waitForTimeout(800);
const txt = await p.textContent('#printRoot');
ok(await p.isVisible('#printRoot.on') && /التقرير التفصيلي للمتدرب/.test(txt) && /مدير المركز/.test(txt) && await p.$('#printRoot .ph-logos img'), 'التقرير بالنموذج المعتمد: الترويسة والتوقيع والختم');
ok(['ملخص الأداء العام', 'الحضور والغياب', 'الواجبات ونسبة أدائها', 'الاختبارات ونتائجها', 'تحليل المهارات', 'التوصيات'].every(h => txt.includes(h)), 'الأقسام الستة بعناوينها');
ok((await p.$$('#printRoot .dr-ring svg')).length === 3 && (await p.$$('#printRoot .dr-chart')).length >= 1, 'الحلقات البيانية والرسوم');
ok(!/\b[12]\d{9}\b/.test(txt), 'لا رقم هوية في التقرير');
await p.click('#pbBack'); await p.waitForTimeout(300);
ok(!(await p.isVisible('#printRoot.on')), 'الرجوع من المعاينة');
// وقت التحرير يُستبعد من المقارنة: قد تتغير الدقيقة بين فتح التقريرين
const flat = x => x.replace(/\s+/g, ' ').replace(/الساعة \S+ [صم]/, 'الساعة');
const guardianTxt = flat(txt);
// بوابة المتدرب (الخطوة DN): البطاقة نفسها والتقرير نفسه
const tp = await p.evaluate(id => { const D = JSON.parse(localStorage.getItem('sama_qudrat_v4')); return { phone:D.trainees.find(t => t.id === id).phone, others:D.trainees.filter(t => t.id !== id && t.full_name !== D.trainees.find(x => x.id === id).full_name).map(t => t.full_name) }; }, link.trainee_id);
const p2 = await (await b.newContext({ viewport:{ width:390, height:844 }, storageState:await p.context().storageState() })).newPage(); p2.on('pageerror', e => errs.push(e.message));
await p2.goto(U + 'student/'); await p2.waitForTimeout(700); await p2.fill('#pl-phone', tp.phone); await p2.click('#plB'); await p2.waitForTimeout(300); await p2.fill('#pl-code', '1234'); await p2.click('#plB'); await p2.waitForTimeout(1000);
ok(await p2.isVisible('#drCard'), 'بطاقة «التقرير التفصيلي» في «لوحتي» للمتدرب');
ok(await p2.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'لا تمرير أفقي في الجوال');
await p2.click('#drGo'); await p2.waitForTimeout(800); const st = flat(await p2.textContent('#printRoot'));
ok(await p2.isVisible('#printRoot.on') && st === guardianTxt, 'تقرير المتدرب مطابق لتقرير ولي أمره');
ok(!tp.others.some(n => st.includes(n)), 'لا اسم متدرب آخر في التقرير');
ok(!errs.length, 'لا أخطاء في الصفحة' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close();
if (failed()) process.exit(1);
