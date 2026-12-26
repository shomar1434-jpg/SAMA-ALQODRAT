/* النبذة والشركاء في لوحة الإدارة (الخطوة DL). العرض العام في partners.js. */
import { $, esc, fmtNum, $$ } from './utils.js';
import { AD, reloadAD } from './admin_state.js';
import { titleBar, setBusy, confirmBox, modal, swRow, wireFormA11y, closeModal, shrinkImage, showErrorSummary } from './ui_kit.js';
import { ic, emptyBox, toast } from './views2_head.js';
import { DEFAULT_ABOUT, PARTNER_TYPES } from './partners.js';
import { LOGOS } from './logos.js';
import { Store } from './data2.js';

export function pagePartners(){
  const m=$('#main'), list=(AD.partners||[]).slice().sort((a,b)=>(a.order||0)-(b.order||0));
  m.innerHTML = titleBar(`${ic('award')}المحتوى التعريفي`, 'النبذة التعريفية <em>وشركاء النجاح</em>', 'ما يظهر للزوار في الصفحة الرئيسية: نص التعريف بالمركز، وشريط شركاء النجاح المنزلق.', `<a class="btn sm" href="#home">${ic('expand')} معاينة الرئيسية</a>`)+
    `<div class="grid g2" style="align-items:start">
      <form class="card pad grid rv" id="abF" style="--i:1"><h3 class="ctitle">${ic('form')}النبذة التعريفية</h3>
        <div class="field"><label for="abT">نص النبذة</label><textarea class="inp" id="abT" rows="9" style="padding:12px 14px;line-height:1.9;resize:vertical">${esc(AD.settings.about||DEFAULT_ABOUT)}</textarea><span class="hint">كل سطر فارغ يبدأ فقرة جديدة. يُفضَّل فقرتان أو ثلاث.</span></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn pri" id="abS">${ic('check')} حفظ النبذة</button><button type="button" class="btn" id="abR">${ic('refresh')} النص المقترح</button></div></form>
      <div class="card pad rv" style="--i:2"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px"><h3 class="ctitle">${ic('users')}شركاء النجاح <span class="pill g">${fmtNum(list.length)}</span></h3><button class="btn pri sm" id="ptAdd">${ic('plus')} شريك</button></div>
        ${list.length?`<div class="grid" style="gap:8px">${list.map((p,i)=>`<div class="pt-row ${p.active===false?'off':''}"><span class="pt-logo sm"><img src="${p.logo||LOGOS.sama}" alt=""></span>
          <div style="flex:1;min-width:0"><b style="font-weight:500">${esc(p.name)}</b><div class="hint">${esc(p.type||'')}${p.active===false?' · مخفي':''}</div></div>
          <button class="btn sm" data-up="${p.id}" ${i===0?'disabled':''} aria-label="رفع ${esc(p.name)}">${ic('prev')}</button><button class="btn sm" data-dn="${p.id}" ${i===list.length-1?'disabled':''} aria-label="خفض ${esc(p.name)}">${ic('next')}</button>
          <button class="btn sm" data-ep="${p.id}" aria-label="تعديل ${esc(p.name)}">${ic('edit')}</button><button class="btn sm danger soft" data-dp="${p.id}" aria-label="حذف ${esc(p.name)}">${ic('trash')}</button></div>`).join('')}</div>`
          : emptyBox('لا يوجد شركاء بعد','أضف أول شريك بشعاره ووصفه.')}
        <p class="hint" style="margin:10px 0 0">الترتيب هنا هو ترتيب الظهور في الشريط. الشعار يُصغَّر تلقائيًا عند الرفع.</p></div></div>`;
  $('#abR').onclick=()=>{ $('#abT').value=DEFAULT_ABOUT; };
  $('#abF').onsubmit=async e=>{ e.preventDefault(); const b=$('#abS'); setBusy(b,true,'جارٍ الحفظ'); try{ await Store.saveSettings({about:$('#abT').value.trim()}); await reloadAD(); toast('حُفظت النبذة'); }catch(x){ toast(x.message); } setBusy(b,false); };
  $('#ptAdd').onclick=()=>partnerModal();
  $$('[data-ep]').forEach(b=>b.onclick=()=>partnerModal(list.find(p=>p.id===b.dataset.ep)));
  $$('[data-dp]').forEach(b=>b.onclick=()=>confirmBox('حذف الشريك','يُحذف الشريك من شريط شركاء النجاح.', async()=>{ await Store.deletePartner(b.dataset.dp); await reloadAD(); toast('حُذف الشريك'); pagePartners(); }));
  const move=async(id,dir)=>{ const i=list.findIndex(p=>p.id===id), j=i+dir; if(j<0||j>=list.length) return; const a=list[i], c=list[j]; [a.order,c.order]=[j+1,i+1]; list.forEach((p,k)=>{ if(p!==a&&p!==c) p.order=k+1; });
    for(const p of list) await Store.savePartner(p); await reloadAD(); pagePartners(); };
  $$('[data-up]').forEach(b=>b.onclick=()=>move(b.dataset.up,-1)); $$('[data-dn]').forEach(b=>b.onclick=()=>move(b.dataset.dn,1));
}
export function partnerModal(p){
  const isNew=!p; p = p || {name:'',name_en:'',type:'شريك نجاح',logo:'',description:'',website:'',since:'',order:(AD.partners||[]).length+1,active:true};
  let logo=p.logo;
  modal(`<h3>${isNew?'شريك جديد':'تعديل الشريك'}</h3><form id="ptF" class="grid g2" novalidate>
    <div class="errsum" id="ptSum" tabindex="-1" role="alert" hidden style="grid-column:1/-1"></div>
    <div class="field" style="grid-column:1/-1"><label>الشعار <i>*</i></label><div class="pt-up"><span class="pt-logo"><img id="ptPrev" src="${logo||LOGOS.sama}" alt="" style="${logo?'':'opacity:.25'}"></span>
      <label class="btn sm" style="cursor:pointer">${ic('plus')} رفع صورة<input type="file" id="ptFile" accept="image/*" class="sr-only"></label><span class="hint">PNG أو JPG أو WebP، ويفضَّل بخلفية شفافة.</span></div><div class="errtxt"></div></div>
    <div class="field" style="grid-column:1/-1"><label>اسم الجهة <i>*</i></label><input class="inp" name="name" value="${esc(p.name)}"><div class="errtxt"></div></div>
    <div class="field"><label>الاسم بالإنجليزية</label><input class="inp" name="name_en" dir="ltr" value="${esc(p.name_en||'')}"><div class="errtxt"></div></div>
    <div class="field"><label>نوع الشراكة</label><select class="inp" name="type">${PARTNER_TYPES.map(t=>`<option ${p.type===t?'selected':''}>${t}</option>`).join('')}</select><div class="errtxt"></div></div>
    <div class="field" style="grid-column:1/-1"><label>نبذة عن الشريك</label><textarea class="inp" name="description" rows="3" style="padding:10px 14px;line-height:1.8">${esc(p.description||'')}</textarea><div class="errtxt"></div></div>
    <div class="field"><label>الموقع الإلكتروني</label><input class="inp" name="website" dir="ltr" placeholder="https://" value="${esc(p.website||'')}"><div class="errtxt"></div></div>
    <div class="field"><label>شريك منذ (سنة)</label><input class="inp" name="since" inputmode="numeric" value="${esc(p.since||'')}" placeholder="مثل ١٤٤٥هـ أو 2024"><div class="errtxt"></div></div>
    <div style="grid-column:1/-1">${swRow('active','يظهر في الشريط',p.active!==false)}</div>
    <div style="grid-column:1/-1;display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="ptC">إلغاء</button><button class="btn pri">${ic('check')} حفظ</button></div></form>`);
  const f=$('#ptF'); wireFormA11y(f,'pt');
  $('#ptC').onclick=closeModal;
  $('#ptFile').onchange=async e=>{ const file=e.target.files[0]; if(!file) return; if(!file.type.startsWith('image/')){ $('#ptFile-err').textContent='اختر ملف صورة.'; return; }
    try{ logo=await shrinkImage(file); $('#ptPrev').src=logo; $('#ptPrev').style.opacity=1; $('#ptFile-err').textContent=''; }catch(x){ $('#ptFile-err').textContent='تعذّرت قراءة الصورة. جرّب ملفًا آخر.'; } };
  f.onsubmit=async e=>{ e.preventDefault(); const fd=new FormData(f), errs=[];
    const o={...p, name:fd.get('name').trim(), name_en:fd.get('name_en').trim(), type:fd.get('type'), description:fd.get('description').trim(), website:fd.get('website').trim(), since:fd.get('since').trim(), active:!!fd.get('active'), logo};
    $$('.errtxt',f).forEach(x=>x.textContent=''); $$('[aria-invalid]',f).forEach(x=>x.removeAttribute('aria-invalid'));
    if(!o.name){ f.elements.name.setAttribute('aria-invalid','true'); $('#'+f.elements.name.id+'-err').textContent='اكتب اسم الجهة.'; errs.push({id:f.elements.name.id,label:'اسم الجهة',msg:'اكتب اسم الجهة.'}); }
    if(o.website && !/^https?:\/\/[^\s.]+\.[^\s]+$/.test(o.website)){ f.elements.website.setAttribute('aria-invalid','true'); $('#'+f.elements.website.id+'-err').textContent='اكتب رابطًا كاملًا يبدأ بـ https://'; errs.push({id:f.elements.website.id,label:'الموقع الإلكتروني',msg:'اكتب رابطًا كاملًا يبدأ بـ https://'}); }
    if(!o.logo){ $('#ptFile-err').textContent='ارفع شعار الجهة.'; errs.push({id:'ptFile',label:'الشعار',msg:'ارفع شعار الجهة.'}); }
    showErrorSummary($('#ptSum'), errs); if(errs.length) return;
    const sb=$('#ptF button.pri'); setBusy(sb,true,'جارٍ الحفظ');
    try{ await Store.savePartner(o); await reloadAD(); closeModal(); toast(isNew?'أُضيف الشريك':'حُفظ الشريك'); pagePartners(); }catch(x){ setBusy(sb,false); toast(x.message); } };
}
