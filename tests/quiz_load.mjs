// الخطوة CR: تخفيف الضغط وقت الاختبار الجماعي — لا استطلاع لصندوق الوارد أثناء الاختبار أو والتبويب مخفي،
// وتوقيع صور البنك مرة واحدة لكل مسار ومحفوظ في الجلسة
import { readFileSync } from 'node:fs';
import { reporter } from './_server.mjs';
const { ok, failed } = reporter();
const { inboxPaused, pollDelay, signCache } = await import('../src/load_guard.js');

const doc = (hidden, busy) => ({ hidden, querySelector: s => (busy && s === '[data-live-busy]') ? {} : null });
ok(!inboxPaused(doc(false, false)), 'الاستطلاع يعمل في الوضع العادي');
ok(inboxPaused(doc(false, true)), 'لا استطلاع أثناء اختبار مفتوح');
ok(inboxPaused(doc(true, false)), 'لا استطلاع والتبويب مخفي');
ok(pollDelay(10000, 3000, () => 0) === 7000 && pollDelay(10000, 3000, () => 1) === 13000, 'الفاصل موزَّع بين 7 و13 ثانية');

// التوقيع: طلبات متزامنة لنفس المسارات = طلب واحد
{ let calls = 0, asked = [];
  const sign = async paths => { calls++; asked.push(...paths); await new Promise(r => setTimeout(r, 30)); return Object.fromEntries(paths.map(p => [p, 'https://x/' + p + '?t=1'])); };
  const mem = new Map(); const storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const c = signCache({ sign, storage });
  const [a, b] = await Promise.all([c.ensure(['p1', 'p2']), c.ensure(['p2', 'p1', 'p1'])]);
  ok(calls === 1 && asked.length === 2, 'رسمتان متتاليتان لنفس الصور = طلب توقيع واحد');
  ok(a.p1 && b.p2 && a.p1 === b.p1, 'كل رسمة تأخذ الرابط الموقّع');
  await c.ensure(['p1']); ok(calls === 1, 'الرابط المحفوظ لا يُعاد توقيعه');
  const c2 = signCache({ sign, storage }); await c2.ensure(['p1', 'p2']);
  ok(calls === 1 && c2.get('p2'), 'بعد إعادة فتح الصفحة تُستعمل الروابط المحفوظة في الجلسة');
  let t = Date.now(); const c3 = signCache({ sign, storage, now: () => t + 6 * 3600e3 }); await c3.ensure(['p1']);
  ok(calls === 2, 'الرابط المنتهي يُجدَّد'); }

// فشل التوقيع لا يكسر العرض، والمحاولة التالية تعيده
{ let n = 0; const c = signCache({ sign: async p => { if(++n === 1) throw new Error('timeout'); return { [p[0]]: 'u' }; } });
  const r1 = await c.ensure(['q']); ok(r1.q === '', 'فشل التوقيع يعيد فارغًا دون خطأ');
  const r2 = await c.ensure(['q']); ok(r2.q === 'u' && n === 2, 'المحاولة التالية توقّع'); }

// الربط في الواجهة
const inbox = readFileSync(new URL('../src/inbox_ui.js', import.meta.url), 'utf8');
ok(/inboxPaused\(document\)/.test(inbox) && !/setInterval\(tick/.test(inbox), 'صندوق الوارد يتوقف أثناء الاختبار والتبويب مخفي');
const bank = readFileSync(new URL('../src/bank_media.js', import.meta.url), 'utf8');
ok(/signCache\(/.test(bank) && /sessionStorage/.test(bank), 'صور البنك تمر بذاكرة التوقيع');

if (failed()) process.exit(1);
