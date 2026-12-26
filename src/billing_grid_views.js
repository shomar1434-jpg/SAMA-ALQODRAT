/* =====================================================================
   «جدول الفوترة» #admin-billing (الخطوة DB، طلب المالك 24 ديسمبر): واجهة إدخال بأعمدة ملف الإكسل المشترك
   بين إدارة الفوترة ومديرة المركز. التعديل المباشر للاسم والجوالين، و«عمليات» لكل صف: استلام دفعة وإصدار فاتورتها،
   والخصم بالريال مع سبب مكتوب، وتغيير الباقة، والإلغاء والاسترداد بسبب مكتوب؛ كلها تُسجَّل باسم منفّذها.
   استيراد ملف Excel بمعاينة، والتصدير Excel وPDF، و«مستحقات 27» بتذكير واتساب بنص المالك.
   المنطق في src/billing_grid_logic.js، والملفات في src/xlsx_lite.js.
   ===================================================================== */
import { pageOf, moreHtml, bindMore } from './rows.js';
import { $, $$, esc, fmtNum, fmtShort, fmtDate, riyadhNow, matchPerson, scopeSelect, nameCmp, validSaudiId } from './utils.js';
import { ic, emptyBox, toast } from './views2_head.js';
import { Store } from './data2.js';
import { titleBar } from './ui_kit.js';
import { modal, closeModal } from './ui_kit.js';
import { AD, reloadAD } from './admin_state.js';
import { setBusy, toLatin } from './ui_kit.js';
import { docShell, printDocs } from './print_core.js';
import { EV_TXT } from './order_logic.js';
import { SECTIONS, sectionOfGender, planTotal, planName, subEnd } from './qudurat.js';
import { fixCheck } from './billing_logic.js';
import { shiftSessions } from './extension_logic.js';
import { waTo } from './absence_notify.js';
import { payHtml, bindPay, opsHtml, bindOps, isFull } from './billing_views.js';
import { checkCertFee } from './ledger_logic.js';
import { addMonth, firstDue, payEven, payAuto, payChunk } from './pay_schedule.js';
import { reviewsOfSub, REVIEW_KIND, decisionText } from './plan_review_logic.js';
import { needsReview, reviewCount, gridRows, gridTotals, KIND_TXT, nextDue, remindDate, dueRows, instMessage, heldReview, tierName, ROW_ST, ROW_TONE, parseBillingSheet, sheetSummary, exportRows, SHEET_HEAD } from './billing_grid_logic.js';
import { readXlsx, writeXlsx } from './xlsx_lite.js';

const BF = { q:'', sc:'all', st:'all', plan:'', sec:'', kind:'', rev:false };
const sar = v => `${fmtNum(v)} ريال`;
const today = () => riyadhNow().date;
const actorName = by => { if(!by || by === 'admin') return 'الإدارة'; if(by === 'trainee') return 'صاحب الطلب'; return (AD.actors || []).find(a => a.id === by)?.name || 'الإدارة'; };
export function download(blob, name){
  try { const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); toast(`نُزّل ${name}`); }
  catch(e){ toast('تعذّر التنزيل هنا'); }
}
const filtered = rows => rows.filter(r => (BF.st === 'all' || (BF.st === 'due' ? r.remaining > 0 && r.status !== 'cancelled' : r.status === BF.st))
  && (!BF.rev || needsReview(AD, r)) && (!BF.kind || r.kind === BF.kind) && (!BF.plan || r.plan_id === BF.plan) && (!BF.sec || r.section === BF.sec) && matchPerson(BF.sc, BF.q, r.t, r.t.guardian_phone, r.o.number, r.plan_name));

export function pageBilling(){
  const d = today(), due = nextDue(d), all = gridRows(AD, d).sort((a, b) => nameCmp(a.name, b.name)), list = filtered(all), t = gridTotals(list, due);
  const plans = (AD.plans || []).filter(p => p.mode === 'in_person').sort((a, b) => (a.sort || 0) - (b.sort || 0));
  const dueN = dueRows(AD, due).length;
  $('#main').innerHTML = titleBar(`${ic('wallet')}قسم الفوترة`, 'جدول <em>الفوترة</em>', 'صف لكل اشتراك بأعمدة ملف الإكسل المشترك. عدّل الاسم والجوالين مباشرة، ومن «عمليات» استلم الدفعات وأصدر الفواتير وأضف الخصم بسببه وألغِ أو استرد. كل عملية تُسجَّل باسم منفّذها. استحقاق القسط يوم 27 من كل شهر، والتذكير يوم 26.') +
    reviewBanner() + `<div class="grid g4" style="margin-bottom:14px" id="bgCards">${[['الاشتراكات', fmtNum(t.count), 'g'], ['المدفوع', sar(t.paid), 'ok'], ['المتبقي', sar(t.remaining), 'bad'], [`مستحقات ${fmtShort(due)} (${fmtNum(dueN)})`, sar(t.dueAmount), 'warn']]
      .map(([k, v, c]) => `<div class="card pad ostat"><span class="hint"><span class="pill dot ${c}" aria-hidden="true" style="padding:0 4px;margin-inline-end:4px"></span>${k}</span><b class="num">${v}</b></div>`).join('')}</div>
    <div class="filters" style="margin-bottom:10px">
      <button class="btn pri sm" id="bgNew">${ic('plus')} صف جديد</button>
      <button class="btn sm" id="bgCert">${ic('award')} رسوم شهادة</button>
      <button class="btn sm" id="bgImp">${ic('upload')} استيراد إكسل</button>
      <button class="btn sm" id="bgX" ${list.length ? '' : 'disabled'}>${ic('download')} تصدير إكسل</button>
      <button class="btn sm" id="bgP" ${list.length ? '' : 'disabled'}>${ic('form')} PDF</button>
      <button class="btn sm" id="bgDue">${ic('bell')} مستحقات ${fmtShort(due)} (${fmtNum(dueN)})</button></div>
    <div class="filters">
      <div class="field" style="margin:0;flex:1;min-width:200px"><label for="bg-q">بحث</label><input class="inp" id="bg-q" type="search" placeholder="الاسم أو السجل المدني أو الجوال أو رقم الطلب" value="${esc(BF.q)}"></div>${scopeSelect('bg-sc', BF.sc)}
      <div class="field" style="margin:0"><label for="bg-s">الحالة</label><select class="inp" id="bg-s">${[['all', 'الكل'], ['due', 'عليه متبقٍ'], ...Object.entries(ROW_ST)].map(([k, v]) => `<option value="${k}" ${BF.st === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field" style="margin:0"><label for="bg-k">الخدمة</label><select class="inp" id="bg-k"><option value="">الكل</option>${Object.entries(KIND_TXT).map(([k, v]) => `<option value="${k}" ${BF.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field" style="margin:0"><label for="bg-p">الباقة</label><select class="inp" id="bg-p"><option value="">كل الباقات</option>${plans.map(p => `<option value="${p.id}" ${BF.plan === p.id ? 'selected' : ''}>${esc(tierName(p))}</option>`).join('')}</select></div>
      <div class="field" style="margin:0"><label for="bg-sec">القسم</label><select class="inp" id="bg-sec"><option value="">القسمان</option>${Object.entries(SECTIONS).map(([k, v]) => `<option value="${k}" ${BF.sec === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    ${list.length ? `<div class="card rv"><div class="tblwrap"><table class="tb bg-t" id="bgT"><thead><tr><th>اسم المتدرب رباعيًا</th><th>السجل المدني</th><th>الباقة</th><th>تاريخ الاشتراك</th><th>مبلغ الباقة</th><th>الخصم</th><th>الدفعة المقدمة</th><th>المدفوع</th><th>المتبقي</th><th>الأقساط المتبقية</th><th>مبلغ القسط</th><th>جوال المتدرب</th><th>جوال ولي الأمر</th><th>القسط القادم</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${pageOf('billing', list, BF).map(r => `<tr data-bgid="${r.id}">
        <td><input class="inp bg-in" data-bf="full_name" data-t="${r.t.id}" value="${esc(r.name)}" aria-label="اسم المتدرب" maxlength="80"></td>
        <td class="num" dir="ltr">${esc(r.nid)}</td><td>${esc(r.plan_name)}${revBadge(r)}<div class="hint">${r.kind === 'plan' ? esc(SECTIONS[r.section] || '') : `<span class="pill info" data-kind="${r.kind}">${KIND_TXT[r.kind]}</span>`}</div></td><td class="num">${r.date ? fmtShort(r.date) : '—'}</td>
        <td class="num">${fmtNum(r.amount)}</td><td class="num">${r.discount ? `<span title="${esc(r.discount_note)}">${fmtNum(r.discount)}</span>` : '—'}</td><td class="num">${fmtNum(r.advance)}</td>
        <td class="num"><b>${fmtNum(r.paid)}</b></td><td class="num" data-rem>${fmtNum(r.remaining)}</td><td class="num">${fmtNum(r.inst_left)}</td><td class="num">${r.inst_amount ? fmtNum(r.inst_amount) : '—'}</td>
        <td><input class="inp bg-in num" data-bf="phone" data-t="${r.t.id}" value="${esc(r.phone)}" dir="ltr" inputmode="numeric" maxlength="10" aria-label="جوال المتدرب"></td>
        <td><input class="inp bg-in num" data-bf="guardian_phone" data-t="${r.t.id}" value="${esc(r.guardian_phone)}" dir="ltr" inputmode="numeric" maxlength="10" aria-label="جوال ولي الأمر" placeholder="05XXXXXXXX"></td>
        <td class="num">${r.next_due ? fmtShort(r.next_due) : '—'}${r.late ? '<div class="hint"><span class="pill bad">متأخرة</span></div>' : ''}</td><td><span class="pill dot ${ROW_TONE[r.status]}">${ROW_ST[r.status]}</span></td>
        <td><button class="btn sm" data-bgop="${r.id}">${ic('wallet')} عمليات</button></td></tr>`).join('')}</tbody>
      <tfoot><tr><th colspan="4">الإجمالي (${fmtNum(t.count)})</th><th class="num">${fmtNum(t.amount)}</th><th class="num">${fmtNum(t.discount)}</th><th></th><th class="num">${fmtNum(t.paid)}</th><th class="num">${fmtNum(t.remaining)}</th><th colspan="7"></th></tr></tfoot></table></div>${moreHtml('billing')}</div>`
      : emptyBox(all.length ? 'لا صفوف بهذه التصفية' : 'لا توجد اشتراكات بعد', all.length ? '' : 'أضف صفًا جديدًا أو استورد ملف الإكسل.')}`;
  bindMore('billing', pageBilling);
  const set = (k, v) => { BF[k] = v; pageBilling(); };
  let qT; $('#bg-q').oninput = e => { BF.q = e.target.value; clearTimeout(qT); qT = setTimeout(() => { pageBilling(); const el = $('#bg-q'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 300); };
  $('#bg-sc').onchange = e => set('sc', e.target.value); $('#bg-s').onchange = e => set('st', e.target.value); $('#bg-p').onchange = e => set('plan', e.target.value); $('#bg-sec').onchange = e => set('sec', e.target.value); $('#bg-k').onchange = e => set('kind', e.target.value);
  $('#bgNew').onclick = newRowModal; if($('#bgRev')) $('#bgRev').onclick = () => { BF.rev = !BF.rev; pageBilling(); }; $('#bgCert').onclick = () => certFeeModal(); $('#bgImp').onclick = importModal; $('#bgDue').onclick = () => dueModal(due);
  $('#bgX').onclick = () => download(writeXlsx(exportRows(list), 'الفوترة'), `sama-billing-${d}.xlsx`);
  $('#bgP').onclick = () => printDocs([gridDoc(list, d)], 'جدول الفوترة');
  $$('[data-bgop]').forEach(b => b.onclick = () => billingCard(b.dataset.bgop));
  $$('.bg-in').forEach(inp => {
    const was = inp.value;
    if(inp.dataset.bf !== 'full_name') inp.addEventListener('input', () => { inp.value = toLatin(inp.value).replace(/\D/g, ''); });
    inp.addEventListener('change', async () => { const f = inp.dataset.bf, v = f === 'full_name' ? inp.value.trim().replace(/\s+/g, ' ') : inp.value;
      if(v === was) return;
      if(f === 'full_name' && v.split(' ').length < 3){ inp.value = was; return toast('اكتب الاسم الثلاثي على الأقل'); }
      if(f !== 'full_name' && !/^05\d{8}$/.test(v)){ inp.value = was; return toast('رقم الجوال 10 أرقام يبدأ بـ05'); }
      inp.setAttribute('aria-busy', 'true');
      try { await Store.saveTrainee(inp.dataset.t, { [f]:v }); await reloadAD(); toast('حُفظ التعديل'); pageBilling(); }
      catch(x){ inp.value = was; inp.removeAttribute('aria-busy'); toast(x.message); } });
  });
}

/* ---------- بطاقة الصف: العمليات ---------- */
const openRevOf = r => r.s ? reviewsOfSub(AD, r.s.id).filter(x => x.status === 'open') : [];
const revBadge = r => openRevOf(r).map(x => `<span class="pill warn" data-planrev="${x.id}" style="margin-inline-start:4px">${REVIEW_KIND[x.kind]}</span>`).join('')
  + (r.mis ? `<span class="pill bad" data-mismatch style="margin-inline-start:4px" title="${esc(r.mis.why)}">أمر الشراء لا يطابق الباقة</span>` : '');
function reviewBanner(){
  const n = reviewCount(AD), bd = $('.side [data-revn]'); if(bd){ if(n) bd.textContent = fmtNum(n); else bd.remove(); }
  if(!n){ BF.rev = false; return ''; }
  return `<div class="card pad" data-planrev-banner style="margin-bottom:12px;border-inline-start:4px solid var(--warning);display:flex;gap:10px;align-items:center;flex-wrap:wrap">
    <span style="flex:1;min-width:220px"><b>حسابات تحتاج مراجعة مالية: ${fmtNum(n)}</b><br><span class="hint">فروق بين كشف المركز والنظام، أو أمر شراء لا يطابق باقته. افتح «عمليات» أمام الاسم وصحّح الباقة وأمر الشراء معًا أو أغلق الملاحظة بقرار.</span></span>
    <button class="btn sm" id="bgRev" aria-pressed="${BF.rev}">${BF.rev ? 'عرض كل الصفوف' : 'عرض الحسابات للمراجعة'}</button></div>`;
}
function reviewHtml(r){
  const list = r.s ? reviewsOfSub(AD, r.s.id) : []; if(!list.length) return '';
  const cur = r.plan_name;
  return `<h4 class="ord-sec">${ic('alert')} ملاحظات المراجعة</h4>${list.map(x => `<div class="card pad" data-revbox="${x.id}" style="margin-bottom:8px;${x.status === 'open' ? 'border-inline-start:4px solid var(--warning)' : ''}">
      <b>${REVIEW_KIND[x.kind]}</b> <span class="hint">${esc(x.source || '')}</span>
      <dl class="ord-dl" style="margin:6px 0"><dt>في الكشف</dt><dd>${esc(x.file_value || '—')}</dd><dt>في النظام</dt><dd>${x.kind === 'status' ? esc(r.s?.status === 'cancelled' ? 'ملغى' : 'قائم') : x.kind === 'payment' ? `المدفوع ${sar(r.o.paid_amount)} · المتبقي ${sar((+r.o.total || 0) - (+r.o.paid_amount || 0))}` : esc(cur)}</dd>${x.note ? `<dt>ملاحظة</dt><dd>${esc(x.note)}</dd>` : ''}</dl>
      ${x.status === 'open' ? `<div class="field" style="margin:0 0 6px"><label for="rv-n-${x.id}">ملاحظة المراجعة <i>*</i></label><input class="inp" id="rv-n-${x.id}" maxlength="300" placeholder="${x.kind === 'payment' ? 'مثل: راجعت الإيصال، المدفوع صحيح' : 'مثل: راجعت إيصال الاشتراك، الباقة صحيحة'}"></div>
        <div class="errtxt" id="rv-e-${x.id}" role="alert"></div>
        <div class="ord-acts"><button class="btn sm pri" data-revok="${x.id}" data-dec="kept">${ic('check')} ${decisionText(x.kind, 'kept')}</button>
          ${x.kind !== 'status' ? `<button class="btn sm" data-revok="${x.id}" data-dec="changed">${decisionText(x.kind, 'changed')}</button><span class="hint">${x.kind === 'payment' ? 'صحّح المدفوع أولًا من عمليات البطاقة، ثم أغلق الملاحظة.' : 'أو صحّح الباقة من «تصحيح الباقة وأمر الشراء» أعلاه فتُغلق الملاحظة معه.'}</span>` : ''}</div>`
      : `<p class="hint" style="margin:0"><span class="pill dot ok">${decisionText(x.kind, x.status)}</span> ${esc(x.resolve_note)} · ${esc((AD.actors || []).find(a => a.id === x.resolved_by)?.name || '')}</p>`}</div>`).join('')}`;
}
/* تصحيح الباقة وأمر الشراء معًا (الخطوة DH): لإدارة الفوترة والمالك ومدير النظام ↔ admin_fix_order */
function fixHtml(r){
  if(!isFull() || r.kind !== 'plan' || !r.s || r.s.status === 'cancelled' || r.o.cancelled_at || !(r.mis || openRevOf(r).some(x => x.kind === 'plan'))) return '';
  const plans = (AD.plans || []).filter(p => p.active !== false && p.mode !== 'remote' && p.status !== 'coming_soon').sort((a, b) => (a.sort || 0) - (b.sort || 0)), known = !r.mis && +r.o.discount > 0;
  return `<div class="card pad" id="fixBox" style="margin:8px 0;border-inline-start:4px solid var(--danger)"><h4 style="margin:0 0 6px">${ic('edit')} تصحيح الباقة وأمر الشراء</h4>
    ${r.mis ? `<p class="hint" style="margin:0 0 8px">${esc(r.mis.why)}.</p>` : ''}
    <div class="grid g2"><div class="field"><label for="fx-pl">الباقة الصحيحة <i>*</i></label><select class="inp" id="fx-pl"><option value="">اختر حسب الإيصال</option>${plans.map(p => `<option value="${p.id}">${esc(planName(p))} — ${fmtNum(planTotal(p))} ريال${p.id === r.plan_id ? ' (الحالية)' : ''}</option>`).join('')}</select></div>
      <div class="field"><label for="fx-ds">الخصم بالريال (إن وُجد)</label><input class="inp num" id="fx-ds" inputmode="decimal" placeholder="0" value="${known ? r.o.discount : ''}"></div>
      <div class="field"><label for="fx-dn">سبب الخصم</label><input class="inp" id="fx-dn" maxlength="200" value="${known ? esc(r.o.discount_note || '') : ''}" placeholder="مثل: عرض اليوم الوطني"></div>
      <div class="field"><label for="fx-rs">سبب التصحيح <i>*</i></label><input class="inp" id="fx-rs" maxlength="200" placeholder="مثل: الإيصال يثبت الباقة الذهبية"></div></div>
    ${r.s.start_date ? `<fieldset class="field" style="margin:0"><legend>مدة الاشتراك</legend>
      <label class="check"><input type="radio" name="fxd" value="keep" checked> إبقاء النهاية الحالية ${r.s.end_date ? fmtDate(r.s.end_date) : '—'}</label>
      <label class="check"><input type="radio" name="fxd" value="plan"> تعديل النهاية حسب الباقة المختارة <b id="fxEnd"></b></label></fieldset>` : ''}
    <p class="hint" id="fxPv" aria-live="polite" style="margin:6px 0"></p><div class="errtxt" id="fxE2" role="alert"></div>
    <div class="ord-acts"><button class="btn sm pri" id="fxGo" disabled>${ic('check')} اعتماد التصحيح</button></div></div>`;
}
function bindFix(r, run){
  if(!$('#fixBox')) return; const val = q => $(q).value, dsc = () => toLatin(val('#fx-ds')).replace(/[^\d.]/g, '') || '0', plan = () => (AD.plans || []).find(p => p.id === val('#fx-pl'));
  const pv = () => { const p = plan(); $('#fxGo').disabled = !p; $('#fxE2').textContent = ''; if(!p){ $('#fxPv').textContent = ''; if($('#fxEnd')) $('#fxEnd').textContent = ''; return; }
    const total = Math.max(0, Math.round((planTotal(p) - +dsc()) * 100) / 100), d = Math.round((total - r.paid) * 100) / 100;
    $('#fxPv').textContent = `أمر الشراء ${sar(r.o.total)} ← ${sar(total)} · المدفوع ${sar(r.paid)} (لا يتغير) · ${d >= 0 ? `المتبقي ${sar(d)}` : `فائض ${sar(-d)} للمتدرب`}`;
    if($('#fxEnd')) $('#fxEnd').textContent = fmtDate(endOf(p)); };
  /* إدارة الفوترة لا يصله جدول الجلسات: تُعرض نهاية الباقة قبل الجلسات المضافة، والخادم يضيفها */
  const endOf = p => { const e = subEnd(p, r.s.start_date), x = +r.s.extra_sessions || 0; return x && (AD.schedule_templates || []).length ? shiftSessions(AD, r.s.section, e, x) : e; };
  $('#fx-pl').onchange = pv; $('#fx-ds').oninput = pv;
  $('#fxGo').onclick = e => { const p = plan(), f = { plan_id:p.id, discount:dsc(), discount_note:val('#fx-dn'), reason:val('#fx-rs'), dates:$('[name=fxd]:checked')?.value || 'keep' };
    try { fixCheck(f, planTotal(p)); } catch(x){ $('#fxE2').textContent = x.message; return; }
    run(e.currentTarget, () => Store.fixOrder(r.o.id, f), 'صُحّحت الباقة وأمر الشراء'); };
}
/* توزيع المتبقي على الشهور (الخطوة DE، قرار المالك): مبلغ كل شهر بيد إدارة الفوترة، والمجموع = المتبقي */
const monthTxt = due => new Date(due + 'T12:00:00Z').toLocaleDateString('ar-SA-u-ca-gregory', { month:'long', year:'numeric', timeZone:'UTC' });
function schedHtml(r){
  if(r.kind !== 'plan' || !(r.remaining > 0) || r.o.cancelled_at || !isFull()) return '';
  return `<h4 class="ord-sec">توزيع الدفعات على الشهور</h4><div data-sched>
    <p class="hint" style="margin:0 0 8px">الاستحقاق يوم 27 من كل شهر. عدّل الشهر أو المبلغ، على أن يساوي المجموع المتبقي (${sar(r.remaining)}).</p>
    <div id="scRows"></div>
    <div class="ord-acts" style="margin:8px 0"><button type="button" class="btn sm" id="scAdd">${ic('plus')} إضافة شهر</button>
      <label for="sc-n" class="hint">توزيع متساوٍ على</label><select class="inp" id="sc-n" style="width:auto"><option value="">اختر</option>${[1, 2, 3, 4, 5, 6, 8, 10, 12].map(n => `<option value="${n}">${n === 1 ? 'شهر واحد' : n === 2 ? 'شهرين' : n <= 10 ? `${fmtNum(n)} أشهر` : `${fmtNum(n)} شهرًا`}</option>`).join('')}</select>
      <button type="button" class="btn sm" id="scAuto">التوزيع التلقائي</button></div>
    <div class="ord-acts"><span id="scSum" role="status" style="flex:1;min-width:200px"></span><button type="button" class="btn sm pri" id="scSave">${ic('check')} حفظ التوزيع</button></div></div>`;
}
function bindSched(r, run){
  if(!$('[data-sched]')) return;
  const f = firstDue(today()), low = r.pays[0]?.due < f ? r.pays[0].due : f; let rows = r.pays.map(x => ({ ...x }));
  const months = Array.from({ length:25 }, (_, i) => addMonth(low.slice(0, 7) < today().slice(0, 7) ? addMonth(today(), 0) : low, i));
  const num = v => +toLatin(String(v)).replace(/[^\d.]/g, '') || 0, sum = () => Math.round(rows.reduce((a, x) => a + (+x.amount || 0), 0) * 100) / 100;
  const total = () => { const s = sum(), df = Math.round((r.remaining - s) * 100) / 100, dup = new Set(rows.map(x => x.due)).size !== rows.length;
    $('#scSum').innerHTML = `المجموع <b class="num">${sar(s)}</b> من ${sar(r.remaining)} ${dup ? '<span class="pill bad">شهر مكرر</span>' : df === 0 ? '<span class="pill ok">مطابق</span>' : df > 0 ? `<span class="pill warn">باقٍ ${sar(df)}</span>` : `<span class="pill bad">زائد ${sar(-df)}</span>`}`;
    $('#scSave').disabled = df !== 0 || dup || !rows.length || rows.some(x => !(x.amount > 0)); };
  const draw = () => { $('#scRows').innerHTML = rows.map((x, i) => `<div data-sc="${i}" style="display:flex;gap:8px;align-items:center;margin-bottom:6px">
      <select class="inp" data-scm="${i}" aria-label="شهر الدفعة ${i + 1}" style="flex:1.4;min-width:0">${[...new Set([x.due, ...months])].sort().map(m => `<option value="${m}" ${m === x.due ? 'selected' : ''}>${monthTxt(m)}</option>`).join('')}</select>
      <input class="inp num" data-sca="${i}" aria-label="مبلغ الدفعة ${i + 1}" inputmode="decimal" value="${x.amount || ''}" style="flex:1;min-width:0"><button type="button" class="btn sm" data-scx="${i}" aria-label="حذف الدفعة ${i + 1}" ${rows.length === 1 ? 'disabled' : ''}>${ic('x')}</button></div>`).join('');
    $$('[data-scm]').forEach(e => e.onchange = () => { rows[+e.dataset.scm].due = e.value; rows.sort((a, b) => a.due.localeCompare(b.due)); draw(); });
    $$('[data-sca]').forEach(e => e.oninput = () => { rows[+e.dataset.sca].amount = num(e.value); total(); });
    $$('[data-scx]').forEach(e => e.onclick = () => { rows.splice(+e.dataset.scx, 1); draw(); }); total(); };
  $('#scAdd').onclick = () => { const l = rows.length ? rows[rows.length - 1].due : ''; rows.push({ due:l && addMonth(l) > f ? addMonth(l) : f, amount:Math.max(0, Math.round((r.remaining - sum()) * 100) / 100) }); draw(); };
  $('#sc-n').onchange = e => { if(e.target.value){ rows = payEven(r.remaining, f, +e.target.value); draw(); } };
  $('#scAuto').onclick = () => { rows = payAuto(r.remaining, f, payChunk(r.plan?.installment_amount)); draw(); };
  $('#scSave').onclick = e => run(e.currentTarget, () => Store.setSchedule(r.o.id, rows), 'حُفظ توزيع الدفعات');
  draw();
}
function billingCard(orderId){
  const d = today(), r = gridRows(AD, d).find(x => x.id === orderId); if(!r) return;
  const o = r.o, held = heldReview(AD, o.subscription_id), msg = () => instMessage({ name:r.name, plan:r.plan_name, amount:r.inst_amount || r.remaining, due:r.next_due || nextDue(d) });
  const wa = r.kind !== 'plan' || held ? '' : [['guardian', r.guardian_phone, 'لولي الأمر']].map(([to, ph, l]) => { const u = r.remaining > 0 && waTo(ph, msg(to)); return u ? `<a class="btn sm" target="_blank" rel="noopener" href="${u}">${ic('send')} ${l}</a>` : ''; }).join('');
  const ops = opsHtml(o).replace(/(<h4 class="ord-sec">)\d\. /g, '$1');   // عناوين البطاقة بلا ترقيم
  modal(`<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h3 style="margin:0">${esc(r.name)}</h3><span class="pill dot ${ROW_TONE[r.status]}">${ROW_ST[r.status]}</span></div>
    <p class="hint" style="margin:4px 0 10px">${r.kind !== 'plan' ? `${KIND_TXT[r.kind]}: ` : ''}${esc(r.plan_name)} · ${esc(SECTIONS[r.section] || '')} · طلب <span dir="ltr">${esc(o.number)}</span> · <span dir="ltr">${esc(r.nid)}</span></p>
    <dl class="ord-dl"><dt>مبلغ الباقة</dt><dd>${sar(r.amount)}${r.discount ? ` · خصم ${sar(r.discount)}${r.discount_note ? ` (${esc(r.discount_note)})` : ''}` : ''}</dd>
      <dt>المدفوع</dt><dd>${sar(r.paid)}${r.advance ? ` · الدفعة المقدمة ${sar(r.advance)}` : ''}</dd><dt>المتبقي</dt><dd><b>${sar(r.remaining)}</b>${r.status === 'off' && +o.total > +o.paid_amount ? ` <span class="hint" data-off>الاشتراك ملغى والطلب قائم بـ${sar(o.total - o.paid_amount)}، ولا يدخل المتبقي ولا المستحقات. ألغِ الطلب إن تأكد الانسحاب.</span>` : ''}${r.kind !== 'plan' ? (r.remaining ? ' · دفعة كاملة' : '') : r.inst_left ? ` · ${r.inst_left === 1 ? 'دفعة واحدة' : r.inst_left === 2 ? 'دفعتان' : `${fmtNum(r.inst_left)} دفعات`}` : ''}</dd>
      ${r.next_due ? `<dt>القسط القادم</dt><dd>${sar(r.inst_amount)} · ${fmtShort(r.next_due)}${r.late ? ' <span class="pill bad">متأخرة</span>' : ''} (التذكير ${fmtShort(remindDate(r.next_due))})</dd>` : ''}</dl>
    ${held && r.remaining > 0 ? '<p class="hint" data-held style="margin:8px 0 0"><b>التذكير موقوف</b> حتى تُغلق ملاحظة المراجعة أدناه.</p>' : ''}${wa ? `<div class="ord-acts" style="margin-top:8px"><span class="hint" style="flex:1;min-width:160px">تذكير بالقسط عبر واتساب المركز:</span>${wa}</div>` : ''}
    ${fixHtml(r)}
    ${reviewHtml(r)}
    ${schedHtml(r)}
    <h4 class="ord-sec">استلام دفعة وإصدار فاتورتها</h4>${payHtml(o)}
    ${o.cancelled_at || !isFull() ? '' : `<h4 class="ord-sec">الخصم بالريال</h4>
      <div class="grid g2"><div class="field"><label for="bc-da">مبلغ الخصم (ريال)</label><input class="inp num" id="bc-da" inputmode="decimal" value="${r.discount || ''}" placeholder="0"></div>
        <div class="field"><label for="bc-dr">سبب الخصم (إلزامي)</label><input class="inp" id="bc-dr" maxlength="200" value="${esc(o.discount_note || '')}" placeholder="مثل: عرض الإخوة"></div></div>
      <div class="ord-acts"><span class="hint" id="bc-dp" style="flex:1;min-width:200px">الإجمالي قبل الخصم ${sar(r.amount)}. اكتب صفرًا لإلغاء الخصم.</span><button class="btn sm pri" id="bc-ds">${ic('check')} حفظ الخصم</button></div>`}
    ${ops}
    <div class="errtxt" id="omE" role="alert"></div>
    <details class="ord-log" open><summary>آخر العمليات (${fmtNum((o.events || []).length)})</summary><ol>${(o.events || []).slice().reverse().slice(0, 12).map(e => `<li data-ev="${esc(e.action)}"><b>${EV_TXT[e.action] || e.action}</b> · ${esc(actorName(e.by))} · <span class="num">${fmtShort(String(e.at).slice(0, 10))}</span>${e.reason ? ` · ${esc(e.reason)}` : ''}</li>`).join('')}</ol></details>
    <div style="text-align:end;margin-top:12px"><button class="btn" id="om-x">إغلاق</button></div>`);
  const E = x => { $('#omE').textContent = x; };
  const run = async (btn, fn, ok, reopen) => { E(''); setBusy(btn, true, 'جارٍ الحفظ');
    try { await fn(); await reloadAD(); closeModal(); toast(ok); pageBilling(); if(reopen !== false && (AD.orders || []).some(x => x.id === o.id)) billingCard(o.id); } catch(x){ setBusy(btn, false); E(x.message); } };
  $('#om-x').onclick = closeModal;
  bindPay(o, run); bindOps(o, run); bindSched(r, run); bindFix(r, run);
  $$('[data-revok]').forEach(b => b.onclick = () => { const id = b.dataset.revok, n = $(`#rv-n-${id}`).value; if(String(n).trim().length < 3){ $(`#rv-e-${id}`).textContent = 'اكتب ملاحظة المراجعة'; return; }
    run(b, () => Store.resolvePlanReview(id, b.dataset.dec, n), 'أُغلقت ملاحظة المراجعة'); });
  if($('#bc-ds')){ const base = r.amount, pv = () => { const a = +toLatin($('#bc-da').value).replace(/[^\d.]/g, '') || 0; $('#bc-dp').textContent = `الإجمالي بعد الخصم ${sar(Math.max(0, Math.round((base - a) * 100) / 100))} · المدفوع ${sar(o.paid_amount)}`; };
    $('#bc-da').oninput = pv;
    $('#bc-ds').onclick = e => run(e.currentTarget, () => Store.setDiscount(o.id, toLatin($('#bc-da').value).replace(/[^\d.]/g, '') || '0', $('#bc-dr').value), 'حُفظ الخصم وسببه'); }
}

/* ---------- صف جديد: متدرب واشتراك وطلب موافق عليه، ثم استلام المبلغ ---------- */
function newRowModal(){
  const plans = (AD.plans || []).filter(p => p.active !== false && p.mode === 'in_person' && p.status !== 'coming_soon').sort((a, b) => (a.sort || 0) - (b.sort || 0));
  modal(`<h3>${ic('plus')} صف جديد في جدول الفوترة</h3>
    <form id="bnF" class="grid g2" novalidate>
      <div class="field" style="grid-column:1/-1"><label for="bn-name">اسم المتدرب رباعيًا <i>*</i></label><input class="inp" id="bn-name" name="full_name" maxlength="80"></div>
      <div class="field"><label for="bn-nid">رقم السجل المدني <i>*</i></label><input class="inp num" id="bn-nid" name="national_id" inputmode="numeric" maxlength="10" dir="ltr"><span class="hint" id="bnFound"></span></div>
      <div class="field"><label for="bn-plan">الباقة المحددة للاشتراك <i>*</i></label><select class="inp" id="bn-plan" name="plan_id">${plans.map(p => `<option value="${p.id}">${esc(tierName(p))} — ${fmtNum(planTotal(p))} ريال</option>`).join('')}</select></div>
      <div class="field"><label for="bn-phone">جوال المتدرب <i>*</i></label><input class="inp num" id="bn-phone" name="phone" inputmode="numeric" maxlength="10" dir="ltr" placeholder="05XXXXXXXX"></div>
      <div class="field"><label for="bn-gphone">جوال ولي الأمر</label><input class="inp num" id="bn-gphone" name="guardian_phone" inputmode="numeric" maxlength="10" dir="ltr" placeholder="05XXXXXXXX"></div>
      <div class="field"><label for="bn-gender">الجنس <i>*</i></label><select class="inp" id="bn-gender" name="gender"><option>ذكر</option><option>أنثى</option></select></div>
      <div class="field"><label for="bn-start">بداية الباقة (اختياري)</label><input class="inp" type="date" id="bn-start" name="start_date" max="${today()}"><span class="hint">فارغًا: تبدأ من أول حضور بالباركود.</span></div>
      <div class="errtxt" id="bnE" role="alert" style="grid-column:1/-1"></div>
      <div style="grid-column:1/-1;display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="bnC">إلغاء</button><button class="btn pri" id="bnS">${ic('check')} حفظ ثم استلام المبلغ</button></div></form>`);
  $('#bnC').onclick = closeModal;
  ['#bn-nid', '#bn-phone', '#bn-gphone'].forEach(q => $(q).addEventListener('input', e => { e.target.value = toLatin(e.target.value).replace(/\D/g, ''); }));
  $('#bn-nid').addEventListener('input', e => { const x = e.target.value.length === 10 && (AD.trainees || []).find(y => y.national_id === e.target.value); $('#bnFound').textContent = x ? `متدرب مسجّل: ${x.full_name}` : '';
    if(x){ $('#bn-name').value = x.full_name; $('#bn-phone').value = x.phone || ''; $('#bn-gphone').value = x.guardian_phone || ''; $('#bn-gender').value = x.gender || 'ذكر'; } });
  $('#bnF').onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)), err = m => { $('#bnE').textContent = m; };
    if(f.full_name.trim().split(/\s+/).length < 3) return err('اكتب الاسم الثلاثي على الأقل.');
    if(!validSaudiId(f.national_id)) return err('رقم السجل المدني غير صحيح (10 أرقام تبدأ بـ1 أو 2).');
    if(!/^05\d{8}$/.test(f.phone || '')) return err('جوال المتدرب 10 أرقام يبدأ بـ05.');
    if(f.guardian_phone && !/^05\d{8}$/.test(f.guardian_phone)) return err('جوال ولي الأمر غير صحيح.');
    if(f.guardian_phone && f.guardian_phone === f.phone) return err('جوال ولي الأمر يجب أن يختلف عن جوال المتدرب.');
    const b = $('#bnS'); setBusy(b, true, 'جارٍ الحفظ');
    try { const r = await Store.saveSubscription({ full_name:f.full_name.trim().replace(/\s+/g, ' '), national_id:f.national_id, phone:f.phone, gender:f.gender, plan_id:f.plan_id, section:sectionOfGender(f.gender), start_date:f.start_date || null });
      await reloadAD(); const t = (AD.trainees || []).find(x => x.national_id === f.national_id);
      if(t && f.guardian_phone && !t.guardian_phone){ await Store.saveTrainee(t.id, { guardian_phone:f.guardian_phone }); await reloadAD(); }
      closeModal(); toast('أُضيف الصف'); pageBilling(); if(r?.order_id) billingCard(r.order_id); }
    catch(x){ setBusy(b, false); err(x.message); } };
}

/* ---------- استيراد ملف الإكسل بمعاينة ---------- */
function importModal(){
  modal(`<h3>${ic('upload')} استيراد ملف الإكسل</h3>
    <p class="hint" style="margin:-4px 0 10px">الأعمدة المطلوبة: اسم المتدرب، رقم السجل المدني، الباقة المحددة للاشتراك، تاريخ الاشتراك، جوال المتدرب. واختيارية: الخصم وسببه، الدفعة المقدمة، المدفوع، جوال ولي الأمر، القسم. الأعمدة المحسوبة (المبلغ، المتبقي، الأقساط) تُحسب من المنصة. المسجّل مسبقًا في الباقة نفسها لا يُكرَّر.</p>
    <div class="grid g2"><div class="field"><label for="bi-f">الملف (xlsx أو csv)</label><input class="inp" type="file" id="bi-f" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></div>
      <div class="field"><label for="bi-g">القسم إن لم يكن في الملف</label><select class="inp" id="bi-g"><option value="ذكر">البنون</option><option value="أنثى">البنات</option></select></div></div>
    <div class="ord-acts"><button type="button" class="btn sm" id="bi-tpl">${ic('download')} تنزيل نموذج الملف</button></div>
    <div id="biOut" aria-live="polite"></div><div class="errtxt" id="biE" role="alert"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" id="biC">إغلاق</button><button class="btn pri" id="biGo" disabled>${ic('check')} استيراد الصفوف الجاهزة</button></div>`);
  let rows = [];
  $('#biC').onclick = closeModal;
  $('#bi-tpl').onclick = () => download(writeXlsx([[...SHEET_HEAD.slice(0, 9), 'جوال المتدرب', 'جوال ولي الأمر', 'القسم']], 'الفوترة'), 'sama-billing-template.xlsx');
  const parse = async () => { const file = $('#bi-f').files[0]; $('#biE').textContent = ''; $('#biOut').innerHTML = ''; $('#biGo').disabled = true; if(!file) return;
    try { if(file.size > 5 * 1024 * 1024) throw new Error('الملف أكبر من 5 ميغابايت');
      const table = /\.csv$/i.test(file.name) ? await file.text() : /\.xls$/i.test(file.name) ? (() => { throw new Error('صيغة xls القديمة غير مدعومة؛ احفظ الملف بصيغة xlsx أو CSV'); })() : await readXlsx(await file.arrayBuffer());
      rows = parseBillingSheet(table, AD, today(), $('#bi-g').value); const s = sheetSummary(rows);
      $('#biOut').innerHTML = `<p class="alert t-info" style="margin:10px 0" data-bisum><span class="aic">${ic('alert')}</span><span>${fmtNum(s.count)} صفًا: <b>${fmtNum(s.ok)} جاهز</b> · ${fmtNum(s.exists)} مسجّل مسبقًا · ${fmtNum(s.bad)} فيه خطأ</span></p>
        <div class="tblwrap" style="max-height:340px;overflow:auto"><table class="tb"><thead><tr><th>الاسم</th><th>السجل</th><th>الباقة</th><th>المبلغ</th><th>المدفوع</th><th>الحالة</th></tr></thead><tbody>${rows.map(r => `<tr data-bir="${r.errors.length ? 'bad' : r.exists ? 'exists' : 'ok'}">
          <td>${esc(r.full_name)}</td><td class="num" dir="ltr">${esc(r.national_id)}</td><td>${esc(r.tier ? tierName({ tier:r.tier }) : '—')}</td><td class="num">${fmtNum(r.total)}</td><td class="num">${fmtNum(r.paid)}</td>
          <td>${r.errors.length ? `<span class="pill bad">${esc(r.errors[0])}</span>` : r.exists ? '<span class="pill g">مسجّل مسبقًا</span>' : '<span class="pill ok">جاهز</span>'}${r.notes.length ? `<div class="hint">${esc(r.notes.join(' · '))}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
      $('#biGo').disabled = !s.ok; $('#biGo').innerHTML = `${ic('check')} استيراد ${fmtNum(s.ok)} صفًا`; }
    catch(x){ rows = []; $('#biE').textContent = x.message; } };
  $('#bi-f').onchange = parse; $('#bi-g').onchange = parse;
  $('#biGo').onclick = async e => { const ready = rows.filter(r => !r.errors.length && !r.exists); if(!ready.length) return; setBusy(e.currentTarget, true, 'جارٍ الاستيراد');
    try { const res = await Store.importLegacy(ready); await reloadAD(); closeModal(); toast(`استُورد ${fmtNum(res.added)} صفًا${res.skipped?.length ? ` وتُخطّي ${fmtNum(res.skipped.length)}` : ''}`); pageBilling(); }
    catch(x){ setBusy(e.currentTarget, false); $('#biE').textContent = x.message; } };
}

/* ---------- مستحقات يوم 27: تذكير واتساب بنص المالك ---------- */
const sentKey = due => `sama_wa_inst_${due}`;
const sentSet = due => { try { return new Set(JSON.parse(localStorage.getItem(sentKey(due)) || '[]')); } catch(e){ return new Set(); } };
const markSent = (due, k) => { try { const s = sentSet(due); s.add(k); localStorage.setItem(sentKey(due), JSON.stringify([...s])); } catch(e){} };
function dueModal(due){
  const all = dueRows(AD, due).sort((a, b) => nameCmp(a.t.full_name, b.t.full_name)), held = all.filter(r => heldReview(AD, r.s.id)), rows = all.filter(r => !held.includes(r)), sent = sentSet(due);
  const portal = o => (AD.notifications || []).some(n => n.kind === 'installment' && String(n.dedupe_key || '').includes(o.id) && String(n.dedupe_key).endsWith(due));
  const auto = (o, ph) => (AD.wa_outbox || []).find(w => w.order_id === o.id && w.phone === ph && w.due_date === due);
  const items = rows.flatMap(r => [['guardian', r.t.guardian_phone, 'ولي الأمر']].filter(([, ph]) => /^05\d{8}$/.test(ph || ''))
    .map(([to, ph, l]) => ({ r, to, ph, l, k:`${r.o.id}:${to}`, url:waTo(ph, instMessage({ name:r.t.full_name, plan:r.planName, amount:r.amount, due })) })));
  modal(`<h3>${ic('bell')} مستحقات ${fmtShort(due)}</h3>
    <p class="hint" style="margin:-4px 0 10px">التذكير يوم ${fmtShort(remindDate(due))}: الرسالة لولي الأمر وحده. أرسلها من هنا بواتساب المركز بضغطة لكل ولي أمر، ويصل إشعار تلقائي لمن له حساب ولي أمر مرتبط. ${fmtNum(rows.length)} متدربًا عليهم قسط.${rows.length > items.length ? ` <b data-nogph>بلا جوال ولي أمر: ${rows.filter(r => !items.some(x => x.r === r)).map(r => esc(r.t.full_name)).join('، ')}.</b>` : ''}</p>
    ${items.length ? `<div class="ord-acts" style="margin-bottom:8px"><button class="btn pri sm" id="duNext">${ic('send')} إرسال للتالي</button><span class="hint" id="duLeft"></span></div>
      <div class="tblwrap" style="max-height:380px;overflow:auto"><table class="tb"><thead><tr><th>المتدرب</th><th>الباقة</th><th>مبلغ القسط</th><th>المستلم</th><th>الحالة</th><th></th></tr></thead><tbody>${items.map(x => { const a = auto(x.r.o, x.ph);
        return `<tr data-du="${x.k}"><td>${esc(x.r.t.full_name)}</td><td>${esc(x.r.planName)}</td><td class="num">${fmtNum(x.r.amount)}</td><td>${x.l}<div class="hint num" dir="ltr">${esc(x.ph)}</div></td>
          <td>${a?.status === 'sent' ? '<span class="pill ok">أُرسلت آليًا</span>' : sent.has(x.k) ? '<span class="pill ok">فُتحت في واتساب</span>' : '<span class="pill g">لم تُرسل</span>'}${portal(x.r.o) ? '<div class="hint">وصل إشعار البوابة</div>' : ''}</td>
          <td><a class="btn sm" target="_blank" rel="noopener" href="${x.url}" data-dus="${x.k}">${ic('send')} واتساب</a></td></tr>`; }).join('')}</tbody></table></div>` : emptyBox('لا مستحقات في هذا الموعد', 'كل المشتركين سدّدوا ما عليهم.')}
    ${held.length ? `<div class="alert t-bad" data-duheld style="display:block;margin-top:12px"><b>موقوف تذكيرهم حتى المراجعة: ${fmtNum(held.length)}</b><ul style="margin:6px 0 0;padding-inline-start:20px">${held.map(r => `<li>${esc(r.t.full_name)} · ${esc(r.planName)} · ${sar(r.amount)}<div class="hint">${esc(heldReview(AD, r.s.id).note)}</div></li>`).join('')}</ul><p class="hint" style="margin:6px 0 0">أغلق الملاحظة من «عمليات» أمام الاسم ليعود إلى قائمة الإرسال.</p></div>` : ''}
    <div style="text-align:end;margin-top:12px"><button class="btn" id="duX">إغلاق</button></div>`);
  $('#duX').onclick = closeModal;
  const left = () => { const n = items.filter(x => !sentSet(due).has(x.k)).length; if($('#duLeft')) $('#duLeft').textContent = `متبقٍ ${fmtNum(n)} من ${fmtNum(items.length)}`; };
  const mark = k => { markSent(due, k); const a = $(`[data-dus="${k}"]`), td = a?.closest('tr').children[4]; if(td) td.firstElementChild.outerHTML = '<span class="pill ok">فُتحت في واتساب</span>'; left(); };
  $$('[data-dus]').forEach(a => a.addEventListener('click', () => mark(a.dataset.dus)));
  if($('#duNext')) $('#duNext').onclick = () => { const x = items.find(y => !sentSet(due).has(y.k)); if(!x) return toast('أُرسل للجميع'); mark(x.k); window.open(x.url, '_blank', 'noopener'); };
  left();
}

/* ---------- PDF ---------- */
function gridDoc(list, d){
  const t = gridTotals(list);
  return docShell({ docNo:`BIL-${d.replace(/-/g, '')}`, title:'جدول الفوترة', sub:`حتى ${fmtShort(d)}`, land:true,
    stats:[['الاشتراكات', fmtNum(t.count)], ['المدفوع', fmtNum(t.paid), 'ok'], ['المتبقي', fmtNum(t.remaining)], ['الخصومات', fmtNum(t.discount)]],
    body:`<table class="inv-t"><thead><tr>${['الاسم', 'السجل المدني', 'الباقة', 'تاريخ الاشتراك', 'مبلغ الباقة', 'الخصم', 'المقدمة', 'المدفوع', 'المتبقي', 'الأقساط', 'القسط', 'جوال المتدرب', 'جوال ولي الأمر', 'الحالة'].map(h => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>${list.map(r => `<tr><td>${esc(r.name)}</td><td dir="ltr">${esc(r.nid)}</td><td>${esc(r.plan_name)}</td><td>${r.date ? fmtShort(r.date) : ''}</td><td>${fmtNum(r.amount)}</td><td>${r.discount ? fmtNum(r.discount) : ''}</td><td>${fmtNum(r.advance)}</td><td>${fmtNum(r.paid)}</td><td>${fmtNum(r.remaining)}</td><td>${fmtNum(r.inst_left)}</td><td>${r.inst_amount ? fmtNum(r.inst_amount) : ''}</td><td dir="ltr">${esc(r.phone)}</td><td dir="ltr">${esc(r.guardian_phone)}</td><td>${ROW_ST[r.status]}</td></tr>`).join('')}</tbody></table>`,
    note:`الاستحقاق يوم 27 من كل شهر ميلادي. المدفوع هو المعتمد بعد الاسترداد. مستند داخلي وليس فاتورة ضريبية.` });
}

/* ---------- رسوم إصدار شهادة: البيان والمبلغ متغيران كل مرة (قرار المالك) ---------- */
function certFeeModal(){
  const list = (AD.trainees || []).filter(t => !t.is_test).sort((a, b) => nameCmp(a.full_name, b.full_name));
  modal(`<h3>${ic('award')} رسوم إصدار شهادة</h3>
    <p class="hint" style="margin:-4px 0 10px">الرسم يختلف من مرة لأخرى: اكتب بيان الشهادة ومبلغها، ثم تُستلم وتصدر فاتورتها باسم المتدرب.</p>
    <form id="cfF" class="grid g2" novalidate>
      <div class="field" style="grid-column:1/-1"><label for="cf-q">المتدرب <i>*</i></label><input class="inp" id="cf-q" type="search" placeholder="ابحث بالاسم أو السجل المدني أو الجوال" autocomplete="off">
        <select class="inp" id="cf-t" size="5" style="margin-top:6px;height:auto">${list.slice(0, 200).map(t => `<option value="${t.id}">${esc(t.full_name)} · ${esc(t.national_id || '')}</option>`).join('')}</select></div>
      <div class="field" style="grid-column:1/-1"><label for="cf-l">بيان الشهادة <i>*</i></label><input class="inp" id="cf-l" maxlength="120" placeholder="مثل: إفادة حضور برنامج الإسعافات الأولية"></div>
      <div class="field"><label for="cf-a">رسم الإصدار (ريال) <i>*</i></label><input class="inp num" id="cf-a" inputmode="decimal" placeholder="0"></div>
      <div class="errtxt" id="cfE" role="alert" style="grid-column:1/-1"></div>
      <div style="grid-column:1/-1;display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="cfC">إلغاء</button><button class="btn pri" id="cfS">${ic('check')} حفظ ثم استلام الرسم</button></div></form>`);
  $('#cfC').onclick = closeModal;
  $('#cf-q').oninput = e => { const q = e.target.value; $('#cf-t').innerHTML = list.filter(t => matchPerson('all', q, t, t.guardian_phone)).slice(0, 200).map(t => `<option value="${t.id}">${esc(t.full_name)} · ${esc(t.national_id || '')}</option>`).join(''); };
  $('#cf-a').addEventListener('input', e => { e.target.value = toLatin(e.target.value).replace(/[^\d.]/g, ''); });
  $('#cfF').onsubmit = async e => { e.preventDefault(); const f = { trainee_id:$('#cf-t').value, label:$('#cf-l').value, amount:$('#cf-a').value };
    try { checkCertFee(f); } catch(x){ $('#cfE').textContent = x.message; return; }
    const b = $('#cfS'); setBusy(b, true, 'جارٍ الحفظ');
    try { const r = await Store.certFee(f); await reloadAD(); closeModal(); toast('سُجّل رسم الشهادة'); pageBilling(); billingCard(r.order_id); }
    catch(x){ setBusy(b, false); $('#cfE').textContent = x.message; } };
}
