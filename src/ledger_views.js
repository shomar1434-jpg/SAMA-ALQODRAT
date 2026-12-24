/* =====================================================================
   «المصروفات» #admin-expenses و«التقارير المالية» #admin-freports (الخطوة DC، طلب المالك 24 ديسمبر).
   كل مبلغ يخرج من المركز يُسجَّل بنوعه وتاريخه ووقته ومبلغه وطريقته وسبب مكتوب، ولا حد للاعتماد؛
   «أخرى» يكتب النوع يدويًا ويُحفظ للاستعمال لاحقًا. لا حذف ولا تعديل: الإلغاء بسبب مكتوب فقط.
   التقارير: الإيرادات مقابل المصروفات لكل بند، والمصروفات حسب النوع، والتدفق النقدي حسب الطريقة،
   والتحصيل الشهري، وأعمار المتأخرات؛ طباعة A4 وتصدير Excel. المنطق في src/ledger_logic.js.
   ===================================================================== */
import { $, $$, esc, fmtNum, fmtShort, riyadhNow, matchQ } from './utils.js';
import { ic, emptyBox, toast } from './views2_head.js';
import { Store } from './data2.js';
import { titleBar } from './views2_main.js';
import { modal, closeModal } from './views2_programs.js';
import { AD, reloadAD } from './views2_admin.js';
import { setBusy, toLatin } from './features.js';
import { docShell, printDocs } from './print.js';
import { PAY_METHODS } from './order_logic.js';
import { compressImage } from './invoice_views.js';
import { writeXlsx } from './xlsx_lite.js';
import { download } from './billing_grid_views.js';
import { expenseTypes, expenseRows, expenseTotal, financeReport, checkExpense, OTHER, LINK_TXT, rDate, rTime } from './ledger_logic.js';

const sar = v => `${fmtNum(v)} ريال`;
const today = () => riyadhNow().date;
const monthStart = d => d.slice(0, 8) + '01';
const actorName = by => (AD.actors || []).find(a => a.id === by)?.name || (by ? 'الإدارة' : '—');
const EF = { q:'', type:'', status:'active', from:'', to:'' };
const RF = { from:'', to:'' };
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthName = m => `${MONTHS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
const linkOptions = () => ({
  plan:(AD.plans || []).filter(p => p.mode === 'in_person').map(p => [p.id, p.name]),
  cohort:(AD.cohorts || []).filter(c => c.status !== 'archived').map(c => [c.id, `${(AD.programs || []).find(p => p.id === c.program_id)?.name || 'برنامج'} · دفعة ${c.number}`]) });

/* ---------- المصروفات ---------- */
export function pageExpenses(){
  const d = today(); if(!EF.from) EF.from = monthStart(d); if(!EF.to) EF.to = d;
  const rows = expenseRows(AD, EF).filter(e => matchQ(EF.q, e.number, e.type, e.reason, e.ref, e.link_name)), total = expenseTotal(rows);
  const byType = {}; rows.filter(e => e.status !== 'void').forEach(e => { byType[e.type] = (byType[e.type] || 0) + (+e.amount || 0); });
  const top = Object.entries(byType).sort((a, b) => b[1] - a[1])[0];
  $('#main').innerHTML = titleBar(`${ic('minus')}قسم الفوترة`, '<em>المصروفات</em>', 'كل مبلغ يخرج من المركز يُسجَّل بنوعه وتاريخه ووقته وسبب خروجه. لا حذف ولا تعديل؛ الإلغاء بسبب مكتوب ويبقى في السجل.') + `
    <div class="grid g4" style="margin-bottom:14px" id="exCards">${[['مصروفات الفترة', sar(total), 'bad'], ['عدد العمليات', fmtNum(rows.filter(e => e.status !== 'void').length), 'g'], ['أعلى نوع', top ? `${esc(top[0])}` : '—', 'warn'], ['الملغاة', fmtNum(rows.filter(e => e.status === 'void').length), 'g']]
      .map(([k, v, c]) => `<div class="card pad ostat"><span class="hint"><span class="pill dot ${c}" aria-hidden="true" style="padding:0 4px;margin-inline-end:4px"></span>${k}</span><b class="num">${v}</b></div>`).join('')}</div>
    <div class="filters" style="margin-bottom:10px">
      <button class="btn pri sm" id="exNew">${ic('plus')} تسجيل مصروف</button>
      <button class="btn sm" id="exX" ${rows.length ? '' : 'disabled'}>${ic('download')} تصدير إكسل</button>
      <button class="btn sm" id="exP" ${rows.length ? '' : 'disabled'}>${ic('form')} PDF</button></div>
    <div class="filters">
      <div class="field" style="margin:0;flex:1;min-width:200px"><label for="ex-q">بحث</label><input class="inp" id="ex-q" type="search" placeholder="الرقم أو النوع أو السبب أو المرجع" value="${esc(EF.q)}"></div>
      <div class="field" style="margin:0"><label for="ex-t">النوع</label><select class="inp" id="ex-t"><option value="">كل الأنواع</option>${expenseTypes(AD).filter(t => t !== OTHER).map(t => `<option ${EF.type === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div class="field" style="margin:0"><label for="ex-s">الحالة</label><select class="inp" id="ex-s">${[['active', 'السارية'], ['void', 'الملغاة'], ['all', 'الكل']].map(([k, v]) => `<option value="${k}" ${EF.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field" style="margin:0"><label for="ex-f">من</label><input class="inp" id="ex-f" type="date" value="${EF.from}"></div>
      <div class="field" style="margin:0"><label for="ex-to">إلى</label><input class="inp" id="ex-to" type="date" value="${EF.to}"></div></div>
    ${rows.length ? `<div class="card rv"><div class="tblwrap"><table class="tb" id="exT"><thead><tr><th>الرقم</th><th>التاريخ والوقت</th><th>النوع</th><th>لماذا خرج المبلغ</th><th>المبلغ</th><th>الطريقة</th><th>الارتباط</th><th>سجّله</th><th></th></tr></thead>
      <tbody>${rows.map(e => `<tr data-exid="${e.id}" class="${e.status === 'void' ? 'muted' : ''}">
        <td class="num" dir="ltr">${esc(e.number)}</td><td class="num">${fmtShort(e.date)}<div class="hint" dir="ltr">${e.time}</div></td><td>${esc(e.type)}</td>
        <td style="max-width:320px">${esc(e.reason)}${e.status === 'void' ? `<div class="hint"><span class="pill dot bad">ملغى</span> ${esc(e.void_reason)}</div>` : ''}</td>
        <td class="num"><b>${fmtNum(e.amount)}</b></td><td>${PAY_METHODS[e.method] || e.method}${e.ref ? `<div class="hint" dir="ltr">${esc(e.ref)}</div>` : ''}</td><td>${esc(e.link_name)}</td><td>${esc(actorName(e.created_by))}</td>
        <td><button class="btn sm" data-exv="${e.id}">${ic('eye')} عرض</button></td></tr>`).join('')}</tbody>
      <tfoot><tr><th colspan="4">إجمالي السارية</th><th class="num" data-extotal>${fmtNum(total)}</th><th colspan="4"></th></tr></tfoot></table></div></div>`
      : emptyBox('minus', 'لا مصروفات في هذه الفترة', 'سجّل أول مصروف بزر «تسجيل مصروف».')}`;
  const set = (k, v) => { EF[k] = v; pageExpenses(); };
  $('#ex-q').oninput = e => { EF.q = e.target.value; clearTimeout(pageExpenses._t); pageExpenses._t = setTimeout(() => { pageExpenses(); const i = $('#ex-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
  $('#ex-t').onchange = e => set('type', e.target.value); $('#ex-s').onchange = e => set('status', e.target.value);
  $('#ex-f').onchange = e => set('from', e.target.value); $('#ex-to').onchange = e => set('to', e.target.value);
  $('#exNew').onclick = expenseModal;
  $('#exX').onclick = () => download(writeXlsx([['الرقم', 'التاريخ', 'الوقت', 'النوع', 'السبب', 'المبلغ', 'الطريقة', 'المرجع', 'الارتباط', 'الحالة', 'سبب الإلغاء', 'سجّله'],
    ...rows.map(e => [e.number, e.date, e.time, e.type, e.reason, +e.amount, PAY_METHODS[e.method] || e.method, e.ref || '', e.link_name, e.status === 'void' ? 'ملغى' : 'ساري', e.void_reason || '', actorName(e.created_by)])], 'المصروفات'), `sama-expenses-${EF.from}-${EF.to}.xlsx`);
  $('#exP').onclick = () => printDocs([expensesDoc(rows, total)], 'كشف المصروفات');
  $$('[data-exv]').forEach(b => b.onclick = () => expenseCard(b.dataset.exv));
}

function expenseModal(){
  const nowR = riyadhNow(), types = expenseTypes(AD), L = linkOptions();
  modal(`<h3>${ic('minus')} تسجيل مصروف</h3>
    <p class="hint" style="margin:-4px 0 10px">التاريخ والوقت الآن تلقائيًا، وعدّلهما إن صُرف المبلغ في وقت سابق. اكتب بوضوح لماذا خرج المبلغ ليظهر في التقرير عند كل مبلغ.</p>
    <form id="exF" class="grid g2" novalidate>
      <div class="field"><label for="ef-type">نوع المصروف <i>*</i></label><select class="inp" id="ef-type"><option value="">اختر</option>${types.map(t => `<option>${esc(t)}</option>`).join('')}</select></div>
      <div class="field" id="ef-otherW" hidden><label for="ef-other">اكتب النوع <i>*</i></label><input class="inp" id="ef-other" maxlength="60" placeholder="يُحفظ للاستعمال لاحقًا"></div>
      <div class="field"><label for="ef-amt">المبلغ (ريال) <i>*</i></label><input class="inp num" id="ef-amt" inputmode="decimal" placeholder="0"></div>
      <div class="field"><label for="ef-d">التاريخ <i>*</i></label><input class="inp" id="ef-d" type="date" value="${nowR.date}" max="${nowR.date}"></div>
      <div class="field"><label for="ef-tm">الوقت <i>*</i></label><input class="inp" id="ef-tm" type="time" value="${nowR.time ? nowR.time.slice(0, 5) : rTime(new Date().toISOString())}"></div>
      <div class="field"><label for="ef-m">طريقة الدفع</label><select class="inp" id="ef-m">${Object.entries(PAY_METHODS).map(([k, v]) => `<option value="${k}" ${k === 'cash' ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label for="ef-ref">رقم مرجعي (اختياري)</label><input class="inp" id="ef-ref" maxlength="80" dir="ltr" placeholder="رقم التحويل أو الفاتورة"></div>
      <div class="field" style="grid-column:1/-1"><label for="ef-why">لماذا خرج المبلغ؟ <i>*</i></label><textarea class="inp" id="ef-why" rows="3" maxlength="500" placeholder="مثل: إيجار مقر المركز لشهر ديسمبر، دُفع للمالك بتحويل"></textarea></div>
      <div class="field"><label for="ef-lk">مرتبط بـ</label><select class="inp" id="ef-lk">${Object.entries(LINK_TXT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      <div class="field" id="ef-lidW" hidden><label for="ef-lid">اختر</label><select class="inp" id="ef-lid"></select></div>
      <div class="field" style="grid-column:1/-1"><label for="ef-rc">صورة الإيصال (اختياري)</label><input class="inp" id="ef-rc" type="file" accept="image/*"></div>
      <div class="errtxt" id="efE" role="alert" style="grid-column:1/-1"></div>
      <div style="grid-column:1/-1;display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="efC">إلغاء</button><button class="btn pri" id="efS">${ic('check')} حفظ المصروف</button></div></form>`);
  let receipt = null;
  $('#efC').onclick = closeModal;
  $('#ef-type').onchange = e => { $('#ef-otherW').hidden = e.target.value !== OTHER; };
  $('#ef-amt').addEventListener('input', e => { e.target.value = toLatin(e.target.value).replace(/[^\d.]/g, ''); });
  $('#ef-lk').onchange = e => { const k = e.target.value; $('#ef-lidW').hidden = k === 'general'; $('#ef-lid').innerHTML = (L[k] || []).map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join(''); };
  $('#ef-rc').onchange = async e => { try { receipt = e.target.files[0] ? await compressImage(e.target.files[0]) : null; } catch(x){ receipt = null; $('#efE').textContent = x.message; } };
  $('#exF').onsubmit = async e => { e.preventDefault(); const E = $('#efE'); E.textContent = '';
    const lk = $('#ef-lk').value, at = $('#ef-d').value && $('#ef-tm').value ? new Date(`${$('#ef-d').value}T${$('#ef-tm').value}:00+03:00`).toISOString() : '';
    const f = { type:$('#ef-type').value, other_type:$('#ef-other').value, amount:$('#ef-amt').value, spent_at:at, method:$('#ef-m').value, ref:$('#ef-ref').value, reason:$('#ef-why').value, link_kind:lk, link_id:lk === 'general' ? null : $('#ef-lid').value, receipt };
    if(!f.type){ E.textContent = 'اختر نوع المصروف'; return; }
    try { checkExpense(f); } catch(x){ E.textContent = x.message; return; }
    const b = $('#efS'); setBusy(b, true, 'جارٍ الحفظ');
    try { const r = await Store.saveExpense(f); await reloadAD(); closeModal(); toast(`سُجّل المصروف ${r.number || ''}`); pageExpenses(); }
    catch(x){ setBusy(b, false); E.textContent = x.message; } };
}

function expenseCard(id){
  const e = expenseRows(AD, { status:'all' }).find(x => x.id === id); if(!e) return;
  modal(`<h3>${ic('minus')} مصروف <span dir="ltr">${esc(e.number)}</span></h3>
    <dl class="kv">${[['التاريخ والوقت', `${fmtShort(e.date)} · <span dir="ltr">${e.time}</span>`], ['النوع', esc(e.type)], ['المبلغ', sar(e.amount)], ['الطريقة', PAY_METHODS[e.method] || e.method], ['المرجع', esc(e.ref || '—')], ['الارتباط', esc(e.link_name)], ['لماذا خرج المبلغ', esc(e.reason)], ['سجّله', esc(actorName(e.created_by))], ['وقت التسجيل', e.created_at ? `${fmtShort(rDate(e.created_at))} · <span dir="ltr">${rTime(e.created_at)}</span>` : '—']]
      .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}
      ${e.status === 'void' ? `<dt>الحالة</dt><dd><span class="pill dot bad">ملغى</span> ${esc(e.void_reason)} · ${esc(actorName(e.voided_by))}</dd>` : ''}</dl>
    <div id="exRc" class="hint" style="margin:8px 0">${e.has_receipt ? 'جارٍ تحميل الإيصال…' : 'لا إيصال مرفق.'}</div>
    ${e.status !== 'void' ? `<details style="margin-top:10px"><summary class="btn sm">${ic('x')} إلغاء المصروف</summary>
      <div class="field" style="margin-top:8px"><label for="xv-r">سبب الإلغاء <i>*</i></label><textarea class="inp" id="xv-r" rows="2" maxlength="300"></textarea></div>
      <div class="errtxt" id="xvE" role="alert"></div><button class="btn danger sm" id="xvGo">تأكيد الإلغاء</button></details>` : ''}
    <div style="display:flex;justify-content:flex-end;margin-top:12px"><button class="btn" id="exCl">إغلاق</button></div>`);
  $('#exCl').onclick = closeModal;
  if(e.has_receipt) Store.expenseReceipt(e.id).then(img => { const box = $('#exRc'); if(box) box.innerHTML = img && /^data:image\//.test(img) ? `<img src="${img}" alt="صورة الإيصال" style="max-width:100%;border-radius:10px">` : 'تعذّر تحميل الإيصال.'; }).catch(() => { const box = $('#exRc'); if(box) box.textContent = 'تعذّر تحميل الإيصال.'; });
  if($('#xvGo')) $('#xvGo').onclick = async () => { const r = $('#xv-r').value.trim(); if(r.length < 3){ $('#xvE').textContent = 'اكتب سبب الإلغاء'; return; }
    const b = $('#xvGo'); setBusy(b, true, 'جارٍ الإلغاء');
    try { await Store.voidExpense(e.id, r); await reloadAD(); closeModal(); toast('أُلغي المصروف وبقي في السجل'); pageExpenses(); }
    catch(x){ setBusy(b, false); $('#xvE').textContent = x.message; } };
}

function expensesDoc(rows, total){
  return docShell({ docNo:`EXP-${EF.from.replace(/-/g, '')}-${EF.to.replace(/-/g, '')}`, title:'كشف المصروفات', sub:`من ${fmtShort(EF.from)} إلى ${fmtShort(EF.to)}`, land:true,
    stats:[['الإجمالي', fmtNum(total), 'bad'], ['العمليات', fmtNum(rows.filter(e => e.status !== 'void').length)]],
    body:`<table class="inv-t"><thead><tr>${['الرقم', 'التاريخ', 'الوقت', 'النوع', 'لماذا خرج المبلغ', 'المبلغ', 'الطريقة', 'سجّله'].map(h => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(e => `<tr${e.status === 'void' ? ' style="text-decoration:line-through;color:#888"' : ''}><td dir="ltr">${esc(e.number)}</td><td>${fmtShort(e.date)}</td><td dir="ltr">${e.time}</td><td>${esc(e.type)}</td><td>${esc(e.reason)}${e.status === 'void' ? ` (ملغى: ${esc(e.void_reason)})` : ''}</td><td>${fmtNum(e.amount)}</td><td>${PAY_METHODS[e.method] || ''}</td><td>${esc(actorName(e.created_by))}</td></tr>`).join('')}</tbody>
      <tfoot><tr><th colspan="5">إجمالي السارية</th><th>${fmtNum(total)}</th><th colspan="2"></th></tr></tfoot></table>`,
    note:'كل مصروف مسجّل بنوعه ووقته وسببه ومن سجّله. الملغى يبقى في السجل بسبب إلغائه.' });
}

/* ---------- التقارير المالية ---------- */
export function pageFReports(){
  const d = today(); if(!RF.from) RF.from = monthStart(d); if(!RF.to) RF.to = d;
  const R = financeReport(AD, RF, d), maxT = Math.max(1, ...R.types.map(t => t.amount)), maxM = Math.max(1, ...R.months.flatMap(m => [m.income, m.expense]));
  const card = (k, v, c) => `<div class="card pad ostat"><span class="hint"><span class="pill dot ${c}" aria-hidden="true" style="padding:0 4px;margin-inline-end:4px"></span>${k}</span><b class="num">${v}</b></div>`;
  const preset = (k, f, t) => `<button class="btn sm ${RF.from === f && RF.to === t ? 'pri' : ''}" data-frp="${f}|${t}">${k}</button>`;
  const y = d.slice(0, 4), pm = new Date(Date.UTC(+y, +d.slice(5, 7) - 2, 1)).toISOString().slice(0, 10), pmEnd = new Date(Date.UTC(+y, +d.slice(5, 7) - 1, 0)).toISOString().slice(0, 10);
  $('#main').innerHTML = titleBar(`${ic('chart')}قسم الفوترة`, 'التقارير <em>المالية</em>', 'الإيرادات المحصّلة (الفواتير بعد الاسترداد) مقابل المصروفات المسجّلة لكل بند، مع التدفق النقدي والمتأخرات. المدخلات غير خاضعة للضريبة حاليًا.') + `
    <div class="filters" style="margin-bottom:10px">${preset('هذا الشهر', monthStart(d), d)}${preset('الشهر الماضي', pm, pmEnd)}${preset('هذه السنة', `${y}-01-01`, d)}
      <div class="field" style="margin:0"><label for="fr-f">من</label><input class="inp" id="fr-f" type="date" value="${RF.from}"></div>
      <div class="field" style="margin:0"><label for="fr-t">إلى</label><input class="inp" id="fr-t" type="date" value="${RF.to}"></div>
      <button class="btn sm" id="frX">${ic('download')} تصدير إكسل</button><button class="btn sm" id="frP">${ic('form')} PDF</button></div>
    <div class="grid g4" style="margin-bottom:14px" id="frCards">${card('الإيرادات المحصّلة', sar(R.income), 'ok')}${card('المصروفات', sar(R.expense), 'bad')}${card('صافي الفترة', `<span data-frnet class="${R.net < 0 ? 'neg' : ''}">${sar(R.net)}</span>`, R.net < 0 ? 'bad' : 'ok')}${card('متأخرات أكثر من 30 يومًا', sar(R.overdue), 'warn')}</div>
    <div class="card pad rv" style="margin-bottom:14px"><h3 style="margin-top:0">الإيرادات مقابل المصروفات لكل بند</h3><div class="tblwrap"><table class="tb" id="frB"><thead><tr><th>البند</th><th>المحصّل</th><th>المسترد</th><th>المصروفات</th><th>الصافي</th></tr></thead>
      <tbody>${R.buckets.map(b => `<tr data-frb="${b.key}"><td>${b.label}</td><td class="num">${fmtNum(b.income)}</td><td class="num">${fmtNum(b.refund)}</td><td class="num">${fmtNum(b.expense)}</td><td class="num"><b class="${b.net < 0 ? 'neg' : ''}">${fmtNum(b.net)}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr><th>الإجمالي</th><th class="num">${fmtNum(R.buckets.reduce((a, b) => a + b.income, 0))}</th><th class="num">${fmtNum(R.buckets.reduce((a, b) => a + b.refund, 0))}</th><th class="num">${fmtNum(R.expense)}</th><th class="num">${fmtNum(R.net)}</th></tr></tfoot></table></div>
      <p class="hint" style="margin-bottom:0">المصروف المرتبط بباقة يُحسب على الباقات، والمرتبط بدفعة على البرامج، والباقي «مصروفات عامة».</p></div>
    <div class="grid g2" style="margin-bottom:14px">
      <div class="card pad rv"><h3 style="margin-top:0">المصروفات حسب النوع</h3>${R.types.length ? `<div id="frT">${R.types.map(t => `<div class="fr-bar"><span>${esc(t.type)} <small class="hint">(${fmtNum(t.count)})</small></span><i style="--w:${(t.amount / maxT * 100).toFixed(1)}%"></i><b class="num">${fmtNum(t.amount)}</b></div>`).join('')}</div>` : '<p class="hint">لا مصروفات في الفترة.</p>'}</div>
      <div class="card pad rv"><h3 style="margin-top:0">التدفق النقدي حسب الطريقة</h3>${R.methods.length ? `<table class="tb" id="frM"><thead><tr><th>الطريقة</th><th>داخل</th><th>خارج</th><th>الصافي</th></tr></thead><tbody>${R.methods.map(m => `<tr><td>${m.label}</td><td class="num">${fmtNum(m.in)}</td><td class="num">${fmtNum(m.out)}</td><td class="num"><b class="${m.net < 0 ? 'neg' : ''}">${fmtNum(m.net)}</b></td></tr>`).join('')}</tbody></table>` : '<p class="hint">لا حركة في الفترة.</p>'}</div></div>
    <div class="grid g2">
      <div class="card pad rv"><h3 style="margin-top:0">الحركة الشهرية</h3>${R.months.length ? `<div id="frMo">${R.months.map(m => `<div class="fr-mo"><span>${monthName(m.month)}</span><div><i class="in" style="--w:${(m.income / maxM * 100).toFixed(1)}%" title="محصّل ${fmtNum(m.income)}"></i><i class="out" style="--w:${(m.expense / maxM * 100).toFixed(1)}%" title="مصروف ${fmtNum(m.expense)}"></i></div><b class="num ${m.net < 0 ? 'neg' : ''}">${fmtNum(m.net)}</b></div>`).join('')}</div><p class="hint" style="margin-bottom:0"><span class="fr-key in"></span> المحصّل · <span class="fr-key out"></span> المصروف · الرقم = الصافي</p>` : '<p class="hint">لا حركة في الفترة.</p>'}</div>
      <div class="card pad rv"><h3 style="margin-top:0">أعمار المتأخرات (حتى اليوم)</h3><table class="tb" id="frA"><thead><tr><th>عمر الطلب</th><th>الطلبات</th><th>المتبقي</th></tr></thead><tbody>${R.aging.map(a => `<tr data-fra="${a.key}"><td>${a.label}</td><td class="num">${fmtNum(a.count)}</td><td class="num">${fmtNum(a.amount)}</td></tr>`).join('')}</tbody><tfoot><tr><th>الإجمالي</th><th class="num">${fmtNum(R.aging.reduce((s, a) => s + a.count, 0))}</th><th class="num">${fmtNum(R.receivable)}</th></tr></tfoot></table>
        <p class="hint" style="margin-bottom:0">الطلبات الموافق عليها غير الملغاة التي عليها متبقٍ، حسب تاريخ الطلب. أقساط الباقات تستحق يوم 27 فتظهر هنا قبل أن تتأخر فعلًا.</p></div></div>`;
  const set = () => pageFReports();
  $$('[data-frp]').forEach(b => b.onclick = () => { [RF.from, RF.to] = b.dataset.frp.split('|'); set(); });
  $('#fr-f').onchange = e => { RF.from = e.target.value; set(); }; $('#fr-t').onchange = e => { RF.to = e.target.value; set(); };
  $('#frX').onclick = () => download(writeXlsx([
    ['التقرير المالي', `${RF.from} إلى ${RF.to}`], [], ['البند', 'المحصّل', 'المسترد', 'المصروفات', 'الصافي'], ...R.buckets.map(b => [b.label, b.income, b.refund, b.expense, b.net]), ['الإجمالي', '', '', R.expense, R.net],
    [], ['نوع المصروف', 'العدد', 'المبلغ'], ...R.types.map(t => [t.type, t.count, t.amount]),
    [], ['الطريقة', 'داخل', 'خارج', 'الصافي'], ...R.methods.map(m => [m.label, m.in, m.out, m.net]),
    [], ['الشهر', 'المحصّل', 'المصروف', 'الصافي'], ...R.months.map(m => [m.month, m.income, m.expense, m.net]),
    [], ['عمر المتأخرات', 'الطلبات', 'المتبقي'], ...R.aging.map(a => [a.label, a.count, a.amount])], 'التقرير'), `sama-finance-${RF.from}-${RF.to}.xlsx`);
  $('#frP').onclick = () => printDocs([reportDoc(R)], 'التقرير المالي');
}

function reportDoc(R){
  const tbl = (head, rows, foot) => `<table class="inv-t" style="margin-bottom:12px"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody>${foot ? `<tfoot><tr>${foot.map(c => `<th>${c}</th>`).join('')}</tr></tfoot>` : ''}</table>`;
  return docShell({ docNo:`FIN-${RF.from.replace(/-/g, '')}-${RF.to.replace(/-/g, '')}`, title:'التقرير المالي', sub:`من ${fmtShort(RF.from)} إلى ${fmtShort(RF.to)}`,
    stats:[['المحصّل', fmtNum(R.income), 'ok'], ['المصروفات', fmtNum(R.expense)], ['الصافي', fmtNum(R.net), R.net < 0 ? '' : 'ok'], ['المتأخرات', fmtNum(R.overdue)]],
    body:`<h3>الإيرادات مقابل المصروفات لكل بند</h3>${tbl(['البند', 'المحصّل', 'المسترد', 'المصروفات', 'الصافي'], R.buckets.map(b => [b.label, fmtNum(b.income), fmtNum(b.refund), fmtNum(b.expense), fmtNum(b.net)]), ['الإجمالي', '', '', fmtNum(R.expense), fmtNum(R.net)])}
      <h3>المصروفات حسب النوع</h3>${R.types.length ? tbl(['النوع', 'العدد', 'المبلغ'], R.types.map(t => [esc(t.type), fmtNum(t.count), fmtNum(t.amount)])) : '<p>لا مصروفات.</p>'}
      <h3>التدفق النقدي حسب الطريقة</h3>${R.methods.length ? tbl(['الطريقة', 'داخل', 'خارج', 'الصافي'], R.methods.map(m => [m.label, fmtNum(m.in), fmtNum(m.out), fmtNum(m.net)])) : '<p>لا حركة.</p>'}
      <h3>أعمار المتأخرات</h3>${tbl(['عمر الطلب', 'الطلبات', 'المتبقي'], R.aging.map(a => [a.label, fmtNum(a.count), fmtNum(a.amount)]), ['الإجمالي', '', fmtNum(R.receivable)])}`,
    note:'الإيرادات من الفواتير السارية بتاريخ إصدارها بعد خصم إشعارات الاسترداد، والمصروفات بتاريخ صرفها. المدخلات غير خاضعة للضريبة حاليًا. مستند داخلي.' });
}
