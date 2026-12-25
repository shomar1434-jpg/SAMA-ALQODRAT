// الخطوة DI: كل عملية تُنشئ سجلًا أو مبلغًا تتم مرة واحدة (ضغط مزدوج، انقطاع بعد التنفيذ، إعادة المحاولة)
import fs from 'node:fs';
import { chromium } from 'playwright';
import { serveDist, reporter } from './_server.mjs';
import { ONCE_OPS, onceRpc, runOnce, coalesce, opKey } from '../src/once.js';
const { server, origin: U } = serveDist();
const { ok, failed } = reporter();

// القائمتان متطابقتان
const sql = fs.readdirSync('supabase/migrations').sort().map(f => fs.readFileSync('supabase/migrations/' + f, 'utf8')).filter(s => /function once_ops\(\)/.test(s)).pop();
const srv = [...sql.split('function once_ops()')[1].split('$$;')[0].matchAll(/'([a-z_]+)'/g)].map(m => m[1]).sort().join();
ok(srv === [...ONCE_OPS].sort().join(), 'قائمة الواجهة = once_ops في الخادم');

// خادم وهمي: ينفّذ مرة لكل مفتاح، وقد يضيع رده بعد التنفيذ
const mk = (drops = 0, missing = false) => { const log = new Map(), st = { paid:0, calls:[] };
  st.rpc = async (name, a) => { st.calls.push(name);
    if(name === 'once_op'){ if(missing) return { error:{ code:'PGRST202', message:'not found' }, status:404 };
      const rep = log.has(a.p_key); if(!rep){ if(a.p_args.p?.bad) return { error:{ code:'P0001', message:'المبلغ أكبر من المتبقي' }, status:400 }; st.paid += 500; log.set(a.p_key, { invoice:'INV-' + log.size }); }
      if(drops-- > 0) return { error:{ message:'TypeError: Failed to fetch' }, status:0 };
      return { data:{ r:log.get(a.p_key), replayed:rep }, error:null, status:200 }; }
    st.paid += 500; return { data:{ direct:true }, error:null, status:200 }; };
  return st; };
const fast = { wait:async () => {} }, pay = { p_id:'o1', p:{ amount:500 } };
let s = mk(1), f = onceRpc(s.rpc, fast), r = await f('admin_receive_payment', pay);
ok(!r.error && s.paid === 500 && r.data.invoice === 'INV-0' && s.calls.length === 2, 'ضاع الرد بعد التنفيذ: أُعيدت المحاولة والدفعة واحدة');
await f('admin_receive_payment', pay); ok(s.paid === 1000, 'دفعة ثانية مقصودة بالقيمة نفسها تُسجَّل');
s = mk(3); f = onceRpc(s.rpc, fast); let told = 0; globalThis.window = { dispatchEvent:() => told++ }; globalThis.CustomEvent ||= class {};
r = await f('admin_receive_payment', pay); ok(r.error && s.paid === 500, 'انقطاع طويل: يظهر الخطأ للمستخدم');
r = await f('admin_receive_payment', pay); ok(!r.error && s.paid === 500 && told === 1, 'ضغطة جديدة بعد الانقطاع لا تكرر الدفعة ويُبلَّغ المستخدم');
r = await f('admin_receive_payment', { ...pay, p:{ bad:1 } }); ok(/أكبر من المتبقي/.test(r.error.message) && s.calls.filter(x => x === 'once_op').length === 5, 'رفض الخادم يصل كما هو بلا إعادة');
s = mk(0, true); f = onceRpc(s.rpc, fast); r = await f('admin_receive_payment', pay); ok(r.data.direct && s.paid === 500, 'قبل تطبيق الترحيل يعمل النداء المباشر');
s = mk(); f = onceRpc(s.rpc, fast); await f('checkin', {}); await f('billing_op', { p_op:'admin_invoice_receipt', p_args:{} }); ok(s.calls.join() === 'checkin,billing_op', 'القراءة والعمليات الفريدة طبيعيًا تمر مباشرة');
const ids = []; let n = 0; await runOnce('ins:plans', { a:1 }, async k => { ids.push(k); return n++ ? { data:[{ id:k }], error:null, status:201 } : { error:{ message:'network' }, status:0 }; }, fast);
ok(ids.length === 2 && ids[0] === ids[1] && opKey('ins:plans', { a:1 }).key !== ids[0], 'الإضافة المباشرة بمعرّف ثابت، والجديد بمعرّف جديد');
let c = 0; const st = { async pay(){ c++; await 0; return c; }, async no(){ c++; throw new Error('x'); } }; coalesce(st, ['pay', 'no']);
const [a1, a2] = await Promise.all([st.pay(1), st.pay(1)]); await st.pay(1); ok(c === 1 && a1 === a2, 'النداءات المتطابقة المتزامنة نداء واحد'); await st.pay(2); ok(c === 2, 'مدخلات مختلفة تُنفَّذ');
await st.no().catch(() => {}); await st.no().catch(() => {}); ok(c === 4, 'الفاشل يُعاد مباشرة');
delete globalThis.window;

// الواجهة: نقرتان سريعتان على «استلام المبلغ» = فاتورة واحدة
const b = await chromium.launch(), p = await (await b.newContext({ viewport:{ width:1280, height:900 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(U + 'admin/#admin-orders'); await p.waitForTimeout(700); if(await p.$('[name=p]')){ await p.fill('[name=p]', '1234'); await p.click('#lf button'); await p.waitForTimeout(1200); }
const id = await p.evaluate(() => { const L = window.__SAMA__.LocalStore, D = L.data, t = D.trainees[0], sb = D.subscriptions.find(x => x.trainee_id === t.id) || D.subscriptions[0]; D.orders = D.orders || []; D.order_events = D.order_events || [];
  let o = D.orders.find(x => x.subscription_id === sb.id); if(!o){ o = { id:'ord-once', number:'SAMA-2026-009999', trainee_id:sb.trainee_id, kind:'plan', subscription_id:sb.id, title:'باقة', created_at:new Date().toISOString(), version:1 }; D.orders.push(o); }
  Object.assign(o, { events:o.events || [], total:1000, paid_amount:0, due_now:300, approval:'approved', payment:'unpaid', cancelled_at:null }); D.invoices = (D.invoices || []).filter(i => i.order_id !== o.id); L.save(); return o.id; });
await p.reload(); await p.waitForTimeout(600); await p.selectOption('#of-st', 'all'); await p.waitForTimeout(300); await p.click(`[data-oo="${id}"]`); await p.waitForSelector('#om-recv');
await p.fill('#opl-a0', '300'); await p.dblclick('#om-recv', { timeout:5000 }).catch(() => {}); await p.waitForTimeout(900);
const d = await p.evaluate(id => { const D = JSON.parse(localStorage.getItem('sama_qudrat_v4')); return { paid:D.orders.find(o => o.id === id).paid_amount, inv:D.invoices.filter(i => i.order_id === id).length }; }, id);
ok(d.paid === 300 && d.inv === 1, `نقرتان سريعتان = دفعة واحدة وفاتورة واحدة (${d.paid}، ${d.inv})`);
const two = await p.evaluate(async id => { const L = window.__SAMA__.LocalStore, f = { lines:[{ method:'cash', amount:100 }] }; await Promise.all([L.receivePayment(id, f), L.receivePayment(id, f), L.receivePayment(id, f)]); return L.data.orders.find(o => o.id === id).paid_amount; }, id);
ok(two === 400, 'ثلاثة نداءات متزامنة = دفعة واحدة'); ok(!errs.length, 'بلا أخطاء في الصفحة ' + errs.join());
await b.close(); server.close(); process.exit(failed() ? 1 : 0);
