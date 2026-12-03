// الخطوة CG: ثبات الاختبار تحت الضغط — الإجابات تُحفظ في الجهاز وتُعاد للخادم، والبدء والتسليم يعيدان المحاولة عند الخطأ العابر فقط
import { reporter } from './_server.mjs';
const { ok, failed } = reporter();
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const { quizSaver, withRetry, isTransient } = await import('../src/quiz_resilience.js');
const wait = ms => new Promise(r => setTimeout(r, ms));

ok(isTransient({ transient: true }) && isTransient(new Error('canceling statement due to statement timeout')) && isTransient(new Error('Failed to fetch')) && !isTransient(new Error('انتهى وقت الاختبار')), 'تمييز الخطأ العابر');

// الحافظ: فشل عابر ثم نجاح — لا تضيع الإجابة، والحالة تتدرج
{ let calls = 0; const got = {}, states = [];
  const sv = quizSaver({ assignment_id:'A', trainee_id:'T', status: s => states.push(s),
    send: async (q, v) => { calls++; if(calls === 1) throw Object.assign(new Error('timeout'), { transient: true }); got[q] = v; } });
  sv.set('q1', 2);
  ok(JSON.parse(mem.get('sama_qz_A_T')).answers.q1 === 2, 'الإجابة تُحفظ في الجهاز فورًا');
  await wait(3500);
  ok(got.q1 === 2 && sv.pending() === 0 && states.includes('retry') && states.at(-1) === 'saved', 'بعد تعطّل لحظي تُرسل الإجابة تلقائيًا');
  // إعادة فتح الصفحة: الإجابات تُستعاد من الجهاز
  const sv2 = quizSaver({ assignment_id:'A', trainee_id:'T', send: async () => {} });
  ok(sv2.answers().q1 === 2, 'إعادة فتح الصفحة تستعيد الإجابات');
  sv2.clear(); ok(!mem.has('sama_qz_A_T'), 'بعد التسليم تُمسح النسخة المحلية'); sv.stop(); }

// انتهاء الوقت: لا إعادة محاولة لا نهائية
{ let n = 0; const states = [];
  const sv = quizSaver({ assignment_id:'B', trainee_id:'T', status: s => states.push(s), send: async () => { n++; throw new Error('انتهى وقت الاختبار'); } });
  sv.set('q1', 1); sv.set('q2', 0); await wait(300);
  ok(n === 1 && states.at(-1) === 'closed', 'انتهاء الوقت يوقف الإرسال دون تكرار'); sv.clear(); }

// withRetry: يعيد العابر ويتوقف عند غيره
{ let n = 0; const r = await withRetry(async () => { if(++n < 3) throw Object.assign(new Error('x'), { transient: true }); return 'ok'; }, { tries: 5 });
  ok(r === 'ok' && n === 3, 'البدء/التسليم يعيد المحاولة حتى ينجح');
  let m = 0; try { await withRetry(async () => { m++; throw new Error('غير مصرح'); }); } catch(_){}
  ok(m === 1, 'الخطأ غير العابر لا يُعاد'); }

if (failed()) process.exit(1);
