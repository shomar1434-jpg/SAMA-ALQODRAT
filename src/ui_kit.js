/* أدوات العرض المشتركة بين كل الصفحات (الخطوة DL): نوافذ، حقول، عناوين، نسخ، واتساب. لا يستورد شيئًا من وحدات لوحة الإدارة، حتى لا تحمّلها الصفحة العامة والبوابات. */
import { $, fmtNum, esc, $$, DAYS, uid, fmtShort, fmtDate, t12 } from './utils.js';
import { reduceMotion, ic, toast } from './views2_head.js';
import { CENTER, CATEGORIES } from './catalog.js';
import { publicBase } from './config.js';
import { progCode } from './data2.js';
import { copyFeedback } from './moments.js';

export function liveSay(t){ const l=$('#live'); if(!l) return; l.textContent=''; setTimeout(()=>{ l.textContent=t; },40); }
export function setBusy(b, on, txt){
  if(!b) return;
  if(on){ if(b.getAttribute('aria-busy')==='true') return; b._html=b.innerHTML; b.disabled=true; b.setAttribute('aria-busy','true'); b.innerHTML=`<span class="spin" aria-hidden="true"></span><span>${txt||'جارٍ التنفيذ'}</span>`; liveSay(txt||'جارٍ التنفيذ'); }
  else { b.disabled=false; b.removeAttribute('aria-busy'); if(b._html!=null){ b.innerHTML=b._html; b._html=null; } }
}
/* ملخص أخطاء النموذج: أعلى النموذج، يستقبل التركيز، وكل بند يقود إلى حقله */
export function showErrorSummary(box, errs){
  if(!errs.length){ box.hidden=true; box.innerHTML=''; return; }
  box.innerHTML = `<h3 id="${box.id}-h">${errs.length===1?'يوجد خطأ واحد يحتاج تصحيحًا':`يوجد ${fmtNum(errs.length)} أخطاء تحتاج تصحيحًا`}</h3><ul>${errs.map(e=>`<li><a href="#" data-fid="${e.id}">${esc(e.label)}: ${esc(e.msg)}</a></li>`).join('')}</ul>`;
  box.hidden=false; box.setAttribute('aria-labelledby', box.id+'-h');
  $$('a[data-fid]',box).forEach(a=>a.onclick=ev=>{ ev.preventDefault(); const el=document.getElementById(a.dataset.fid); if(el){ el.focus(); el.scrollIntoView({block:'center',behavior:reduceMotion()?'auto':'smooth'}); } });
  box.focus(); box.scrollIntoView({block:'start',behavior:reduceMotion()?'auto':'smooth'});
}
/* يربط كل حقل بتسميته ورسالة خطئه (for / aria-describedby) */
export function wireFormA11y(f, prefix){
  $$('.field',f).forEach(fl=>{ const inp=$('input,select,textarea',fl), lab=$('label',fl), er=$('.errtxt',fl); if(!inp) return;
    const n=inp.name||inp.id; inp.id = inp.id || `${prefix}-${n}`; if(lab) lab.htmlFor=inp.id;
    if(er){ er.id=`${inp.id}-err`; er.setAttribute('aria-live','polite'); inp.setAttribute('aria-describedby', er.id); }
    if(lab && lab.querySelector('i')) inp.setAttribute('aria-required','true'); });
}
export const toLatin = v => String(v||'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
/* رابط واتساب المركز: برسالة مجهزة يرسلها المستخدم بنفسه (لا إرسال آلي) */
export const waLink = text => text ? `https://wa.me/${CENTER.whatsapp}?text=${encodeURIComponent(text)}` : CENTER.whatsappLink;
export const svg = d => `<svg class="ic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${d}</svg>`;
export const WA_LOGO = svg('<path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.4-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.5l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.2.3-.9.9-.9 2.2s.9 2.5 1 2.7c.2.2 1.9 2.9 4.6 4 1.7.7 2.3.7 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/>');
/* ---------- لوحة الإدارة: النبذة والشركاء ---------- */
export async function shrinkImage(file, max=360){
  const url=URL.createObjectURL(file); const img=new Image(); img.src=url; await img.decode();
  const k=Math.min(1,max/Math.max(img.width,img.height)), c=document.createElement('canvas'); c.width=Math.round(img.width*k); c.height=Math.round(img.height*k);
  c.getContext('2d').drawImage(img,0,0,c.width,c.height); URL.revokeObjectURL(url);
  let d=c.toDataURL('image/webp',0.9); if(!d.startsWith('data:image/webp')) d=c.toDataURL('image/png'); return d;
}
export const daysTxt = n => n==null ? '—' : n===1 ? 'يوم واحد' : n===2 ? 'يومان' : n<=10 ? `${fmtNum(n)} أيام` : `${fmtNum(n)} يومًا`;
export const hoursTxt = n => n==null ? '—' : n<=10 && n>2 ? `${fmtNum(n)} ساعات` : `${fmtNum(n)} ساعة`;
export const catSort = (a,b) => { const ia=CATEGORIES.indexOf(a), ib=CATEGORIES.indexOf(b); return (ia<0?99:ia)-(ib<0?99:ib) || a.localeCompare(b,'ar'); };
export const daysList = c => (c.days||[]).map(d=>DAYS[d]).join('، ');
export const baseUrl = s => ((s && s.checkin_url || '').trim().replace(/#.*$/,'')) || publicBase();
export const programUrl = (p, s) => baseUrl(s) + '#' + progCode(p);
export const titleBar = (pill, title, p, extra='') => `<div class="ptitle rv"><div><span class="hero-pill">${pill}</span><h2>${title}</h2><p>${p}</p></div><div style="display:flex;gap:8px;flex-wrap:wrap">${extra}</div></div>`;
export const kpiCard = (i, icon, tone, label, val, suf, sub) => `<div class="kpi rv t-${tone}" style="--i:${i}"><span class="kic">${ic(icon)}</span><span>${label}</span><b class="num" data-count="${val}" data-suf="${suf||''}">0</b><small>${sub}</small></div>`;
export const short = s => s.length>24 ? s.slice(0,23)+'…' : s;
export const cohortLabel = c => c.number==null ? (c.section ? `قسم ${c.section}` : 'اشتراك باقة') : `الدفعة ${fmtNum(c.number)}`;
export function makeQR(el, text, size=300){ try{ el.innerHTML=''; new QRCode(el,{text, width:size, height:size, colorDark:'#0D2F33', colorLight:'#ffffff', correctLevel:QRCode.CorrectLevel.M}); }catch(e){ el.innerHTML=`<div class="hint" style="max-width:260px;word-break:break-all;color:#0F2628">${esc(text)}</div>`; } }
export async function copyText(t, msg, btn){ if(btn) return copyFeedback(btn, t, msg||'نُسخ'); try{ await navigator.clipboard.writeText(t); toast(msg||'نُسخ'); }catch(e){ toast('تعذّر النسخ في هذا المتصفح'); } }
/* معرّف عشوائي لهذا المتصفح، لكشف تحضير أكثر من متدرب من جهاز واحد (لا يحوي بيانات شخصية) */
export function deviceId(){ try{ let d=localStorage.getItem('sama_device'); if(!d){ d=uid(); localStorage.setItem('sama_device',d); } return d; }catch(e){ return ''; } }
/* عنوان رسالة رفض التحضير ونصها ونبرتها وأيقونتها (صفحة التحضير وشاشة الترحيب في البوابة) */
export function checkinMsg(r){
    const first = r.name ? `أهلًا ${esc(r.name.split(' ')[0])}. ` : '';
    return {
      bad_code:['رمز اليوم غير صحيح','اكتب الرمز الظاهر على شاشة القاعة.','bad','x'],
      not_found:['السجل المدني غير موجود في كشف الدفعة', `لا يوجد تسجيل بهذا الرقم${r.program?` في ${cohortLabel(r)} من «${esc(r.program)}»`:''}. تأكد من الرقم أو راجع الاستقبال.`,'bad','x'],
      not_in_cohort:['السجل المدني غير موجود في كشف الدفعة', `هذا الرقم غير مسجّل في ${r.number?cohortLabel(r):'الدفعات المنعقدة اليوم'}${r.program?` من «${esc(r.program)}»`:''}. تأكد من الرقم أو راجع الاستقبال.`,'bad','x'],
      no_cohort:['لا توجد دفعة منعقدة', r.upcoming?`تبدأ ${cohortLabel(r.upcoming)} من «${esc(r.program)}» في ${fmtShort(r.upcoming.start)}.`:`لا توجد دفعة منعقدة حاليًا${r.program?` في «${esc(r.program)}»`:''}.`,'warn','calendar'],
      rate_limited:['محاولات كثيرة من هذا الجهاز','انتظر عشر دقائق ثم حاول مرة أخرى، أو راجع الاستقبال.','warn','timer'],
      order_pending:['طلبك لم يُعتمد بعد','لا يُسجَّل الحضور قبل اعتماد طلب التسجيل وتأكيد السداد. راجع إدارة المعهد أو تابع طلبك من بوابتك.','warn','timer'],
      no_program:['البرنامج غير موجود','الباركود لا يطابق أي برنامج. راجع الاستقبال.','bad','x'],
      no_session:['لا توجد محاضرة الآن', `${first}${r.next?`المحاضرة القادمة ${fmtDate(r.next.date)} الساعة ${t12(r.next.time)}.`:'لا توجد محاضرات قادمة في دفعتك.'}`,'warn','timer'],
      error:['تعذّر الاتصال', esc(r.msg||'')+' حاول مرة أخرى بعد قليل.','bad','alert'] }[r.reason] || ['تعذّر التسجيل','','bad','alert'];
}
export const swRow = (name, label, on, hint='') => `<label class="sw"><span><span style="font-weight:500">${label}</span>${hint?`<span class="hint" style="display:block">${hint}</span>`:''}</span><input type="checkbox" name="${name}" ${on?'checked':''}><i></i></label>`;
export function modal(html){ $('#modalRoot').innerHTML=`<div class="modal-bg"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`; $('.modal-bg').onclick=e=>{ if(e.target.classList.contains('modal-bg')) closeModal(); }; }
export function closeModal(){ $('#modalRoot').innerHTML=''; }
export function confirmBox(title, msg, fn, label){ modal(`<div class="alert t-danger"><span class="aic">${ic('alert')}</span><div><b style="font-weight:600;font-size:16px">${esc(title)}</b><div class="hint">${esc(msg)}</div></div></div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px"><button class="btn" id="mc">إلغاء</button><button class="btn danger" id="mo">${ic(label?'x':'trash')} ${label||'حذف'}</button></div>`);
  $('#mc').onclick=closeModal; $('#mo').onclick=async ev=>{ setBusy(ev.currentTarget,true,'جارٍ التنفيذ'); try{ await fn(); }catch(e){ toast(e.message); } closeModal(); }; }
export const secHead = (icon, t) => `<div class="ctitle" style="grid-column:1/-1;font-size:15px;margin-top:6px;padding-top:12px;border-top:1px solid var(--border)">${ic(icon)}${t}</div>`;
