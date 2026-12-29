/* نواة الطباعة والتصدير: ترويسة المركز، معاينة A4، وCSV (الخطوة DL). نماذج الكشوف الإدارية في print.js. */
import { riyadhNow, t12, esc, $, fmtNum } from './utils.js';
import { LOGOS } from './logos.js';
import { CENTER } from './catalog.js';
import { ic, toast } from './views2_head.js';
import { closeModal } from './ui_kit.js';
import { printReady } from './moments.js';

export const fmtHijri = d => { try{ return new Date(d+'T12:00:00Z').toLocaleDateString('ar-SA-u-ca-islamic-umalqura',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}); }catch(e){ return ''; } };
export const fmtGreg = d => new Date(d+'T12:00:00Z').toLocaleDateString('ar-SA-u-ca-gregory',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
export const fmtMonth = m => new Date(m+'-15T12:00:00Z').toLocaleDateString('ar-SA-u-ca-gregory',{month:'long',year:'numeric',timeZone:'UTC'});
export const nowStamp = () => { const n=riyadhNow(); return `${fmtGreg(n.date)} الساعة ${t12(n.hm)}`; };
export function docShell({docNo, title, sub, info, stats, body, note, land}){
  return `<div class="pdoc ${land?'land':''}"><table class="pframe"><thead><tr><td>
      <div class="ph-logos"><img src="${LOGOS.tvtc}" alt=""><img src="${LOGOS.nelc}" alt=""><img src="${LOGOS.sama}" alt=""></div>
      <div class="ph-title"><div><h1>${title}</h1><span>${sub}</span></div><div class="ph-no"><span>رقم المستند</span><b dir="ltr">${docNo}</b></div></div>
    </td></tr></thead>
    <tfoot><tr><td><div class="pf">
      <div class="pf-main"><b>${CENTER.name}</b><span>سجل تجاري ${CENTER.cr} · معتمد من ${CENTER.accreditor}</span></div>
      <div class="pf-items"><span>${ic('pin')}${CENTER.address} · ص.ب ${CENTER.pobox}</span><span dir="ltr">${ic('phone')}${CENTER.phones.join(' · ')}</span><span dir="ltr">${ic('mail')}${CENTER.email}</span></div>
    </div></td></tr></tfoot>
    <tbody><tr><td>
      ${info?`<div class="pinfo">${info.map(([k,v,w])=>`<div class="${w||''}"><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>`:''}
      ${stats?`<div class="pstats" style="grid-template-columns:repeat(${stats.length},1fr)">${stats.map(([k,v,t])=>`<div class="${t||''}"><span>${k}</span><b>${v}</b></div>`).join('')}</div>`:''}
      ${body}
      ${note?`<div class="pnote">${note} حُرّر في ${nowStamp()}.</div>`:''}
      <div class="psign"><div><span>مدير المركز</span><i></i><small>الاسم والتوقيع</small></div><div class="stamp"><span>ختم المركز</span><i></i></div></div>
    </td></tr></tbody></table></div>`;
}
/* ---------- المعاينة والطباعة ---------- */
export function printDocs(docs, title){
  closeModal();
  const root=$('#printRoot');
  root.innerHTML = `<div class="pbar"><div><b>${esc(title)}</b><span class="hint" style="color:#cfe7e2">${fmtNum(docs.length)} ${docs.length===1?'مستند':'مستندات'} · A4 · احفظه PDF من نافذة الطباعة</span></div>
      <div style="display:flex;gap:8px"><button class="btn sm" id="pbBack">${ic('prev')} رجوع</button><button class="btn pri sm" id="pbGo">${ic('form')} طباعة</button></div></div>
    <p class="pwarn">لحفظ المستند PDF من الجوال: آيفون: اضغط «طباعة» ثم زر المشاركة ثم «حفظ في الملفات». أندرويد: اختر «حفظ بتنسيق PDF» من قائمة الطابعات.</p>
    <div class="ppages">${docs.join('')}</div>`;
  root.classList.add('on'); document.body.classList.add('printing'); root.scrollTop=0;
  printReady($('#pbGo'), $('.ppages',root), `${ic('form')} طباعة`);   // حلقة التجهيز حتى تكتمل صور المستند وخطوطه
  $('#pbBack').onclick=closePrint;
  $('#pbGo').onclick=()=>{ try{ window.print(); }catch(e){ toast('الطباعة غير متاحة في هذا العرض'); } };
}
export function closePrint(){ const r=$('#printRoot'); if(!r) return; r.classList.remove('on'); r.innerHTML=''; document.body.classList.remove('printing'); }
/* ---------- التصدير إلى Excel (CSV بترميز يقرؤه Excel العربي) ---------- */
export let _dlNs; 
export const dlNs = () => _dlNs ?? (_dlNs = (window.claude && typeof window.claude.use==='function') ? window.claude.use('downloads').catch(()=>null) : Promise.resolve(null));
export async function exportCSV(name, rows){
  const txt='\ufeff'+rows.map(r=>r.map(v=>{ const s=String(v??''); return /[",\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s; }).join(',')).join('\r\n');
  const msg=`صُدّر ${fmtNum(rows.length-1)} صفًا إلى ${name}.csv`;
  const dl = await Promise.race([dlNs(), new Promise(r=>setTimeout(()=>r(null),1500))]);
  if(dl){ try{ await dl.save({filename:name+'.csv', data:txt}); toast(msg); }catch(e){ toast(e?.code==='declined'?'أُلغي التنزيل':'تعذّر التنزيل هنا، استخدم زر النسخ'); } return; }
  try{ const url=URL.createObjectURL(new Blob([txt],{type:'text/csv;charset=utf-8'})); const a=document.createElement('a'); a.href=url; a.download=name+'.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),4000); toast(msg); }
  catch(e){ toast('تعذّر التنزيل هنا، استخدم زر النسخ'); }
}
