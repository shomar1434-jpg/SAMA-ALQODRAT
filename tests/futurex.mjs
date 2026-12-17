// الخطوة CQ: التجهيز للربط مع FutureX — حقول البرامج المرخّصة إلكترونيًا في التسجيل، وطابور xAPI بوضع المعاينة، وصفحة «الربط مع FutureX»
import { chromium } from 'playwright';
import { serveDist, reporter, autoConsent } from './_server.mjs';
import { checkElearning, buildRegistered, isoHours, dmy, intlMobile, lmsBase, xapiOutboxLocal } from '../src/xapi_logic.js';
const { server, origin: U } = serveDist();
const { ok, failed } = reporter();

// المنطق ↔ reg_elearning_check
ok(checkElearning({}, false) === false, 'غير المرخّص لا يُلزم بشيء');
const msg = f => { try { checkElearning(f, true); return ''; } catch (e) { return e.message; } };
ok(/الجنسية مطلوبة/.test(msg({ email:'a@b.co', birth_date:'2000-01-01' })), 'المرخّص بلا جنسية مرفوض');
ok(/البريد الإلكتروني مطلوب/.test(msg({ nationality:'السعودية', birth_date:'2000-01-01' })), 'المرخّص بلا بريد مرفوض');
ok(/تاريخ الميلاد مطلوب/.test(msg({ nationality:'السعودية', email:'a@b.co' })), 'المرخّص بلا تاريخ ميلاد مرفوض');
ok(checkElearning({ nationality:'السعودية', email:'a@b.co', birth_date:'2000-01-01' }, true) === true, 'المرخّص بالحقول كاملة مقبول');
ok(isoHours(30) === 'PT30H00M00S' && isoHours(null) === '' && dmy('1998-06-18') === '18/06/1998' && intlMobile('0551234567') === '+966551234567' && lmsBase('https://x.sa') === 'https://x.sa/' && lmsBase('http://x.sa') === '', 'صيغ المدة والتاريخ والجوال والرابط');
const row = { id:'7c9e6679-7425-40de-944b-e07fc1f90ae7', verb:'registered', ref_kind:'program', occurred_at:'2026-12-11T07:00:00Z',
  trainee:{ national_id:'1234567890', full_name:'سالم علي حسن', phone:'0551234567', email:'s@x.sa', nationality:'السعودية', birth_date:'2000-02-03' },
  object:{ id:'p1', code:'p25212', name:'برنامج', description:'<b>وصف</b> كامل', hours:30, instructor:{ name:'عادل', email:'adel@x.sa' } } };
let r = buildRegistered(row, { futurex:{ platform:'SAMA-001' }, lms_url:'https://smaalgodrat.com' });
ok(!r.issues.length, 'العبارة المكتملة بلا نواقص');
const st = r.statement;
ok(st.id === row.id && st.actor.name === '1234567890' && st.actor.mbox === 'mailto:s@x.sa' && st.verb.id === 'http://adlnet.gov/expapi/verbs/registered', 'الفاعل بالهوية والبريد، والفعل registered');
ok(st.object.id === 'https://smaalgodrat.com/course/p25212' && st.object.definition.description['ar-SA'] === 'وصف كامل' && st.object.definition.type === 'https://w3id.org/xapi/cmi5/activitytype/course', 'معرّف النشاط رابط ثابت والوصف بلا HTML');
ok(st.context.platform === 'SAMA-001' && st.context.language === 'ar-SA' && st.context.instructor.mbox === 'mailto:adel@x.sa', 'رمز المنصة واللغة والمدرب');
const ex = st.context.extensions;
ok(ex['https://nelc.gov.sa/extensions/learner_nationality'] === 'السعودية' && ex['https://nelc.gov.sa/extensions/date_of_birth'] === '03/02/2000' && ex['https://nelc.gov.sa/extensions/learner_mobile_no'] === '+966551234567' && ex['https://nelc.gov.sa/extensions/duration'] === 'PT30H00M00S', 'امتدادات NELC');
r = buildRegistered({ ...row, trainee:{ ...row.trainee, email:'', nationality:'' }, object:{ ...row.object, instructor:{ name:'عادل', email:'' } } }, { futurex:{}, lms_url:'' });
ok(['رابط المنصة', 'رمز المنصة', 'بريد المتدرب', 'جنسية المتدرب', 'بريد المدرب'].every(k => r.issues.some(i => i.includes(k))), 'النواقص تُعدّ قبل الإرسال');
const D0 = { settings:{ futurex:{ mode:'preview' } }, programs:[{ id:'p1', name:'ب', elearning_licensed:true }, { id:'p2', name:'غ' }], plans:[], subscriptions:[], cohorts:[], teachers:[],
  trainees:[{ id:'t1', national_id:'1', full_name:'أ' }, { id:'t2', national_id:'2', full_name:'ب', is_test:true }, { id:'t3', national_id:'3', full_name:'ج' }],
  enrollments:[{ id:'e1', program_id:'p1', trainee_id:'t1', created_at:'2026-12-01' }, { id:'e2', program_id:'p1', trainee_id:'t2', created_at:'2026-12-02' }, { id:'e3', program_id:'p2', trainee_id:'t3', created_at:'2026-12-03' }] };
const q = xapiOutboxLocal(D0);
ok(q.rows.length === 1 && q.rows[0].trainee.id === 't1' && q.rows[0].status === 'preview', 'الطابور: المرخّص فقط، بلا الحساب التجريبي، بوضع المعاينة');

// الواجهة
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
await p.addInitScript(() => { try { localStorage.setItem('sama_skip_reg_intro', '1'); } catch {} });
const errs = []; p.on('pageerror', e => errs.push(e.message));
const text = async s => ((await p.textContent(s).catch(() => '')) || '').trim();
await p.goto(U + '#enroll'); await p.waitForSelector('#en-item');
// برنامج بدفعة مفتوحة يُعلَّم «مرخّص إلكترونيًا»
const prog = await p.evaluate(() => { const S = window.__SAMA__.LocalStore, D = S.data, t = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const c = D.cohorts.find(x => !x.archived_at && x.reg_open && x.end_date >= t), pr = c && D.programs.find(x => x.id === c.program_id && String(x.accreditation_no) !== '25194');
  if (!pr) return null; pr.elearning_licensed = true; delete pr.publish_state; S.save(); return pr.id; });
ok(!!prog, 'برنامج بدفعة مفتوحة للاختبار');
await p.reload(); await p.waitForSelector('#en-item');
await p.check('#en-kind-plan', { force: true }); await p.selectOption('#en-item', { index: 1 }); await p.waitForTimeout(150);
ok(await p.isHidden('#rfNat') && await p.isHidden('[name=birth_date]'), 'الباقة الحضورية غير المرخّصة: لا جنسية ولا تاريخ ميلاد (لا تغيير)');
await p.check('#en-kind-program', { force: true }); await p.selectOption('#en-item', prog); await p.waitForTimeout(150);
ok(await p.isVisible('#rfNat') && await p.isVisible('[name=birth_date]') && /\*/.test(await text('label:has(+ [name=email])')), 'البرنامج المرخّص: الجنسية وتاريخ الميلاد والبريد إلزامي');
const nid = await p.evaluate(() => window.__SAMA__.makeSaudiId('1'));
await p.fill('[name=full_name]', 'سالم فهد علي الشهري'); await p.fill('[name=national_id]', nid); await p.fill('[name=phone]', '0557779001'); await p.selectOption('[name=gender]', 'ذكر');
await p.selectOption('[name=city]', { index: 1 }); await p.selectOption('[name=education]', { index: 1 }); await p.check('[name=agree]');
await p.click('#rfGo'); await p.waitForTimeout(300);
const sum = await text('#rfSum');
ok(/الجنسية/.test(sum) && /البريد/.test(sum) && /تاريخ الميلاد/.test(sum), 'بلا الحقول الثلاثة: لا تسجيل، والأخطاء في الملخص');
await p.fill('[name=nationality]', 'السعودية'); await p.fill('[name=email]', 'salem@example.com'); await p.fill('[name=birth_date]', '1999-04-04'); await p.dispatchEvent('[name=birth_date]', 'change');
await autoConsent(p); await p.click('#rfGo'); await p.waitForSelector('.refbox');
const t = await p.evaluate(n => window.__SAMA__.LocalStore.data.trainees.find(x => x.national_id === n), nid);
ok(t && t.nationality === 'السعودية' && t.email === 'salem@example.com' && t.birth_date === '1999-04-04', 'التسجيل محفوظ بالجنسية والبريد وتاريخ الميلاد');

// الإدارة
await p.goto(U + 'admin/#admin-futurex'); await p.waitForTimeout(500);
if (await p.$('[name=p]')) { await p.fill('[name=p]', '1234'); await p.click('#lf button'); await p.waitForTimeout(1200); }
await p.waitForSelector('[data-fxmode]');
ok((await p.getAttribute('[data-fxmode]', 'data-fxmode')) === 'preview' && /لا يُرسل شيء/.test(await text('[data-fxmode]')), 'الوضع معاينة ولا إرسال');
ok(await p.$(`[data-fxrow]`) && /سالم فهد علي الشهري/.test(await text('#main table')), 'التسجيل في الطابور');
ok(/رمز المنصة/.test(await text('[data-fxissues]')), 'النواقص تظهر (رمز المنصة لم يُمنح بعد)');
// معاينة عبارة تسجيل هذا المتدرب نفسه (الطابور قد يضم أحداثًا أخرى للبيانات التجريبية، الخطوة CT)
await p.evaluate(() => { const tr = [...document.querySelectorAll('tr[data-fxrow]')].find(r => /سالم فهد علي الشهري/.test(r.textContent) && /registered/.test(r.textContent)); (tr?.querySelector('[data-fxv]') || document.querySelector('[data-fxv]')).click(); });
await p.waitForSelector('[data-fxjson]');
const js = JSON.parse(await text('[data-fxjson]'));
ok(js.actor.name === nid && js.context.extensions['https://nelc.gov.sa/extensions/learner_nationality'] === 'السعودية', 'معاينة العبارة بالهوية والجنسية');
await p.click('#fxX');
await p.goto(U + 'admin/#admin-programs'); await p.waitForTimeout(600);
await p.click(`[data-ep="${prog}"]`); await p.waitForSelector('#pm');
ok(await p.isChecked('#pm [name=elearning_licensed]'), 'خانة «مرخّص إلكترونيًا» في تعديل البرنامج');
await p.evaluate(() => { const c = document.querySelector('#pm [name=elearning_licensed]'); c.checked = false; }); await p.click('#pm button.pri'); await p.waitForTimeout(500);
ok(await p.evaluate(id => !window.__SAMA__.LocalStore.data.programs.find(x => x.id === id).elearning_licensed, prog), 'إلغاء الترخيص الإلكتروني يُحفظ');
ok(!errs.length, 'لا أخطاء في الصفحات' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close();
if (failed()) process.exit(1);
console.log('PASS futurex');
