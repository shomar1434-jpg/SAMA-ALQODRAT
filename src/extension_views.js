/* قسم «تمديد أو ترقية» في نافذة «تعديل الاشتراك» (الخطوة CY، طلب المالك 20 ديسمبر) ووسما المتدرب.
   الجلسات المضافة مجانية ولأي مسؤول، والترقية لأي مسؤول على طلب الشراء نفسه (تأكيد الاستلام لمدير النظام). */
import { $, esc, fmtNum, fmtDate } from './utils.js';
import { ic, toast } from './views2_head.js';
import { Store } from './data2.js';
import { planTotal, planName } from './qudurat.js';
import { planChangePreview, r2 } from './billing_logic.js';
import { MAX_EXTRA, extendPreview, subTags } from './extension_logic.js';
import { setBusy, toLatin } from './features.js';
import { isFull } from './billing_views.js';

export const tagsHtml = (D, s) => subTags(D, s).map(x => `<span class="pill ${x.tone}" data-subtag="${x.key}" style="margin-inline-start:6px">${esc(x.text)}</span>`).join('');

const orderOf = (D, s) => (D.orders || []).find(o => o.kind === 'plan' && o.subscription_id === s.id && !o.cancelled_at && o.approval !== 'rejected');

export function extUpHtml(D, s){
  const cur = (D.plans || []).find(p => p.id === s.plan_id), n = Number(s.extra_sessions) || 0, o = orderOf(D, s);
  const plans = (D.plans || []).filter(p => p.active !== false && p.mode !== 'remote' && p.status !== 'coming_soon' && p.id !== s.plan_id).sort((a, b) => planTotal(a) - planTotal(b));
  const extra = s.status === 'cancelled' ? '<p class="hint" style="margin:0">الاشتراك ملغى.</p>'
    : !s.start_date ? '<p class="hint" style="margin:0">تُضاف الجلسات بعد بدء الاشتراك (أول حضور أو تاريخ بداية).</p>'
    : `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn sm" id="sm-exP" aria-label="زيادة جلسة">${ic('plus')}</button>
        <output id="sm-exN" class="num" aria-live="polite" style="font-size:1.4rem;font-weight:600;min-width:2ch;text-align:center">${fmtNum(n)}</output>
        <button type="button" class="btn sm" id="sm-exM" aria-label="إنقاص جلسة">−</button>
        <span class="hint">جلسة مضافة بعد آخر يوم في الباقة حسب جدول ${s.section === 'girls' ? 'البنات' : 'البنين'}</span></div>
      <p class="hint" id="sm-exPv" style="margin:6px 0" data-expv></p>
      <div class="field" style="margin:0"><label for="sm-exR">السبب (اختياري)</label><input class="inp" id="sm-exR" maxlength="200" placeholder="تعويض، منحة…"></div>
      <div style="display:flex;justify-content:flex-end;margin-top:8px"><button type="button" class="btn sm pri" id="sm-exGo" disabled>${ic('check')} حفظ الجلسات المضافة</button></div>`;
  const up = !isFull() ? '<p class="hint" style="margin:0" data-upno>تغيير الباقة لمسؤول الفوترة والمالك ومدير النظام، ليتغير معها أمر الشراء.</p>'
    : !o ? '<p class="hint" style="margin:0">لا يوجد طلب شراء قائم لهذا الاشتراك؛ لا يمكن ترقيته من هنا.</p>'
    : `<div class="grid g2"><div class="field"><label for="sm-up">الباقة الجديدة</label><select class="inp" id="sm-up"><option value="">اختر</option>${plans.map(p => `<option value="${p.id}" data-t="${planTotal(p)}">${esc(planName(p))} — ${fmtNum(planTotal(p))} ريال</option>`).join('')}</select></div>
        <div class="field"><label for="sm-upt">الإجمالي الجديد (ريال)</label><input class="inp num" id="sm-upt" inputmode="decimal"></div>
        <div class="field" style="grid-column:1/-1"><label for="sm-upr">سبب الترقية</label><input class="inp" id="sm-upr" maxlength="200"></div></div>
      <p class="hint" id="sm-upPv" style="margin:4px 0">الباقة الحالية ${esc(planName(cur))} (${fmtNum(planTotal(cur))} ريال). تبقى بداية الاشتراك، وتُحسب النهاية للباقة الجديدة مع الجلسات المضافة، والفرق يُضاف مستحقًا على الطلب ويستلمه مدير النظام.</p>
      <div style="display:flex;justify-content:flex-end"><button type="button" class="btn sm pri" id="sm-upGo" disabled>${ic('check')} اعتماد الترقية</button></div>`;
  return `<fieldset class="card pad" id="smExt" style="grid-column:1/-1;margin:0"><legend style="font-weight:600;padding:0 6px">تمديد أو ترقية ${tagsHtml(D, s)}</legend>
    <h4 style="margin:0 0 6px;font-size:.95rem">الجلسات المضافة (مجانية)</h4>${extra}
    <hr style="border:0;border-top:1px solid var(--border);margin:12px 0">
    <h4 style="margin:0 0 6px;font-size:.95rem">ترقية الباقة</h4>${up}
    <div class="errtxt" id="smExE" role="alert"></div></fieldset>`;
}

export function bindExtUp(D, s, done){
  const E = m => { $('#smExE').textContent = m; };
  if($('#sm-exN')){ let n = Number(s.extra_sessions) || 0; const base = n;
    const draw = () => { $('#sm-exN').textContent = fmtNum(n); const pv = extendPreview(D, s, n);
      $('#sm-exPv').textContent = n === base ? `النهاية الحالية ${fmtDate(pv.old_end)}` : `النهاية ${fmtDate(pv.old_end)} ← ${fmtDate(pv.new_end)} (${pv.delta > 0 ? 'إضافة' : 'إنقاص'} ${fmtNum(Math.abs(pv.delta))} ${Math.abs(pv.delta) === 1 ? 'جلسة' : 'جلسات'})`;
      $('#sm-exGo').disabled = n === base; };
    $('#sm-exP').onclick = () => { if(n < MAX_EXTRA){ n++; draw(); } };
    $('#sm-exM').onclick = () => { if(n > 0){ n--; draw(); } };
    $('#sm-exGo').onclick = async e => { const b = e.currentTarget; E(''); setBusy(b, true, 'جارٍ الحفظ');
      try { const r = await Store.extendSubscription(s.id, n, $('#sm-exR').value); toast(`حُفظت الجلسات المضافة · النهاية ${fmtDate(r.end_date)}`); done(); }
      catch(x){ setBusy(b, false); E(x.message); } };
    draw(); }
  if($('#sm-up')){ const o = orderOf(D, s), cur = (D.plans || []).find(p => p.id === s.plan_id);
    const pv = () => { const ok = !!$('#sm-up').value; $('#sm-upGo').disabled = !ok; if(!ok) return;
      const paid = r2(o.paid_amount), d = r2(paid - r2(toLatin($('#sm-upt').value)));
      $('#sm-upPv').textContent = `المدفوع ${fmtNum(paid)} ريال · ${d > 0 ? `فائض ${fmtNum(d)} ريال (الاسترداد بأمر المالك)` : `المتبقي بعد الترقية ${fmtNum(-d)} ريال`}`; };
    $('#sm-up').onchange = () => { const opt = $('#sm-up').selectedOptions[0]; if($('#sm-up').value) $('#sm-upt').value = planChangePreview(o, planTotal(cur), +opt.dataset.t).total; pv(); };
    $('#sm-upt').oninput = pv;
    $('#sm-upGo').onclick = async e => { const b = e.currentTarget; E(''); setBusy(b, true, 'جارٍ الحفظ');
      try { await Store.changePlan(o.id, { plan_id:$('#sm-up').value, total:toLatin($('#sm-upt').value), reason:$('#sm-upr').value }); toast('تمت الترقية'); done(); }
      catch(x){ setBusy(b, false); E(x.message); } }; }
}
