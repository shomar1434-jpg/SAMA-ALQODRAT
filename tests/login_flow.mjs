// الخطوة CF: طلب الدخول ينتظر تفعيل الإدارة ويظهر الرمز تلقائيًا، والإدارة ترى نوع الطلب، والمحاولات المتبقية في رسالة الخطأ
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
const { server, origin: U } = serveDist();
const { ok, failed } = reporter();
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
const s = await ctx.newPage();
const errs = []; s.on('pageerror', e => errs.push(e.message));
const text = async (sel, pg = s) => ((await pg.textContent(sel).catch(() => '')) || '').trim();

await s.goto(U + 'student/'); await s.waitForSelector('#pl-phone');
await s.evaluate(() => localStorage.setItem('sama_wait_test', '1'));
const D = await s.evaluate(() => JSON.parse(localStorage.getItem('sama_qudrat_v4')));
const sub = D.subscriptions.find(x => ['pending', 'active'].includes(x.status) && D.trainees.filter(t => t.phone === D.trainees.find(y => y.id === x.trainee_id).phone).length === 1);
const st = D.trainees.find(t => t.id === sub.trainee_id);
await s.reload(); await s.waitForSelector('#pl-phone');
await s.fill('#pl-phone', st.national_id); await s.click('#plB'); await s.waitForTimeout(400);
ok(await s.isVisible('#otpWait') && /ابقَ في هذه الصفحة/.test(await text('#otpShow')) && await s.isDisabled('#plB'), 'بلا تفعيل: الشاشة تنتظر ولا رسالة خطأ');
ok(!/رمز الربط/.test(await s.content()), 'لا إشارة إلى رمز الربط الملغى');

// الإدارة ترى الطلب «أول دخول» وتفعّل
const a = await ctx.newPage();
await a.goto(U + 'admin/#admin-access'); await a.waitForTimeout(500);
if (await a.$('[name=p]')) { await a.fill('[name=p]', '1234'); await a.click('#lf button'); await a.waitForTimeout(1200); }
await a.waitForSelector('#acReq');
ok(/حسابات بانتظار التفعيل/.test(await text('#acReq h3', a)) && (await text('#acReq', a)).includes(st.full_name) && (await a.$eval(`#acReq [data-rqk]`, e => e.dataset.rqk)) === 'first', 'الإدارة ترى الحساب بانتظار التفعيل ونوعه «أول دخول»');
await a.click('#acReq [data-rq]'); await a.waitForTimeout(500);

// شاشة المتدرب: الرمز يظهر تلقائيًا دون ضغط
await s.waitForFunction(() => /^\d{6}$/.test(document.querySelector('#otpShow b')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
const code = await text('#otpShow b');
ok(/^\d{6}$/.test(code) && await s.isVisible('#pl-code') && !(await s.isDisabled('#plB')), 'بعد التفعيل يظهر الرمز تلقائيًا على شاشة المتدرب');
await s.fill('#pl-code', '000000'); await s.click('#plB'); await s.waitForTimeout(400);
ok(/بقيت لك 4 محاولات/.test(await text('#plE')), 'رمز خاطئ: تظهر المحاولات المتبقية');
await s.fill('#pl-code', code); await s.click('#plB'); await s.waitForSelector('#ps-new');
await s.fill('#ps-new', 'Sama2026x'); await s.fill('#ps-conf', 'Sama2026x'); await s.click('#psGo'); await s.waitForSelector('#sBody');
ok(true, 'الدخول ثم تعيين كلمة المرور');

// كلمة مرور خاطئة من جهاز آخر: العداد ثم الإيقاف 10 دقائق
const c2 = await b.newContext(); const q = await c2.newPage();
await q.goto(U); await q.evaluate(d => localStorage.setItem('sama_qudrat_v4', d), await s.evaluate(() => localStorage.getItem('sama_qudrat_v4'))); await q.reload(); await q.waitForTimeout(600);
const tries = [];
for (let i = 0; i < 6; i++) tries.push(await q.evaluate(async ([id, i]) => { try { await window.__SAMA__.LocalStore.passwordLogin(id, 'student', 'bad' + i + 'xxxx'); return 'ok'; } catch (e) { return e.message; } }, [st.national_id, i]));
ok(/بقيت لك 3 محاولات/.test(tries[0]) && /محاولة واحدة/.test(tries[2]) && /أُوقفت المحاولات 10 دقائق/.test(tries[3]) && /حاول بعد/.test(tries[4]), 'عداد المحاولات المتبقية حتى الإيقاف (مع خطأ الرمز السابق)');
ok(/حاول بعد (10|9) دقيقة/.test(tries[5]), 'الإيقاف 10 دقائق: ' + tries[5]);
await c2.close();

ok(errs.length === 0, 'لا أخطاء في الصفحات' + (errs.length ? ': ' + errs[0] : ''));
await b.close(); server.close();
if (failed()) process.exit(1);
