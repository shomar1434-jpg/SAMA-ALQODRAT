/* بطاقة «التقرير التفصيلي» في بوابة ولي الأمر (الخطوة CZ) وفي «لوحتي» للمتدرب (الخطوة DN): اختيار الفترة ثم معاينة A4 وطباعة / حفظ PDF */
import { $, addDays, riyadhNow, fmtShort, fmtNum } from './utils.js';
import { ic, toast } from './views2_head.js';
import { printDocs, docShell, fmtGreg } from './print_core.js';
import { detailedReport, detailedBody, firstDate, tone } from './detailed_report.js';

export const DR_RANGES = [['all', 'من أول حضور حتى اليوم'], ['30', 'آخر 30 يومًا'], ['7', 'آخر 7 أيام'], ['custom', 'فترة أخرى']];

export function rangeOf(D, id, kind, from, to, n = riyadhNow()){
  if(kind === 'custom') return { from, to };
  if(kind === '30' || kind === '7') return { from:addDays(n.date, -(+kind - 1)), to:n.date };
  return { from:firstDate(D, id, n), to:n.date };
}

export function detailedCard(D, id){
  const n = riyadhNow(), f = firstDate(D, id, n);
  return `<div class="card pad rv" id="drCard" style="margin-bottom:16px"><div style="display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap">
      <div style="flex:1;min-width:220px"><h3 class="ctitle" style="margin:0 0 4px">${ic('form')}التقرير التفصيلي</h3>
        <p class="hint" style="margin:0">تقرير A4 بالرسوم والبطاقات: الحضور والغياب، والواجبات ونسبة أدائها، والاختبارات ونتائجها، وتحليل المهارات والتوصيات. احفظه PDF من نافذة الطباعة.</p></div>
      <div style="display:grid;gap:8px;min-width:220px">
        <div class="field" style="margin:0"><label for="drK">الفترة</label><select class="inp" id="drK">${DR_RANGES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>
        <div id="drC" class="grid g2" hidden><div class="field" style="margin:0"><label for="drF">من</label><input class="inp" type="date" id="drF" value="${f}" max="${n.date}"></div>
          <div class="field" style="margin:0"><label for="drT">إلى</label><input class="inp" type="date" id="drT" value="${n.date}" max="${n.date}"></div></div>
        <span class="hint" id="drR">${fmtShort(f)} – ${fmtShort(n.date)}</span>
        <button class="btn pri" id="drGo">${ic('form')} عرض التقرير وطباعته</button></div></div></div>`;
}

export function bindDetailedCard(D, id){
  if(!$('#drCard')) return;
  const cur = () => rangeOf(D, id, $('#drK').value, $('#drF').value, $('#drT').value);
  const upd = () => { $('#drC').hidden = $('#drK').value !== 'custom'; const r = cur(); $('#drR').textContent = r.from && r.to ? `${fmtShort(r.from)} – ${fmtShort(r.to)}` : ''; };
  $('#drK').onchange = upd; $('#drF').onchange = upd; $('#drT').onchange = upd;
  $('#drGo').onclick = () => { const r = cur();
    if(!r.from || !r.to || r.from > r.to) return toast('اختر فترة صحيحة: البداية قبل النهاية');
    printDocs([detailedDoc(detailedReport(D, id, r))], 'التقرير التفصيلي'); };
}

/* المستند المطبوع بالنموذج المعتمد (docShell) */
export function detailedDoc(r){
  const A = r.attendance, H = r.hw, E = r.exams;
  return docShell({ docNo:`DR-${r.range.to.replace(/-/g, '')}-${String(r.trainee.id).replace(/[^a-z0-9]/gi, '').slice(-5).toUpperCase()}`, title:'التقرير التفصيلي للمتدرب', sub:'الحضور والواجبات والاختبارات وتحليل المهارات',
    info:[['المتدرب', r.trainee.name, 'wide'], ['القسم', r.sections.join('، ') || '—'], ['الخدمة', [...r.plans, ...r.programs].join('، ') || '—'], ['من', fmtGreg(r.range.from)], ['إلى', fmtGreg(r.range.to)]],
    stats:[['نسبة الحضور', A.rate == null ? '—' : fmtNum(A.rate) + '٪', tone(A.rate) === 'mute' ? '' : tone(A.rate)], ['الغياب', fmtNum(A.absent), A.absent ? 'bad' : 'ok'], ['أداء الواجبات', H.avg == null ? '—' : fmtNum(H.avg) + '٪', tone(H.avg) === 'mute' ? '' : tone(H.avg)], ['متوسط الاختبارات', E.avg == null ? '—' : fmtNum(E.avg) + '٪', tone(E.avg) === 'mute' ? '' : tone(E.avg)], ['المؤشر العام', r.overall == null ? '—' : fmtNum(r.overall) + '٪', tone(r.overall) === 'mute' ? '' : tone(r.overall)]],
    body:detailedBody(r), note:'تقرير تلقائي من نظام المركز للمتدرب وولي أمره للاطلاع والمتابعة. تُحتسب كل نتيجة بتاريخ تسليمها الفعلي داخل الفترة، ونتائج المحاكي مؤشر جاهزية تدريبي وليست درجة قياس.' });
}
