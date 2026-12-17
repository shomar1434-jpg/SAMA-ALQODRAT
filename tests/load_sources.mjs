// الخطوة CQ: تخفيف مصادر الضغط على القاعدة (تأخير 5 ديسمبر) — لوحة الإدارة تعيد جلب الجداول المتغيّرة فقط،
// وشاشة الباركود لا تطلب وهي مخفية، والبوابات تتجاهل جداول الإدارة وتتوزع طلباتها
import { readFileSync } from 'node:fs';
import { reporter } from './_server.mjs';
import { newAdminCache, refreshAdminCache, adminTableSpecs, ADMIN_UNTRACKED_MS, ADMIN_ARCHIVE_MS } from '../src/admin_cache.js';
import { watchData } from '../src/data_sync.js';
import { ignoreChange } from '../src/live_refresh.js';
const { ok, failed } = reporter();
const sleep = ms => new Promise(r => setTimeout(r, ms));

// قاعدة وهمية: تعدّ طلبات كل جدول
let tables = {}, reads = {}, rpcs = 0, revFails = false;
const chain = table => {
  const res = async () => { reads[table] = (reads[table] || 0) + 1; return { data: table === 'settings' ? { id: 1 } : [{ id: table + '-1' }], error: null }; };
  const b = { order: () => b, limit: () => b, gte: () => b, neq: () => b, eq: () => b, then: (f, r) => res().then(f, r),
    single: async () => {
      if (table === 'app_data_revision') { if (revFails) return { data: null, error: { message: 'x' } }; return { data: { tables }, error: null }; }
      return res();
    } };
  return b;
};
const sb = { from: t => ({ select: () => chain(t) }), rpc: async () => { rpcs++; return { data: null, error: null }; } };
const check = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const all = adminTableSpecs(sb, '2026-12-06').length;
ok(all === 30, `لوحة الإدارة تقرأ ${all} جدولًا كما كانت`);

const C = newAdminCache(); let t0 = 1_000_000;
let got = await refreshAdminCache(sb, C, { today: '2026-12-06', now: t0, check });
ok(got.length === 30 && rpcs === 1, 'أول تحميل يجلب الجداول كلها وأرشفة الدفعات المنتهية مرة');
got = await refreshAdminCache(sb, C, { today: '2026-12-06', now: t0 + 8000, check });
ok(got.length === 0, 'تحديث بلا تغيّر (شاشة الباركود كل 8 ثوانٍ) لا يجلب أي جدول');
ok(rpcs === 1, 'أرشفة الدفعات لا تتكرر قبل 5 دقائق');
tables = { sub_attendance: 7, subscriptions: 7 };
got = await refreshAdminCache(sb, C, { today: '2026-12-06', now: t0 + 16000, check });
ok(got.sort().join() === 'sub_attendance,subscriptions', 'تحضير متدرب: يُجلب جدولا الحضور والاشتراكات فقط');
got = await refreshAdminCache(sb, C, { today: '2026-12-06', now: t0 + ADMIN_UNTRACKED_MS + 9000, check });
ok(got.sort().join() === 'checkin_attempts,notifications,teacher_contacts', 'الجداول بلا مشغّل تُجلب بعد مهلتها فقط');
await refreshAdminCache(sb, C, { today: '2026-12-06', now: t0 + ADMIN_ARCHIVE_MS + 1, check });
ok(rpcs === 2, 'أرشفة الدفعات تعود بعد 5 دقائق');
revFails = true;
got = await refreshAdminCache(sb, C, { today: '2026-12-06', now: t0 + ADMIN_ARCHIVE_MS + 2, check });
ok(got.length === 30, 'تعذّر قراءة الرقم = جلب كامل احتياطًا');
revFails = false;
got = await refreshAdminCache(sb, C, { today: '2026-12-07', now: t0 + ADMIN_ARCHIVE_MS + 3, check });
ok(got.length === 30, 'يوم جديد = جلب كامل (نوافذ التواريخ تتبع اليوم)');

// watchData يمرّر الجداول المتغيّرة
{ let calls = [], onPayload;
  const target = new EventTarget(), doc = new EventTarget(); doc.hidden = false;
  const channel = { on(e, f, cb) { onPayload = cb; return this; }, subscribe() { return this; } };
  const store = { mode: 'cloud', sb: { channel: () => channel, removeChannel() {},
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { version: 1, tables: { plans: 1 } } }) }) }) }) } };
  const stop = watchData(store, x => calls.push(x), { target, doc, pollMs: 100000 });
  await sleep(5);
  onPayload({ payload: { version: 2, tables: { plans: 1, sub_attendance: 2 } } });
  ok(JSON.stringify(calls[0]) === '["sub_attendance"]', 'التغيير يحمل اسم الجدول المتغيّر');
  onPayload({ payload: { version: 3 } });
  ok(calls[1] === null, 'خادم بلا خريطة الجداول = تحديث كامل');
  target.dispatchEvent(new Event('sama-data-changed'));
  ok(calls[2] === null, 'كتابة في التبويب نفسه = تحديث كامل');
  stop(); }

const ignore = new Set(['admins', 'device_sessions']);
ok(ignoreChange(['admins'], ignore) && ignoreChange(['admins', 'device_sessions'], ignore), 'تغيّر جداول الإدارة وحدها لا يعيد تحميل البوابة');
ok(!ignoreChange(['admins', 'sub_attendance'], ignore) && !ignoreChange(null, ignore) && !ignoreChange([], ignore) && !ignoreChange(['admins'], null), 'غير ذلك يعيد التحميل');

const portals = readFileSync(new URL('../src/portals.js', import.meta.url), 'utf8');
const { PORTAL_IGNORE, PORTAL_JITTER } = { PORTAL_IGNORE: portals.match(/PORTAL_IGNORE = new Set\(\[([^\]]+)\]/)[1], PORTAL_JITTER: +portals.match(/PORTAL_JITTER = (\d+)/)[1] };
ok(PORTAL_JITTER >= 6000, 'البوابات المفتوحة تتوزع طلباتها عشوائيًا (حتى 8 ثوانٍ)');
ok(!/'(sub_attendance|subscriptions|attendance|assignments|submissions|lectures|orders|trainees|notifications|messages)'/.test(PORTAL_IGNORE), 'البوابة لا تتجاهل جداول تعرضها');
const main = readFileSync(new URL('../src/views2_main.js', import.meta.url), 'utf8');
ok((main.match(/if\(document\.hidden\) return;[^\n]*\n?\s*const d=await Store\.adminData\(\)/g) || []).length === 2, 'شاشتا الباركود لا تطلبان البيانات وهما مخفيتان');
const mig = readFileSync(new URL('../supabase/migrations/20261206100000_revision_tables.sql', import.meta.url), 'utf8');
ok(/tables jsonb/.test(mig) && /revision_bumped/.test(mig) && /'draft'/.test(mig), 'الترحيل يبقي رفعًا واحدًا لكل معاملة ويتخطى المسودات');

if (failed()) { console.error(`\n${failed()} FAIL`); process.exit(1); }
console.log('\nload_sources OK');
