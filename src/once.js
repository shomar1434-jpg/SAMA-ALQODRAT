/* الخطوة DI (طلب المالك 25 ديسمبر): كل عملية تُنشئ سجلًا أو مبلغًا تتم مرة واحدة ↔ …_once_only.sql
   - ضغطتان متتابعتان بالمدخلات نفسها = نداء واحد (coalesce)، في الوضعين.
   - سحابيًا: مفتاح ثابت للمحاولة نفسها يُحفظ حتى يُعرف مصيرها؛ إن ضاع الرد أُعيدت المحاولة بالمفتاح نفسه، فيعيد الخادم النتيجة الأولى دون تنفيذ ثانٍ.
   - متى عُرف المصير (نجاح أو رفض) يُحذف المفتاح، فعملية جديدة مقصودة بالقيم نفسها تُنفَّذ.
   تعريفات فقط (لا شيفرة تُنفَّذ عند التحميل). */
import { backoff } from './quiz_resilience.js';

/* مطابقة لـ once_ops() في الخادم (يتحقق منها tests/once_only.mjs) */
export const ONCE_OPS = ['billing_op','admin_receive_payment','admin_add_payment','admin_confirm_payment','admin_refund','admin_void_refund','admin_cancel_order','admin_change_plan',
  'admin_cert_fee','admin_fix_order','admin_set_discount','admin_set_schedule','admin_save_expense','admin_void_expense','admin_review_order','admin_order_provisional','admin_save_order_meta',
  'admin_extend_subscription','admin_save_subscription','admin_import_legacy','admin_place_requests','admin_create_test_trainee','admin_cancel_sessions','admin_revoke_session_break',
  'admin_notify','admin_assistant_campaign','admin_save_question','admin_import_questions','admin_import_shared_bank','admin_save_slot','open_cohort','generate_daily_report',
  'register_trainee','register_subscription','request_custom_plan','order_report_transfer',
  'teacher_save_assignment','teacher_save_group','teacher_save_item','teacher_save_unit','teacher_save_lecture','teacher_save_question','teacher_copy_course','teacher_notify',
  'send_message','forum_post','student_start_attempt'];

const DOUBLE_TAP_MS = 1200, KEEP_MS = 30 * 60e3;   // المفتاح المعلّق يصلح نصف ساعة
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* بصمة قصيرة للمدخلات (لا تُحفظ البيانات نفسها في الجهاز) */
const hash = s => { let a = 0xdeadbeef, b = 0x41c6ce57; for(let i = 0; i < s.length; i++){ const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36); };
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16));

/* مفتاح المحاولة: واحد للعملية ومدخلاتها إلى أن يُعرف مصيرها */
const mem = new Map();
export function opKey(op, args){
  const id = 'sama_op_' + hash(op + '|' + JSON.stringify(args ?? null));
  const read = () => { let v = mem.get(id); if(!v) try { v = JSON.parse(sessionStorage.getItem(id) || 'null'); } catch(_){} return v && Date.now() - v.at < KEEP_MS ? v : null; };
  const write = v => { mem.set(id, v); try { sessionStorage.setItem(id, JSON.stringify(v)); } catch(_){} };
  const old = read(), v = old || { k:uuid(), at:Date.now(), unknown:false }; if(!old) write(v);
  return { key:v.k, wasUnknown:!!v.unknown, unknown:() => write({ ...v, unknown:true }), done:() => { mem.delete(id); try { sessionStorage.removeItem(id); } catch(_){} } };
}

export const lostReply = r => !!r?.error && ((r.status | 0) >= 500 || !r.status || r.error.code === '57014' || /timeout|failed to fetch|networkerror|upstream|terminated/i.test(r.error.message || ''));
const tellReplayed = () => { try { window.dispatchEvent(new CustomEvent('sama-replayed')); } catch(_){} };

/* يشغّل send(key) حتى يُعرف مصيره (3 محاولات)، وsend يعيد {data,error,status} كما في Supabase */
export async function runOnce(op, args, send, { tries = 3, wait = n => sleep(backoff(n, 4000)) } = {}){
  const k = opKey(op, args);
  for(let n = 0; ; n++){
    let r; try { r = await send(k.key); } catch(e){ r = { data:null, error:{ message:String(e?.message || e) }, status:0 }; }
    if(!lostReply(r)){ k.done(); if(!r.error && r.replayed && k.wasUnknown) tellReplayed(); return r; }
    k.unknown(); if(n >= tries - 1) return r; await wait(n);
  }
}

/* يغلّف rpc العميل: العمليات المذكورة تمر عبر once_op، والبقية كما هي. قبل تطبيق الترحيل يعود للنداء المباشر بلا إعادة تلقائية */
export function onceRpc(raw, opts){
  const ops = new Set(ONCE_OPS); let missing = false;
  return (name, args, o) => {
    // billing_op غلاف: العملية المقصودة داخله هي التي تُحدَّد (عرض الإيصال وإرفاقه لا يحتاجان ذلك)
    if(missing || !ops.has(name) || (name === 'billing_op' && !ops.has(args?.p_op))) return raw(name, args, o);
    return runOnce(name, args, async key => {
      const r = await raw('once_op', { p_key:key, p_op:name, p_args:args || {} });
      if(r.error && (r.error.code === 'PGRST202' || r.error.code === '42883')){ missing = true; return raw(name, args, o); }
      return r.error ? r : { ...r, data:r.data?.r ?? null, replayed:!!r.data?.replayed };
    }, opts);
  };
}

/* الضغط المزدوج: النداء نفسه بالمدخلات نفسها أثناء التنفيذ أو خلال لحظة من نجاحه يعيد النتيجة نفسها */
export function coalesce(store, names){
  const live = new Map();
  for(const m of names){ const fn = store[m]; if(typeof fn !== 'function' || fn._once) continue;
    const w = function(...a){ let id; try { id = m + '|' + JSON.stringify(a); } catch(_){ return fn.apply(this, a); }
      if(live.has(id)) return live.get(id);
      const p = Promise.resolve(fn.apply(this, a)); live.set(id, p);
      p.then(() => setTimeout(() => live.delete(id), DOUBLE_TAP_MS), () => live.delete(id)); return p; };
    w._once = true; store[m] = w; }
}
