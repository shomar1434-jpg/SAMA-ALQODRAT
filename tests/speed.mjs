// الخطوة DL: كل الصفوف تصل (لا أول ألف فقط)، والصفحة العامة والبوابات لا تحمل شيفرة لوحة الإدارة، والنسخة الفعلية بلا شيفرة الوضع التجريبي
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import zlib from 'node:zlib'; import { execSync } from 'node:child_process';
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
import { allRows, AUTO_NOTES, ADMIN_TABLES, bundleRows } from '../src/paging.js';
const { ok, failed } = reporter();

/* 1) القراءة على دفعات: خادم وهمي يعيد 1000 صف كحد أقصى كما يفعل Supabase */
const fake = (n, { insertAt, failAt } = {}) => { const T = Array.from({ length:n }, (_, i) => ({ id:'r' + String(i).padStart(6, '0') })); let calls = 0;
  const build = () => { const b = { order(k){ b.k = k; return b; }, range(a, z){ calls++; if(failAt === calls) return Promise.resolve({ error:{ message:'x' } }); const data = T.slice(a, Math.min(z + 1, a + 1000));
    if(insertAt === calls) T.unshift({ id:'a-new' }); return Promise.resolve({ data }); } }; return b; };
  return { build, calls:() => calls }; };
for(const n of [0, 1, 999, 1000, 1001, 2686]){ const f = fake(n), r = await allRows(f.build); ok(r.data.length === n && new Set(r.data.map(x => x.id)).size === n, `تصل كل الصفوف: ${n} (${f.calls()} طلب)`); }
{ const r = await allRows(fake(1500, { insertAt:1 }).build); ok(new Set(r.data.map(x => x.id)).size === r.data.length && r.data.length >= 1500, 'صف يُضاف أثناء القراءة لا يكرر صفًا ولا يُسقطه'); }
{ const r = await allRows(fake(2500, { failAt:2 }).build); ok(r.error && !r.data, 'خطأ في أي دفعة يُعاد خطأً، لا بيانات ناقصة بصمت'); }
const d2 = fs.readFileSync(new URL('../src/data2.js', import.meta.url), 'utf8'), cloud = d2.slice(d2.indexOf('export const CloudStore'));
ok(![...cloud.matchAll(/\.limit\((\d+)\)/g)].some(m => +m[1] > 1000), 'لا حد أعلى من 1000 في قراءة واحدة (الخادم يقصّه بصمت)');
ok(/select\('id,trainee_id,cohort_id,att_date,/.test(cloud) && /select\('id,trainee_id,att_date,/.test(cloud), 'تغذية شاشة الباركود تحمل تاريخ الحضور');
ok(AUTO_NOTES.includes('session_soon'), 'التنبيهات الآلية لا تُحمَّل في لوحة الإدارة');
/* الخطوة DO: جداول لوحة الإدارة بنداء واحد، والقراءة المباشرة احتياط */
ok(/rpc\('admin_bundle'/.test(cloud) && /bundleRows\(bnd\.data/.test(cloud), 'لوحة الإدارة تحمّل جداولها بنداء واحد (admin_bundle)');
{ const dec = cloud.match(/const \[([\w,]+)\] = \(!bnd\.error/); ok(dec && dec[1].split(',').length === ADMIN_TABLES.length, 'ترتيب جداول النداء الواحد يطابق فكّها');
  const r = bundleRows({ programs:[{ id:1 }], settings:{ id:1 } }, { data:['q'] });
  ok(r.length === ADMIN_TABLES.length && r[ADMIN_TABLES.indexOf('programs')].data[0].id === 1 && r[ADMIN_TABLES.indexOf('settings')].data.id === 1
    && r[ADMIN_TABLES.indexOf('questions')].data[0] === 'q' && Array.isArray(r[ADMIN_TABLES.indexOf('orders')].data), 'bundleRows يعيد كل جدول في موضعه');
  ok(bundleRows({}, { data:[] })[ADMIN_TABLES.indexOf('settings')].error, 'غياب الإعدادات خطأ لا بيانات ناقصة بصمت'); }

/* 2) ما تحمّله كل صفحة */
const root = path.dirname(path.dirname(new URL(import.meta.url).pathname)), kb = (dir, page) => { const h = fs.readFileSync(path.join(dir, page, 'index.html'), 'utf8');
  const js = [...new Set([...h.matchAll(/assets\/[\w.-]+\.js/g)].map(m => m[0]))]; return { js, gz:js.reduce((s, f) => s + zlib.gzipSync(fs.readFileSync(path.join(dir, f))).length, 0) / 1024 }; };
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'sama-cloud-'));
execSync(`npx vite build --outDir ${out} --emptyOutDir`, { cwd:root, stdio:'pipe', env:{ ...process.env, VITE_SUPABASE_URL:'https://example.supabase.co', VITE_SUPABASE_ANON_KEY:'anon' } });
for(const [page, max, name] of [['', 150, 'الصفحة العامة'], ['student', 200, 'بوابة المتدرب'], ['teacher', 200, 'بوابة المدرب'], ['guardian', 200, 'بوابة ولي الأمر']]){ const r = kb(out, page);
  ok(!r.js.some(f => /views2_admin/.test(f)), `${name} لا تحمّل شيفرة لوحة الإدارة`); ok(r.gz < max, `${name}: شيفرتها ${Math.round(r.gz)}KB مضغوطة (الحد ${max})`); }
ok(!fs.readdirSync(path.join(out, 'assets')).filter(f => f.endsWith('.js')).some(f => fs.readFileSync(path.join(out, 'assets', f), 'utf8').includes('sama_qudrat_v4')), 'نسخة الموقع الفعلية بلا شيفرة الوضع التجريبي');
ok(!/views2_admin/.test(fs.readFileSync(path.join(out, 'sw.js'), 'utf8')), 'عامل الخدمة لا يحفظ شيفرة لوحة الإدارة في أجهزة الزوار');
fs.rmSync(out, { recursive:true, force:true });

/* 3) بنوك الأسئلة تُحمَّل في صفحتها */
const { server, origin } = serveDist(), b = await chromium.launch(), p = await b.newPage({ viewport:{ width:1280, height:900 } }), errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(origin + 'admin/#admin'); await p.waitForSelector('#pinF, #loginF, form'); await p.locator('input[type=password], input[inputmode=numeric]').first().fill('1234'); await p.keyboard.press('Enter'); await p.waitForSelector('.side');
const light = await p.evaluate(async () => { const S = window.__SAMA__.LocalStore; return { q:(await S.adminData({ questions:false })).questions.length, all:(await S.adminData()).questions.length }; });
ok(light.q === 0 && light.all > 0, 'الأسئلة لا تُحمَّل إلا حين تطلبها الصفحة');
await p.goto(origin + 'admin/#admin-bank'); await p.waitForSelector('#bf-q'); ok(await p.locator('#main .tb tbody tr').count() > 0, 'صفحة بنوك الأسئلة تعرض أسئلتها');
/* 4) ملف ناقص: إعادة تلقائية مرة، ثم رسالة بزر */
await p.goto(origin); await p.waitForSelector('.home'); await p.evaluate(() => { sessionStorage.setItem('sama_asset_reload', String(Date.now())); window.dispatchEvent(new Event('vite:preloadError', { cancelable:true })); });
ok(await p.locator('#lfGo').isVisible(), 'ملف لم يصل: رسالة وزر إعادة المحاولة بدل شاشة فارغة');
ok(!errs.length, 'لا أخطاء في الصفحة' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close(); server.close(); process.exit(failed() ? 1 : 0);
