/* الخطوة CG (طلب المالك 3 ديسمبر): ثبات الاختبار تحت الضغط.
   - الإجابات تُحفظ في الجهاز أولًا ثم تُرسل للخادم بطابور يعيد المحاولة تلقائيًا (لا تضيع إجابة إن تعطّل الاتصال لحظيًا).
   - البدء والتسليم يعيدان المحاولة عند الأخطاء العابرة بتأخير متزايد وعشوائي حتى لا يطرق الجميع الخادم في اللحظة نفسها.
   تعريفات فقط (لا شيفرة تُنفَّذ عند التحميل). */
export const isTransient = e => !!e && (e.transient === true || /timeout|fetch|network|upstream|terminated|Failed to fetch|57014|50[234]/i.test(String(e.message || e)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const backoff = (n, cap = 15000) => Math.min(cap, 1000 * 2 ** n) + Math.floor(Math.random() * 1000);

/* يعيد fn عند الخطأ العابر فقط؛ onWait(n) لإظهار «في الطابور» */
export async function withRetry(fn, { tries = 6, onWait } = {}){
  for(let n = 0; ; n++){
    try { return await fn(); }
    catch(e){ if(!isTransient(e) || n >= tries - 1) throw e; onWait?.(n + 1); await sleep(backoff(n)); }
  }
}

const KEY = (aid, tid) => `sama_qz_${aid}_${tid}`;
const load = k => { try { return JSON.parse(localStorage.getItem(k) || 'null') || { answers:{}, pending:[] }; } catch(_){ return { answers:{}, pending:[] }; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch(_){} };

/* حافظ إجابات اختبار واحد: set() يحفظ محليًا ويرسل؛ الفاشل يبقى معلّقًا ويُعاد؛ status(state) لتحديث المؤشر */
export function quizSaver({ assignment_id, trainee_id, send, status }){
  const k = KEY(assignment_id, trainee_id), st = load(k);
  let busy = false, timer = null, fails = 0, closed = false;
  const report = () => status?.(st.pending.length ? (fails ? 'retry' : 'saving') : 'saved');
  const flush = async () => {
    if(busy || closed) return; busy = true; clearTimeout(timer);
    while(st.pending.length && !closed){
      const q = st.pending[0];
      try { await send(q, st.answers[q]); st.pending.shift(); store(k, st); fails = 0; }
      catch(e){
        if(!isTransient(e)){ st.pending.shift(); store(k, st); if(/انتهى وقت/.test(e.message || '')){ closed = true; status?.('closed'); busy = false; return; } continue; }
        fails++; report(); timer = setTimeout(flush, backoff(Math.min(fails, 4))); busy = false; return;
      }
    }
    busy = false; report();
  };
  return {
    answers: () => ({ ...st.answers }),
    set(q, v){ st.answers[q] = v; st.pending = [...st.pending.filter(x => x !== q), q]; store(k, st); report(); flush(); },
    flush, pending: () => st.pending.length,
    clear(){ closed = true; clearTimeout(timer); try { localStorage.removeItem(k); } catch(_){} },
    stop(){ clearTimeout(timer); }
  };
}
