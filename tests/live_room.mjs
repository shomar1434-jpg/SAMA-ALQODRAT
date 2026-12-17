// الخطوة CH: قاعة البث الداخلية — مشاركة الشاشة تبدأ البث وتشعر المتدرب (إشارة خضراء)، والمشاهدة، والمحادثة واليد والتفاعلات،
// وفتح المايك من المدرب، والإنهاء والتسجيل؛ وقسم آخر لا يرى البث. (الوضع التجريبي: لسانان في المتصفح نفسه)
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
import { liveState, canStart, clampPip, raisedHands, cleanChat, liveStartNotes, micAllowed, lectureTrainees } from '../src/live_logic.js';
import { lecturesForTrainees, pkgLectures } from '../src/studio_logic.js';
const { server, origin: U } = serveDist();
const { ok, failed } = reporter();

// منطق خالص
const T0 = Date.now(), L = (min, x = {}) => ({ id: 'l1', title: 'ت', starts_at: new Date(T0 + min * 60000).toISOString(), minutes: 60, status: 'scheduled', ...x });
ok(liveState(L(0)) === 'idle' && liveState(L(0, { live_started_at: 'x' })) === 'on' && liveState(L(0, { live_started_at: 'x', live_ended_at: 'y' })) === 'done', 'حالة القاعة');
ok(canStart(L(10), T0) && !canStart(L(20), T0) && canStart(L(-80), T0) && !canStart(L(-100), T0) && !canStart(L(0, { live_ended_at: 'y' }), T0), 'نافذة بدء البث (قبل ربع ساعة حتى نصف ساعة بعد النهاية)');
const p = clampPip({ x: 5, y: -2, w: 0.9 }); ok(p.w === 0.45 && Math.abs(p.x - 0.55) < 1e-9 && p.y === 0, 'الكاميرا داخل الإطار');
ok(raisedHands([{ kind: 'hand', trainee_id: 'a', name: 'أ', at: '1' }, { kind: 'hand', trainee_id: 'b', name: 'ب', at: '2' }, { kind: 'lower', data: { trainee_id: 'a' } }, { kind: 'unhand', trainee_id: 'b' }, { kind: 'hand', trainee_id: 'b', name: 'ب', at: '3' }]).map(h => h.trainee_id).join() === 'b', 'الأيدي المرفوعة من آخر حدث');
let bad = false; try { cleanChat('   '); } catch (e) { bad = true; } ok(bad && cleanChat(' مرحبا ') === 'مرحبا', 'تنظيف المحادثة');
ok(liveStartNotes(L(0), [{ id: 't1' }])[0].dedupe_key === 'liveon:l1:t1', 'إشعار البدء بمفتاح فريد');
{ const DD = { trainees: [{ id: 'r', is_test: false }, { id: 'x', is_test: true }], subscriptions: [{ trainee_id: 'r', status: 'active', section: 'boys', subjects: ['كمي'] }, { trainee_id: 'x', status: 'active', section: 'boys', subjects: ['كمي'] }],
    lectures: [{ id: 'z', section: 'boys', subject: 'كمي', status: 'scheduled', starts_at: new Date().toISOString(), minutes: 60, test_only: true }] };
  ok(lectureTrainees(DD, DD.lectures[0]).map(t => t.id).join() === 'x' && !lecturesForTrainees(DD, ['r']).length && lecturesForTrainees(DD, ['x']).length === 1, 'البث التجريبي للحسابات التجريبية وحدها'); }
{ // جلسات الباقات في قاعة كل مدرب (الخطوة CN)
  const ses = (D, sec, d) => (sec === 'boys' && d === '2026-12-05') ? { start:'16:30', end:'18:30' } : (sec === 'girls' && d === '2026-12-05') ? { start:'18:30', end:'20:30' } : null;
  const DT = { teachers:[{ id:'a', section:'boys', subjects:['كمي'] }, { id:'b', section:'girls', subjects:['لفظي'] }, { id:'c', section:'boys', subjects:['لفظي'], active:false }], lectures:[] };
  const P = pkgLectures(DT, '2026-12-05', 3, ses);
  ok(P.add.length === 2 && P.add.find(l => l.teacher_id === 'a').minutes === 120 && P.add.find(l => l.teacher_id === 'a').starts_at === '2026-12-05T13:30:00.000Z' && P.add.find(l => l.teacher_id === 'b').title === 'جلسة لفظي · البنات', 'جلسات الباقات تُجدول لكل مدرب نشط في جلسة قسمه');
  DT.lectures = P.add.map((l, i) => ({ id:'x' + i, ...l }));
  ok(!pkgLectures(DT, '2026-12-05', 3, ses).add.length, 'لا تتكرر');
  const U2 = pkgLectures(DT, '2026-12-05', 3, () => null).update;
  ok(U2.length === 2 && U2.every(u => u.status === 'cancelled'), 'الجلسة الملغاة تُلغى محاضرتها');
  DT.lectures[0].live_started_at = 'x'; ok(pkgLectures(DT, '2026-12-05', 3, () => null).update.length === 1, 'ما بدأ بثه لا يتغير'); }
ok(micAllowed({ mics_open: false }, [{ trainee_id: 'a', allowed: true }], 'a') && !micAllowed({ mics_open: false }, [], 'a') && micAllowed({ mics_open: true }, [], 'z'), 'إذن المايك');

const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 860 }, permissions: ['camera', 'microphone'] });
const tp = await ctx.newPage(), sp = await ctx.newPage();
const errs = []; for (const x of [tp, sp]) { x.on('pageerror', e => errs.push(e.message)); x.on('dialog', d => d.accept()); }
const data = () => tp.evaluate(() => JSON.parse(localStorage.getItem('sama_qudrat_v4')));
const text = async (pg, s) => ((await pg.textContent(s).catch(() => '')) || '').trim();
const login = async (pg, role, phone) => { await pg.goto(U + role + '/'); await pg.waitForTimeout(700);
  if (await pg.$('#logoutBtn:not([hidden])')) { await pg.click('#logoutBtn'); await pg.waitForTimeout(400); }
  await pg.fill('#pl-phone', phone); await pg.click('#plB'); await pg.waitForTimeout(300); await pg.fill('#pl-code', '1234'); await pg.click('#plB'); await pg.waitForTimeout(900); };
const riy = ms => new Date(ms + 3 * 3600e3).toISOString().slice(0, 16);

await tp.goto(U); await tp.waitForTimeout(800);
await tp.evaluate(() => { localStorage.setItem('sama_fake_screen', '1'); localStorage.setItem('sama_welcome_seen_all', '1'); });
let D = await data();
const T = D.teachers.find(t => t.section === 'boys' && t.subjects.includes('كمي'));
const one = s => D.trainees.filter(t => t.phone === D.trainees.find(x => x.id === s.trainee_id).phone).length === 1;
const sub = D.subscriptions.find(s => ['pending', 'active'].includes(s.status) && s.section === 'boys' && s.subjects.includes('كمي') && one(s));
const subG = D.subscriptions.find(s => ['pending', 'active'].includes(s.status) && s.section === 'girls' && s.subjects.includes('كمي') && one(s));
const st = D.trainees.find(t => t.id === sub.trainee_id), stG = D.trainees.find(t => t.id === subG.trainee_id);

// المدرب: محاضرة الآن بلا يوتيوب ← تظهر في «قاعتي للبث المباشر»
await login(tp, 'teacher', T.phone); await tp.click('[data-tt="live"]'); await tp.waitForSelector('#lvF');
await tp.fill('#lv-t', 'شرح النسبة مباشرة'); await tp.selectOption('#lv-s', 's:كمي'); await tp.fill('#lv-d', riy(T0 - 5 * 60000)); await tp.fill('#lv-m', '60'); await tp.click('#lvS'); await tp.waitForTimeout(700);
if (!(await tp.$('[data-lvroom]'))) { await tp.click('[data-tt="live"]'); await tp.waitForTimeout(400); }
ok(!!(await tp.$('.lv-inroom [data-lvroom]')) && /جاهزة للبث/.test(await text(tp, '.lv-inroom')), 'المحاضرة جاهزة للبث في قاعة المدرب');
const lec = (await data()).lectures.find(l => l.title === 'شرح النسبة مباشرة');

// «البث التجريبي» (الخطوة CO): تجربة المايك والكاميرا محليًا، لا تُنشئ بثًا ولا تشعر أحدًا
{ const nBefore = (await data()).notifications.filter(n => n.kind === 'live_on').length;
  ok(!!(await tp.$('#lvCheck')), 'زر «البث التجريبي» في قاعتي');
  await tp.click('#lvCheck'); await tp.waitForSelector('#devCheck');
  await tp.waitForFunction(() => { const v = document.querySelector('#dcVid'); return v && v.srcObject && v.videoWidth > 0; }, null, { timeout: 8000 }).then(() => ok(true, 'معاينة الكاميرا')).catch(() => ok(false, 'معاينة الكاميرا'));
  ok(await tp.$$eval('#dcCamSel option', o => o.length) >= 1 && await tp.$$eval('#dcMicSel option', o => o.length) >= 1, 'اختيار الكاميرا والمايك');
  ok(/الكاميرا تعمل/.test(await text(tp, '#dcRes')), 'نتيجة الفحص');
  await tp.click('#dcClose'); await tp.waitForTimeout(200);
  ok(!(await tp.$('#devCheck')) && (await data()).notifications.filter(n => n.kind === 'live_on').length === nBefore && !(await data()).lectures.some(l => l.live_started_at && l.title === 'شرح النسبة مباشرة'), 'لا بث ولا تنبيه من التجربة'); }

// المتدرب قبل البدء: لا إشارة خضراء، وانتظار
await login(sp, 'student', st.phone);
ok(!(await sp.$('.live-banner')), 'لا إشارة خضراء قبل البدء');

// المدرب يدخل القاعة ويشارك الشاشة = بدء البث
await tp.click('[data-lvroom]'); await tp.waitForSelector('#liveRoom');
ok(!!(await tp.$('#lrCheck')) && /مشاركة الشاشة وبدء البث/.test(await text(tp, '#lrBar')) && (await tp.getAttribute('#liveRoom', 'data-state')) === 'idle', 'زر مشاركة الشاشة قبل البدء');
await tp.click('#lrShare'); await tp.waitForFunction(() => document.querySelector('#liveRoom')?.dataset.state === 'on', null, { timeout: 8000 });
D = await data();
const L1 = D.lectures.find(l => l.id === lec.id);
ok(!!L1.live_started_at && D.notifications.some(n => n.trainee_id === st.id && n.kind === 'live_on') && !D.notifications.some(n => n.trainee_id === stG.id && n.kind === 'live_on'), 'مشاركة الشاشة تبدأ البث وتشعر متدرب النطاق وحده');
ok(await tp.evaluate(() => !!document.querySelector('#lrScreen').srcObject && !document.querySelector('#lrPip').hidden), 'المدرب يرى شاشته وكاميرته في الزاوية');

// المتدرب: الإشارة الخضراء ثم الانضمام والمشاهدة
await sp.reload(); await sp.waitForSelector('.live-banner', { timeout: 6000 });
ok(/البث المباشر بدأ الآن/.test(await text(sp, '.live-banner')), 'الإشارة الخضراء في بوابة المتدرب');
await sp.click('.live-banner [data-livejoin]'); await sp.waitForSelector('#liveRoom');
await sp.waitForFunction(() => { const v = document.querySelector('#lrScreen'); return v && v.srcObject && v.videoWidth > 0; }, null, { timeout: 15000 }).then(() => ok(true, 'المتدرب يشاهد شاشة المدرب')).catch(() => ok(false, 'المتدرب يشاهد شاشة المدرب'));
ok(await sp.evaluate(() => !!document.querySelector('#lrMyMic')?.disabled), 'مايك المتدرب مغلق افتراضيًا');
// سجل حضور البث (الخطوة CR): انضمام المتدرب يفتح فترة حضور له في المحاضرة
ok((await data()).live_attendance?.some(a => a.lecture_id === lec.id && a.trainee_id === st.id), 'انضمام المتدرب مسجّل في سجل حضور البث');

// محادثة ويد وتفاعل
await sp.fill('#lrMsg', 'سؤال عن النسبة'); await sp.click('#lrSend'); await sp.waitForTimeout(500);
ok(/سؤال عن النسبة/.test(await text(tp, '#lrChat')) && new RegExp(st.full_name.split(' ')[0]).test(await text(tp, '#lrChat')), 'رسالة المتدرب تصل للمدرب باسمه الأول');
await tp.fill('#lrMsg', 'أهلًا بكم'); await tp.click('#lrSend'); await sp.waitForTimeout(500);
ok(/أهلًا بكم/.test(await text(sp, '#lrChat')), 'رسالة المدرب تصل للمتدرب');
await sp.click('#lrHand'); await tp.waitForTimeout(500); await tp.click('[data-lrt="hands"]');
ok(new RegExp(st.full_name.split(' ')[0]).test(await text(tp, '#lrHands')), 'اليد المرفوعة عند المدرب');
await sp.click('.lr-e[data-e="👏"]'); await tp.waitForSelector('.lr-fly', { timeout: 3000 }).then(() => ok(true, 'التفاعل يظهر عند المدرب')).catch(() => ok(false, 'التفاعل يظهر عند المدرب'));
// تحديث القاعة بين الضغط والإفلات (حدث media ← refresh) لا يُضيع ضغطة المتدرب
await sp.waitForFunction(() => !document.querySelector('.lr-e[data-e="👏"]').disabled); await tp.waitForFunction(() => !document.querySelector('.lr-fly'));
{ const n = (await data()).live_events.filter(e => e.kind === 'react').length, r = await (await sp.$('.lr-e[data-e="👏"]')).boundingBox();
  await sp.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await sp.mouse.down();
  await tp.evaluate(id => { const bc = new BroadcastChannel('sama-live'); bc.postMessage({ lecture_id: id, event: { id: 900001, kind: 'media', data: {} } }); }, lec.id); await sp.waitForTimeout(500);
  await sp.mouse.up(); await sp.waitForTimeout(500);
  ok((await data()).live_events.filter(e => e.kind === 'react').length === n + 1, 'تحديث القاعة أثناء الضغط لا يُضيع ضغطة المتدرب'); }
// المدرب يسمح بالمايك من قائمة الأيدي
await tp.click('[data-allow]'); await sp.waitForFunction(() => !document.querySelector('#lrMyMic')?.disabled, null, { timeout: 8000 }).then(() => ok(true, 'المدرب يفتح المايك للمتدرب')).catch(() => ok(false, 'المدرب يفتح المايك للمتدرب'));
ok(/ارفع يدك/.test(await text(sp, '#lrHand')), 'السماح يُنزل اليد');
await sp.click('#lrMyMic'); await sp.waitForTimeout(1500);
ok(/مايكي يعمل/.test(await text(sp, '#lrMyMic')), 'المتدرب يشغّل مايكه');
await tp.click('[data-lrt="people"]'); await tp.waitForTimeout(200);
await tp.click('#lrMics'); await tp.click('#lrMics'); await sp.waitForTimeout(1500);   // فتح للجميع ثم إغلاق الكل
ok(await sp.evaluate(() => !!document.querySelector('#lrMyMic')?.disabled), 'إغلاق كل المايكات يغلق مايك المتدرب');

// قسم آخر لا يرى البث
const gp = await ctx.newPage(); gp.on('pageerror', e => errs.push(e.message));
await login(gp, 'student', stG.phone); ok(!(await gp.$('.live-banner')), 'متدربة قسم آخر لا ترى البث'); await gp.close();

// الإنهاء والتسجيل
await tp.waitForTimeout(1500);
await tp.click('#lrEnd'); await tp.waitForFunction(() => document.querySelector('#liveRoom')?.dataset.state === 'done', null, { timeout: 8000 });
await sp.waitForFunction(() => document.querySelector('#liveRoom')?.dataset.state === 'done', null, { timeout: 10000 }).then(() => ok(true, 'المتدرب يرى انتهاء البث')).catch(() => ok(false, 'المتدرب يرى انتهاء البث'));
await tp.waitForTimeout(2000);
D = await data();
ok(D.lectures.find(l => l.id === lec.id).status === 'ended' && (D.lecture_parts || []).some(x => x.lecture_id === lec.id), 'انتهى البث ورُفع جزء التسجيل');
await tp.click('#lrClose'); await tp.waitForTimeout(2000);
ok(!(await tp.$('#liveRoom')) && !!(await tp.$('[data-lvplay]')), 'التسجيل في «تسجيلاتي» للمدرب');
await tp.click('[data-lvplay]'); await tp.waitForSelector('.lv-rec video', { timeout: 8000 }).catch(() => {});
ok(/^blob:/.test(await tp.getAttribute('.lv-rec video', 'src') || ''), 'تشغيل التسجيل');
await sp.click('#lrClose'); await sp.waitForTimeout(400);
ok(!(await sp.$('.live-banner')), 'لا إشارة خضراء بعد الانتهاء');
// جهاز بلا مشاركة شاشة (مثل iPad/iPhone): رسالة واضحة، والبث بالكاميرا بديلًا، والتنبيه فوق القاعة
{ const ip = await ctx.newPage(); ip.on('pageerror', e => errs.push(e.message)); ip.on('dialog', d => d.accept());
  await ip.addInitScript(() => { try { delete MediaDevices.prototype.getDisplayMedia; } catch(e){} try { localStorage.setItem('sama_fake_screen', '0'); } catch(e){} });
  await login(ip, 'teacher', T.phone); await ip.click('[data-tt="live"]'); await ip.waitForSelector('#lvF');
  await ip.fill('#lv-t', 'بث من جهاز لوحي'); await ip.selectOption('#lv-s', 's:كمي'); await ip.fill('#lv-d', riy(Date.now() - 2 * 60000)); await ip.fill('#lv-m', '60'); await ip.click('#lvS'); await ip.waitForTimeout(700);
  if (!(await ip.$('[data-lvroom]'))) { await ip.click('[data-tt="live"]'); await ip.waitForTimeout(400); }
  const rooms = await ip.$$('[data-lvroom]'); await rooms[rooms.length - 1].click(); await ip.waitForSelector('#liveRoom');
  ok(!!(await ip.$('#lrWait [data-noscreen]')) && !(await ip.$('#lrShare')) && !!(await ip.$('#lrCamGo')) && /حاسب/.test(await text(ip, '#lrWait')), 'جهاز بلا مشاركة شاشة: رسالة واضحة وزر البث بالكاميرا');
  ok(await ip.evaluate(() => +getComputedStyle(document.querySelector('#toast')).zIndex > +getComputedStyle(document.querySelector('#liveRoom')).zIndex), 'رسائل التنبيه تظهر فوق القاعة');
  await ip.click('#lrCamGo'); await ip.waitForFunction(() => document.querySelector('#liveRoom')?.dataset.state === 'on', null, { timeout: 8000 }).then(() => ok(true, 'البث بالكاميرا يبدأ البث')).catch(() => ok(false, 'البث بالكاميرا يبدأ البث'));
  ok(await ip.evaluate(() => !!document.querySelector('#lrScreen').srcObject && !document.querySelector('#lrReshare')), 'الكاميرا صورة البث الرئيسية');
  ok(await ip.evaluate(() => !document.querySelector('#lrCamB').disabled) && /الكاميرا تعمل/.test(await text(ip, '#lrCamB')) && !!(await ip.$('[data-cammode]')), 'زر الكاميرا يعمل في البث بالكاميرا مع توضيح مشاركة الشاشة');
  await ip.click('#lrCamB'); await ip.waitForTimeout(200);
  ok(/الكاميرا مغلقة/.test(await text(ip, '#lrCamB')) && await ip.evaluate(() => document.querySelector('#lrScreen').srcObject.getVideoTracks().every(t => !t.enabled)), 'إغلاق الكاميرا الرئيسية');
  await ip.click('#lrCamB');
  await ip.click('#lrEnd'); await ip.waitForFunction(() => document.querySelector('#liveRoom')?.dataset.state === 'done', null, { timeout: 8000 });
  await ip.click('#lrClose'); await ip.waitForTimeout(1500); ok(!(await ip.$('#liveRoom')), 'زر الإغلاق يعمل'); await ip.close(); }
// لوحة الشرح (الخطوة CM): تُفتح للتحضير، ملف PDF، القلم، وضع العرض، ثم البث، ثم حذف البث
{ const bp = await ctx.newPage(); bp.on('pageerror', e => errs.push(e.message)); bp.on('dialog', d => d.accept());
  await bp.addInitScript(() => { try { localStorage.setItem('sama_fake_screen', '0'); } catch(e){} });
  await login(bp, 'teacher', T.phone); await bp.click('[data-tt="live"]'); await bp.waitForSelector('#lvF');
  await bp.fill('#lv-t', 'شرح على اللوحة'); await bp.selectOption('#lv-s', 's:كمي'); await bp.fill('#lv-d', riy(Date.now() - 60000)); await bp.fill('#lv-m', '60'); await bp.click('#lvS'); await bp.waitForTimeout(700);
  if (!(await bp.$('[data-lvroom]'))) { await bp.click('[data-tt="live"]'); await bp.waitForTimeout(400); }
  const lb = (await data()).lectures.find(l => l.title === 'شرح على اللوحة');
  await bp.click(`[data-lvroom="${lb.id}"]`); await bp.waitForSelector('#liveRoom');
  ok(!!(await bp.$('#lrShare')) && !!(await bp.$('#lrBoardGo')), 'زر «لوحة الشرح» بجانب مشاركة الشاشة');
  await bp.click('#lrBoardGo'); await bp.waitForSelector('.lb-canvas');
  ok((await bp.getAttribute('#liveRoom', 'data-state')) === 'idle' && !!(await bp.$('#lrBoardStart')), 'اللوحة تُفتح للتحضير دون بدء البث');
  const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 300]>>endobj\n4 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 300]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF';
  await bp.setInputFiles('#lbFile', { name: 'شرح.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) });
  await bp.waitForFunction(() => /\/ 2$/.test(document.querySelector('#lbPg')?.textContent || ''), null, { timeout: 15000 }).then(() => ok(true, 'فتح ملف PDF في اللوحة بصفحاته')).catch(() => ok(false, 'فتح ملف PDF في اللوحة بصفحاته'));
  await bp.click('#lbNext'); ok(/^2 \//.test(await text(bp, '#lbPg')), 'تقليب الصفحات');
  const box = await bp.$('.lb-canvas').then(e => e.boundingBox());
  await bp.mouse.move(box.x + box.width * .3, box.y + box.height * .4); await bp.mouse.down(); await bp.mouse.move(box.x + box.width * .6, box.y + box.height * .5, { steps: 6 }); await bp.mouse.up();
  ok(await bp.evaluate(() => { const c = document.querySelector('.lb-canvas'), g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 1] < 60 && d[i + 2] < 60) return true; return false; }), 'الكتابة بالقلم على اللوحة');
  await bp.click('#lrPresent'); await bp.waitForTimeout(200);
  ok(await bp.evaluate(() => document.querySelector('#liveRoom').classList.contains('present') && getComputedStyle(document.querySelector('.lr-side')).display === 'none' && getComputedStyle(document.querySelector('.lr-head')).display === 'none'), 'وضع العرض يخفي المحادثة والأزرار');
  await bp.click('#lrPresentX'); await bp.waitForTimeout(200);
  ok(!(await bp.evaluate(() => document.querySelector('#liveRoom').classList.contains('present'))), 'الخروج من وضع العرض');
  await bp.click('#lrBoardStart'); await bp.waitForFunction(() => document.querySelector('#liveRoom')?.dataset.state === 'on', null, { timeout: 8000 }).then(() => ok(true, 'بدء البث من لوحة الشرح')).catch(() => ok(false, 'بدء البث من لوحة الشرح'));
  await sp.reload(); await sp.waitForSelector('.live-banner', { timeout: 6000 }).catch(() => {});
  if (await sp.$('.live-banner [data-livejoin]')) { await sp.click('.live-banner [data-livejoin]'); await sp.waitForSelector('#liveRoom'); }
  await sp.waitForFunction(() => { const v = document.querySelector('#lrScreen'); return v && v.srcObject && v.videoWidth > 0; }, null, { timeout: 15000 }).then(() => ok(true, 'المتدرب يشاهد لوحة الشرح')).catch(() => ok(false, 'المتدرب يشاهد لوحة الشرح'));
  await sp.click('#lrClose').catch(() => {});
  ok((await bp.$$('[data-lvdel]')).length === 0 || !(await bp.$(`[data-lvdel="${lb.id}"]`)), 'لا حذف أثناء البث');
  await bp.click('#lrEnd'); await bp.waitForFunction(() => document.querySelector('#liveRoom')?.dataset.state === 'done', null, { timeout: 8000 });
  await bp.waitForSelector('#lrDel'); await bp.click('#lrDel'); await bp.waitForTimeout(1500);
  const D2 = await data();
  ok(!(await bp.$('#liveRoom')) && !D2.lectures.some(l => l.id === lb.id) && !(D2.notifications || []).some(n => String(n.dedupe_key || '').startsWith('liveon:' + lb.id + ':')) && !(D2.lecture_parts || []).some(p => p.lecture_id === lb.id), 'حذف البث: المحاضرة والتسجيل وإشعار البدء');
  await bp.close(); }
ok(!errs.length, 'لا أخطاء' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close();
if (failed()) process.exit(1);
