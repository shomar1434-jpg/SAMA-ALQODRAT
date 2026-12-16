// الخطوة CW: الطبقة الثانية لمساعد سما — المكتبة أولًا، ثم رد آلي معلَّم من المحتوى المنشور، والتحويل لواتساب، والحد اليومي، وتبويب «أسئلة بلا رد»
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
import { validateAiReply, maskQuestion, checkAiSettings } from '../src/assistant_ai.js';
const { server, origin: U } = serveDist();
const { ok, failed } = reporter();

// منطق خالص
const v = validateAiReply({ response: ' نص ', suggested_questions: ['أ', '', 'ب', 'ج', 'د'], user_mood: 'angry', redirect_to_agent: { should_redirect: true, reason: 'x' }, product: { kind: 'plan', id: 'p1' }, context_used: false }, ['p1']);
ok(v.response === 'نص' && v.suggested_questions.length === 3 && v.mood === 'neutral' && v.redirect.should && v.product?.id === 'p1' && v.answered === false, 'التحقق من رد النموذج');
ok(validateAiReply({ response: 'x', product: { kind: 'plan', id: 'غريب' } }, ['p1']).product === null && validateAiReply({ response: '' }) === null, 'منتج خارج المصادر مرفوض، والرد الفارغ مرفوض');
ok(maskQuestion('جوالي 0551234567 وبريدي a@b.co') === 'جوالي ••• وبريدي •••', 'إخفاء الأرقام والبريد');
let e = ''; try { checkAiSettings({ assistant_ai_per_device: 0, assistant_ai_per_ip: 5, assistant_ai_daily_cap: 5 }); } catch (x) { e = x.message; }
ok(/بين 1 و100/.test(e), 'حدود الإعدادات');

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', x => errs.push(x.message));
const setData = fn => p.evaluate(src => { const D = JSON.parse(localStorage.getItem('sama_qudrat_v4')); new Function('D', src)(D); localStorage.setItem('sama_qudrat_v4', JSON.stringify(D)); }, fn);
const lastBot = () => p.locator('.assistant-message.bot').last();
const ask = async q => { await p.fill('#assistantQuestion', q); await p.click('#assistantAsk button'); await p.waitForFunction(() => document.querySelector('#assistantToggle').dataset.state === 'done'); await p.waitForTimeout(250); };
const reopen = async () => { await p.reload(); await p.waitForSelector('#assistantToggle'); await p.click('#assistantToggle'); await p.waitForSelector('#assistantPanel:not([hidden])'); };

await p.goto(U + '#home'); await p.waitForSelector('#assistantToggle');
// معطّلة افتراضيًا: السؤال المجهول يعود لرد المكتبة الافتراضي
await p.evaluate(() => localStorage.setItem('sama_ai_stub', '1'));
await reopen();
await ask('ما لون السماء في جازان اليوم؟');
ok(/لا تتوفر لديّ حاليًا/.test(await lastBot().textContent()) && await lastBot().locator('[data-asai]').count() === 0, 'معطّلة افتراضيًا: رد المكتبة كما هو');

await setData("D.settings.assistant_ai_enabled = true; D.settings.assistant_ai_per_device = 2;");
await reopen();
await ask('كيف أسجل؟');
ok(await lastBot().locator('[data-asai]').count() === 0 && /للتسجيل/.test(await lastBot().textContent()), 'سؤال تعرفه المكتبة: يجيب منها دون النموذج');
await ask('ما لون السماء في جازان اليوم؟ جوالي 0551234567');
ok(/رد تجريبي/.test(await lastBot().textContent()) && await lastBot().locator('[data-asai]').count() === 1, 'سؤال مجهول: رد آلي معلَّم');
ok(await lastBot().locator('.as-acts button', { hasText: 'كيف أسجل؟' }).count() === 1, 'أسئلة المتابعة المقترحة');
await p.evaluate(() => localStorage.setItem('sama_ai_stub', 'redirect'));
await ask('عندي مشكلة غريبة لا أعرف كيف أشرحها');
const wa = lastBot().locator('[data-as=wa]');
ok(await wa.count() === 1 && /phone=966561606878/.test(await wa.getAttribute('href')), 'التحويل: زر واتساب المركز');
await ask('سؤال رابع مجهول تمامًا عن شيء آخر');
ok(/لا تتوفر لديّ حاليًا/.test(await lastBot().textContent()), 'الحد اليومي للجهاز: يعود لرد المكتبة');
const D = await p.evaluate(() => JSON.parse(localStorage.getItem('sama_qudrat_v4')));
ok(D.assistant_ai_log.length === 2 && D.assistant_ai_log.every(x => !/0551234567/.test(x.question)) && D.assistant_ai_log.some(x => /•••/.test(x.question)), 'السجل: سؤالان مقنّعان');
const sw = await p.evaluate(() => document.documentElement.scrollWidth);
ok(sw <= 1280, 'لا تمرير أفقي');

// الإدارة: «أسئلة بلا رد»
await p.goto(U + '/admin/#admin-assistant'); await p.fill('[name=p]', '1234'); await p.click('#lfGo'); await p.waitForSelector('#asForm');
await p.click('[data-ast=ai]'); await p.waitForSelector('#aiSet');
const rows = p.locator('[data-airow]');
ok(await rows.count() === 1 && /غريبة/.test(await p.textContent('#aiRows')), 'يعرض السؤال المحوَّل وحده (المجاب لا يظهر)');
const q = (await p.locator('[data-airow] b').first().textContent()).trim();
await p.locator('[data-aiadd]').first().click(); await p.waitForSelector('#asTitle');
ok(await p.inputValue('#asTitle') === q.slice(0, 120) && (await p.inputValue('#asKeywords')).includes(q.slice(0, 40)), '«إضافة رد» يفتح المحرر بالسؤال');
await p.click('[data-ast=ai]'); await p.waitForSelector('#aiSet');
await p.locator('[data-aidone]').first().click(); await p.waitForTimeout(200);
ok(await p.locator('[data-airow]').count() === 0, 'تمت المراجعة تخفي السؤال');
await p.fill('#aiDev', '0'); await p.click('#aiSave'); await p.waitForTimeout(150);
ok(/بين 1 و100/.test(await p.textContent('#aiErr')), 'التحقق من الإعدادات');
await p.fill('#aiDev', '7'); await p.uncheck('#aiOn'); await p.click('#aiSave'); await p.waitForTimeout(200);
const S = await p.evaluate(() => JSON.parse(localStorage.getItem('sama_qudrat_v4')).settings);
ok(S.assistant_ai_per_device === 7 && S.assistant_ai_enabled === false, 'حفظ الإعدادات');

ok(!errs.length, 'لا أخطاء' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close();
if (failed()) process.exit(1);
