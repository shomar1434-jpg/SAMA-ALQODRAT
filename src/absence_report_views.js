/* لوحة الإدارة: تقرير الغياب (#admin-absence) — الخطوة CB، طلب المالك 2 ديسمبر.
   قائمة بكل متدرب غائب (الاسم، الخدمة، القسم، عدد أيام الغياب، آخر غياب، حالة الإبلاغ)،
   والضغط على الاسم يفتح أيام الغياب بتواريخها مع ثلاثة إجراءات: طباعة إشعار رسمي (A4)،
   وواتساب لولي الأمر من جهاز المسؤول (لا إرسال آلي)، وإشعار في بوابة ولي الأمر يُسجَّل وقت اطّلاعه عليه. */
import { pageOf, moreHtml, bindMore } from './rows.js';
import { $, $$, DAYS, dowOf, esc, fmtDate, fmtNum, fmtShort, matchQ, nameCmp, riyadhNow, t12 } from './utils.js';
import { ic, emptyBox, toast } from './views2_head.js';
import { Store } from './data2.js';
import { titleBar } from './ui_kit.js';
import { AD, reloadAD } from './admin_state.js';
import { modal, closeModal } from './ui_kit.js';
import { setBusy } from './ui_kit.js';
import { SECTIONS } from './qudurat.js';
import { docShell, printDocs, exportCSV, fmtHijri, fmtGreg } from './print_core.js';
import { intlPhone, waTo } from './absence_notify.js';
import { daysWord, absenceRows, guardianLinked, noticeText, sentNotice, NOTICE_ASK, PORTAL_MAX } from './absence_report.js';

const F = { q:'', sec:'all', kind:'all', from:'', to:'', min:1, sort:'days', tests:false };
const KIND_TXT = { all:'الباقات والبرامج', pkg:'باقات القدرات والتحصيلي', program:'البرامج التدريبية' };
const waKey = 'sama_wa_absrep';
const waLog = () => { try { return JSON.parse(localStorage.getItem(waKey) || '{}'); } catch(e){ return {}; } };
const waMark = k => { try { const o = waLog(); o[k] = new Date().toISOString(); localStorage.setItem(waKey, JSON.stringify(o)); } catch(e){} };
const stamp = iso => { const d = new Date(iso); return `${fmtShort(d.toLocaleDateString('en-CA', { timeZone:'Asia/Riyadh' }))} ${t12(d.toLocaleTimeString('en-GB', { timeZone:'Asia/Riyadh', hour:'2-digit', minute:'2-digit' }))}`; };
const period = () => ({ from:F.from || null, to:F.to || null });
const periodTxt = () => F.from || F.to ? `${F.from ? 'من ' + fmtShort(F.from) : 'منذ البداية'}${F.to ? ' إلى ' + fmtShort(F.to) : ' حتى اليوم'}` : 'منذ بداية كل خدمة حتى اليوم';

function rows(){
  return absenceRows(AD, { ...period(), tests:F.tests })
    .filter(r => r.days >= F.min && (F.sec === 'all' || r.section === F.sec) && (F.kind === 'all' || r.kind === F.kind) && matchQ(F.q, r.t.full_name, r.t.national_id, r.t.phone, r.label))
    .sort((a, b) => F.sort === 'name' ? nameCmp(a.t.full_name, b.t.full_name) : (b.days - a.days) || nameCmp(a.t.full_name, b.t.full_name));
}
function statusHtml(r){
  const n = sentNotice(AD, r.t.id), w = waLog()[r.key];
  const parts = [];
  if(n) parts.push(n.read_at ? `<span class="pill ok" data-abst="read">اطّلع ولي الأمر ${stamp(n.read_at)}</span>` : `<span class="pill info" data-abst="sent">أُرسل للبوابة ${stamp(n.at)}</span>`);
  if(w) parts.push(`<span class="pill g" data-abst="wa">واتساب ${stamp(w)}</span>`);
  return parts.join(' ') || '<span class="pill warn" data-abst="none">لم يُبلَّغ</span>';
}

export function pageAbsence(){
  const m = $('#main'), list = rows(), total = list.reduce((s, r) => s + r.days, 0), told = list.filter(r => sentNotice(AD, r.t.id) || waLog()[r.key]).length;
  m.innerHTML = titleBar(`${ic('alert')}تقرير الغياب`, 'تقرير الغياب <em>لكل متدرب</em>',
      'أيام غياب كل متدرب بتواريخها في باقات القدرات والتحصيلي والبرامج التدريبية. اضغط الاسم لعرض التفاصيل وإبلاغ ولي الأمر وطباعة إشعار رسمي.') +
    `<div class="card pad rv">
      <div class="filters" style="flex-wrap:wrap;gap:8px">
        <label class="sr-only" for="abQ">بحث</label><input class="inp" id="abQ" type="search" placeholder="ابحث بالاسم أو الهوية أو الجوال" value="${esc(F.q)}" style="flex:1 1 200px">
        <label class="sr-only" for="abSec">القسم</label><select class="inp" id="abSec">${[['all', 'كل الأقسام'], ['boys', SECTIONS.boys], ['girls', SECTIONS.girls]].map(([k, v]) => `<option value="${k}" ${F.sec === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <label class="sr-only" for="abKind">الخدمة</label><select class="inp" id="abKind">${Object.entries(KIND_TXT).map(([k, v]) => `<option value="${k}" ${F.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <label class="sr-only" for="abMin">أيام الغياب</label><select class="inp" id="abMin">${[1, 2, 3, 5, 7, 10].map(v => `<option value="${v}" ${F.min === v ? 'selected' : ''}>غاب ${v === 1 ? 'يومًا' : fmtNum(v) + ' أيام'} فأكثر</option>`).join('')}</select>
        <label class="sr-only" for="abSort">الترتيب</label><select class="inp" id="abSort"><option value="days" ${F.sort === 'days' ? 'selected' : ''}>الأكثر غيابًا أولًا</option><option value="name" ${F.sort === 'name' ? 'selected' : ''}>هجائيًا</option></select>
      </div>
      <div class="filters" style="flex-wrap:wrap;gap:8px;margin-top:8px;align-items:center">
        <label for="abFrom" class="hint">من</label><input class="inp" id="abFrom" type="date" value="${F.from}" max="${riyadhNow().date}">
        <label for="abTo" class="hint">إلى</label><input class="inp" id="abTo" type="date" value="${F.to}" max="${riyadhNow().date}">
        <label class="chk" style="min-height:44px"><input type="checkbox" id="abTests" ${F.tests ? 'checked' : ''}> إظهار الحسابات التجريبية</label>
        <span style="flex:1"></span>
        <button class="btn sm" id="abPrint" ${list.length ? '' : 'disabled'}>${ic('printer')} طباعة الكشف</button>
        <button class="btn sm" id="abCsv" ${list.length ? '' : 'disabled'}>${ic('copy')} Excel</button>
      </div>
      <p class="hint" data-absum style="margin:10px 0 0">${periodTxt()} · <b>${fmtNum(list.length)}</b> متدربًا غائبًا · مجموع أيام الغياب <b>${fmtNum(total)}</b> · أُبلغ <b>${fmtNum(told)}</b> منهم</p>
    </div>
    ${list.length ? `<div class="tbw rv" style="--i:1"><table class="tb" id="abList"><thead><tr><th>المتدرب</th><th>الخدمة</th><th>القسم</th><th>أيام الغياب</th><th>آخر غياب</th><th>نسبة الحضور</th><th>الإبلاغ</th></tr></thead><tbody>
      ${pageOf('absence', list, F).map(r => `<tr><td><button type="button" class="linkbtn" data-abo="${r.key}" style="min-height:44px;text-align:start">${esc(r.t.full_name)}</button></td>
        <td>${esc(r.label)}</td><td>${SECTIONS[r.section] || ''}</td>
        <td class="num"><b data-abd>${fmtNum(r.days)}</b>${r.prior ? `<div class="hint">منها ${fmtNum(r.prior)} قبل المتابعة</div>` : ''}</td>
        <td>${r.last ? fmtShort(r.last) : '—'}</td><td class="num">${r.rate == null ? '—' : fmtNum(r.rate) + '٪'}</td><td>${statusHtml(r)}</td></tr>`).join('')}</tbody></table>${moreHtml('absence')}</div>`
      : emptyBox('لا غياب في هذا النطاق', 'جرّب توسيع الفترة أو تغيير المرشحات.')}`;
  const redraw = () => pageAbsence(); bindMore('absence', redraw);
  $('#abQ').oninput = e => { F.q = e.target.value; clearTimeout(pageAbsence.t); pageAbsence.t = setTimeout(() => { const old = $('#abQ'); if(!old) return; const pos = old.selectionStart; redraw(); const i = $('#abQ'); i.focus(); try { i.setSelectionRange(pos, pos); } catch(_){} }, 200); };
  $('#abSec').onchange = e => { F.sec = e.target.value; redraw(); };
  $('#abKind').onchange = e => { F.kind = e.target.value; redraw(); };
  $('#abMin').onchange = e => { F.min = +e.target.value; redraw(); };
  $('#abSort').onchange = e => { F.sort = e.target.value; redraw(); };
  $('#abFrom').onchange = e => { F.from = e.target.value; if(F.to && F.from > F.to) F.to = F.from; redraw(); };
  $('#abTo').onchange = e => { F.to = e.target.value; if(F.from && F.to < F.from) F.from = F.to; redraw(); };
  $('#abTests').onchange = e => { F.tests = e.target.checked; redraw(); };
  $$('[data-abo]').forEach(b => b.onclick = () => noticeModal(b.dataset.abo));
  if($('#abPrint')) $('#abPrint').onclick = () => printDocs([listDoc(list)], 'تقرير الغياب');
  if($('#abCsv')) $('#abCsv').onclick = () => exportCSV(`تقرير-الغياب-${riyadhNow().date}`, [['المتدرب', 'السجل المدني', 'الخدمة', 'القسم', 'أيام الغياب', 'تواريخ الغياب', 'أيام التأخر', 'نسبة الحضور', 'آخر إبلاغ للبوابة', 'اطّلاع ولي الأمر'],
    ...list.map(r => { const n = sentNotice(AD, r.t.id); return [r.t.full_name, r.t.national_id || '', r.label, SECTIONS[r.section] || '', r.days, r.absent.map(a => a.date).join(' ، '), r.late.length, r.rate ?? '', n ? n.at : '', n?.read_at || '']; })]);
}

/* نافذة المتدرب: أيام الغياب بالتاريخ والإجراءات الثلاثة */
function noticeModal(key){
  const r = absenceRows(AD, { ...period(), tests:true }).find(x => x.key === key); if(!r) return;
  const t = r.t, g = intlPhone(t.guardian_phone), phone = g ? t.guardian_phone : t.phone, linked = guardianLinked(AD, t.id), n = sentNotice(AD, t.id);
  const wa = waTo(phone, noticeText(r, period()));
  modal(`<h3>${ic('alert')} غياب ${esc(t.full_name)}</h3>
    <p class="hint" style="margin:4px 0 10px">${esc(r.label)} · قسم ${SECTIONS[r.section] || ''} · ${periodTxt()}</p>
    <div class="det-stats" style="margin-bottom:10px;display:flex;flex-wrap:wrap;gap:12px"><div><b class="num" data-and>${fmtNum(r.days)}</b><span>أيام الغياب</span></div><div><b class="num">${fmtNum(r.held)}</b><span>جلسات منعقدة</span></div><div><b class="num">${fmtNum(r.attended)}</b><span>حضور</span></div><div><b class="num">${fmtNum(r.late.length)}</b><span>تأخر</span></div><div><b class="num">${r.rate == null ? '—' : fmtNum(r.rate) + '٪'}</b><span>نسبة الحضور</span></div></div>
    ${r.absent.length ? `<div class="tblwrap" style="max-height:280px"><table class="tb" id="anDays"><thead><tr><th>م</th><th>اليوم</th><th>التاريخ</th><th>الهجري</th><th>الجلسة</th></tr></thead><tbody>
      ${r.absent.map((a, i) => `<tr><td class="num">${fmtNum(i + 1)}</td><td>${DAYS[dowOf(a.date)]}</td><td>${fmtGreg(a.date)}</td><td>${fmtHijri(a.date)}</td><td class="num">${t12(a.start)} – ${t12(a.end)}</td></tr>`).join('')}</tbody></table></div>` : ''}
    ${r.prior ? `<p class="hint">و${fmtNum(r.prior)} أيام غياب مسجّلة في الكشوف اليدوية قبل بدء المتابعة في المنصة (بلا تواريخ).</p>` : ''}
    ${r.late.length ? `<details style="margin-top:8px"><summary>أيام التأخر (${fmtNum(r.late.length)})</summary><ul class="hint">${r.late.map(l => `<li>${fmtDate(l.date)}${l.time ? ' · ' + t12(l.time) : ''}</li>`).join('')}</ul></details>` : ''}
    <div class="alert t-info" style="margin-top:10px"><span class="aic">${ic('send')}</span><div>
      <b style="font-weight:500">حالة الإبلاغ</b><div data-anst>${statusHtml(r)}</div>
      <div class="hint">${g ? `جوال ولي الأمر: <span dir="ltr">${esc(t.guardian_phone)}</span>` : `لا يوجد جوال ولي أمر مسجّل؛ رسالة واتساب تذهب إلى جوال المتدرب <span dir="ltr">${esc(t.phone || '')}</span>.`}
        ${linked ? '' : ' · بوابة ولي الأمر غير مفعّلة لهذا المتدرب، فاعتمد على واتساب والإشعار المطبوع.'}</div></div></div>
    <p class="hint" style="margin:8px 0">يتضمن الإشعار: «${esc(NOTICE_ASK.replace('{ابنكم}', t.gender === 'أنثى' ? 'ابنتكم' : 'ابنكم'))}»</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">
      <button class="btn ghost" id="anX">إغلاق</button>
      <button class="btn" id="anPrint">${ic('printer')} طباعة / PDF</button>
      ${wa ? `<a class="btn" id="anWa" href="${esc(wa)}" target="_blank" rel="noopener">${ic('send')} واتساب ${g ? 'لولي الأمر' : 'للمتدرب'}</a>` : `<button class="btn" disabled>لا يوجد جوال صالح</button>`}
      <button class="btn pri" id="anPortal" ${linked ? '' : 'disabled'}>${ic('bell')} ${n ? 'إعادة الإرسال إلى' : 'إرسال إلى'} بوابة ولي الأمر</button>
    </div>`);
  $('#anX').onclick = closeModal;
  $('#anPrint').onclick = () => printDocs([noticeDoc(r)], 'إشعار غياب');
  if($('#anWa')) $('#anWa').onclick = () => { waMark(r.key); setTimeout(() => { pageAbsence(); noticeModal(key); }, 300); };
  $('#anPortal').onclick = async e => { const b = e.currentTarget; setBusy(b, true, 'جارٍ الإرسال');
    try { await Store.adminNotify({ audience:'guardian', scope:'trainee', trainee_id:t.id, text:noticeText(r, { ...period(), max:PORTAL_MAX }) });
      await reloadAD(); toast('وصل الإشعار إلى بوابة ولي الأمر، ويُسجَّل وقت اطّلاعه عليه'); pageAbsence(); noticeModal(key); }
    catch(err){ toast(err.message); setBusy(b, false); } };
}

/* الإشعار الرسمي المطبوع (A4) */
function noticeDoc(r){
  const t = r.t, girl = t.gender === 'أنثى', son = girl ? 'ابنتكم' : 'ابنكم', n = sentNotice(AD, t.id), today = riyadhNow().date;
  return docShell({ docNo:`ABS-${String(t.national_id || t.id).slice(-4)}-${today.replace(/-/g, '')}`, title:'إشعار غياب متدرب', sub:'توثيق إبلاغ ولي الأمر بأيام الغياب',
    info:[[girl ? 'اسم المتدربة' : 'اسم المتدرب', t.full_name, 'wide'], ['السجل المدني', t.national_id || '—'], ['القسم', SECTIONS[r.section] || '—'], ['الخدمة', r.label, 'wide'], ['الفترة', periodTxt()], ['جوال ولي الأمر', t.guardian_phone || '—']],
    stats:[['الجلسات المنعقدة', fmtNum(r.held)], ['الحضور', fmtNum(r.attended), 'ok'], ['أيام الغياب', fmtNum(r.days), 'bad'], ['التأخر', fmtNum(r.late.length), 'warn'], ['نسبة الحضور', r.rate == null ? '—' : fmtNum(r.rate) + '٪']],
    body:`<p style="margin:0 0 8px">السلام عليكم ورحمة الله وبركاته، ولي أمر ${girl ? 'المتدربة' : 'المتدرب'} المكرم،</p>
      <p style="margin:0 0 8px">نفيدكم بغياب ${son} عن ${esc(r.label)} (${fmtNum(r.days)}) ${daysWord(r.days)} في الأيام الموضحة أدناه${r.prior ? `، منها (${fmtNum(r.prior)}) مسجّلة في كشوف المركز قبل بدء المتابعة الإلكترونية` : ''}.</p>
      ${r.absent.length ? `<table class="ptab"><thead><tr><th style="width:30px">م</th><th>اليوم</th><th>التاريخ الميلادي</th><th>التاريخ الهجري</th><th>وقت الجلسة</th></tr></thead><tbody>
        ${r.absent.map((a, i) => `<tr><td>${fmtNum(i + 1)}</td><td>${DAYS[dowOf(a.date)]}</td><td>${fmtGreg(a.date)}</td><td>${fmtHijri(a.date)}</td><td>${t12(a.start)} – ${t12(a.end)}</td></tr>`).join('')}</tbody></table>` : ''}
      <p style="margin:10px 0 0;font-weight:600">${NOTICE_ASK.replace('{ابنكم}', son)}</p>
      ${n ? `<p style="margin:8px 0 0;font-size:12px">أُرسل هذا الإشعار إلى بوابة ولي الأمر في ${stamp(n.at)}${n.read_at ? `، واطّلع عليه في ${stamp(n.read_at)}` : ''}.</p>` : ''}`,
    note:'صدر هذا الإشعار من سجل الحضور الإلكتروني للمركز.' });
}

/* كشف القائمة المعروضة (A4) */
function listDoc(list){
  return docShell({ docNo:`ABSL-${riyadhNow().date.replace(/-/g, '')}`, title:'تقرير الغياب', sub:`${KIND_TXT[F.kind]} · ${F.sec === 'all' ? 'كل الأقسام' : 'قسم ' + SECTIONS[F.sec]} · ${periodTxt()}`,
    stats:[['المتدربون الغائبون', fmtNum(list.length)], ['مجموع أيام الغياب', fmtNum(list.reduce((s, r) => s + r.days, 0)), 'bad']],
    body:`<table class="ptab"><thead><tr><th style="width:30px">م</th><th>اسم المتدرب</th><th>الخدمة</th><th style="width:60px">القسم</th><th style="width:60px">أيام الغياب</th><th>تواريخ الغياب</th></tr></thead><tbody>
      ${list.map((r, i) => `<tr><td>${fmtNum(i + 1)}</td><td>${esc(r.t.full_name)}</td><td>${esc(r.label)}</td><td>${SECTIONS[r.section] || ''}</td><td>${fmtNum(r.days)}</td><td style="font-size:11px">${r.absent.map(a => fmtShort(a.date)).join('، ')}${r.prior ? ` (+${fmtNum(r.prior)} قبل المتابعة)` : ''}</td></tr>`).join('')}</tbody></table>`,
    note:'من سجل الحضور الإلكتروني للمركز.' });
}
