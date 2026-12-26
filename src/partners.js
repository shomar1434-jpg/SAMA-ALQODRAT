import { CENTER } from './catalog.js';


import { LOGOS } from './logos.js';
import { $, $$, esc } from './utils.js';

import { ic, prefersReduced, reduceMotion } from './views2_head.js';

import { modal } from './ui_kit.js';

/* =====================================================================
   النبذة التعريفية + شركاء النجاح (شريط منزلق قابل للسحب، وتكبير الشريك)
   ===================================================================== */
export const PARTNER_TYPES = ['جهة اعتماد','شريك نجاح','جهة حكومية','جهة تعليمية','قطاع خاص','جهة مجتمعية'];
export const DEFAULT_ABOUT = `مركز سما القدرات للتدريب مركز تدريب في منطقة جازان، يقدّم ${'٧٣'} برنامجًا تدريبيًا معتمدًا من المؤسسة العامة للتدريب التقني والمهني في ستة مجالات: الإدارة والأعمال، والتربية والمجتمع، والحاسب والتقنية، والفنون والمهارات، والتهيئة لاختبارات قياس، والشريعة والقانون.\nيعمل المركز على أن يكون بيت الخبرة الأول في المنطقة، بتدريب بنّاء يقدّمه مدربون متخصصون، وبمتابعة منتظمة لحضور كل متدرب من التسجيل في دفعته حتى إتمام برنامجه وحصوله على شهادته.`;
import { SITE_PARTNERS, defaultPartners as basePartners } from './site_partners.js';
export { SITE_PARTNERS };
/* شعارات الشركاء من ملفات المنصة نفسها (src/assets/partners/) حتى لا تعتمد على موقع خارجي */
const PARTNER_FILES = import.meta.glob('./assets/partners/*', { eager:true, query:'?url', import:'default' });
export const defaultPartners = () => basePartners(Object.fromEntries(Object.entries(PARTNER_FILES).map(([k, v]) => [k.split('/').pop(), v])));

/* ---------- أقسام الصفحة الرئيسية ---------- */
export function aboutSectionHtml(about, P){
  const paras = String(about||DEFAULT_ABOUT).split(/\n+/).filter(Boolean);
  const cats = new Set(P.map(p=>p.category)).size;
  return `<section class="intro">
    <div class="intro-grid">
      <div class="intro-text" data-reveal><span class="kicker">نبذة تعريفية</span><h2>${CENTER.name}</h2>${paras.map(p=>`<p>${esc(p)}</p>`).join('')}
        <div class="intro-cta"><a class="btn pri" href="#home" data-go-crs="now">${ic('check')} دورات متاحة حاليا</a><a class="btn" href="#home" data-go-crs="soon">${ic('clock')} دورات متاحة قريبا</a></div></div>
      <ul class="intro-facts">
        <li data-reveal style="--i:1"><span class="kic-lg t-info">${ic('pin')}</span><div><span>الموقع</span><b>جازان · حي الصفا</b></div></li>
        <li data-reveal style="--i:2"><span class="kic-lg t-success">${ic('book')}</span><div><span>برامج معتمدة</span><b data-count="${P.length}">0</b></div></li>
        <li data-reveal style="--i:3"><span class="kic-lg t-gold">${ic('grid')}</span><div><span>مجالات تدريبية</span><b data-count="${cats}">0</b></div></li>
        <li data-reveal style="--i:4"><span class="kic-lg t-early">${ic('award')}</span><div><span>جهة الاعتماد</span><b style="font-size:15px;line-height:1.5">${CENTER.accreditor}</b></div></li>
      </ul>
    </div></section>`;
}
export function partnersSectionHtml(list){
  const ps = (list||[]).filter(p=>p.active!==false).sort((a,b)=>(a.order||0)-(b.order||0));
  if(!ps.length) return '';
  return `<section class="partners" aria-labelledby="ptTitle">
    <div class="sec-head" data-reveal><span class="kicker">شركاء النجاح</span><h2 id="ptTitle">نفخر بثقة <em>شركائنا</em></h2><p class="hint" style="margin:8px 0 0">نفتخر بشراكاتنا مع العديد من الجهات والمؤسسات التي تشاركنا رؤية التطوير والتميز، ونسعى دائمًا لبناء علاقات استراتيجية تحقق النجاح المستدام للجميع.</p></div>
    <div class="pt-wrap" data-reveal>
      <button class="pt-nav prev" aria-label="الشريك السابق">${ic('prev')}</button>
      <div class="pt-viewport" id="ptView" role="region" aria-roledescription="شريط منزلق" aria-label="شركاء النجاح" tabindex="0"><div class="pt-track" id="ptTrack"></div></div>
      <button class="pt-nav next" aria-label="الشريك التالي">${ic('next')}</button>
    </div></section>`;
}
export const partnerCard = (p, clone) => `<button class="pt-card" data-pid="${p.id}" ${clone?'aria-hidden="true" tabindex="-1"':''} aria-label="${esc(p.name)}${p.type?'، '+esc(p.type):''}"><span class="pt-logo"><img src="${p.logo||LOGOS.sama}" alt="" draggable="false" loading="eager" referrerpolicy="no-referrer"></span>${p.name==='شريك نجاح'?'':`<b>${esc(p.name)}</b>`}${p.type?`<span class="pill dot ${p.type==='جهة اعتماد'?'':'o'}">${esc(p.type)}</span>`:''}</button>`;

/* ---------- محرّك الشريط: انزلاق تلقائي + سحب باللمس + قصور ذاتي ---------- */
export function initPartnerMarquee(list){
  const view=$('#ptView'), track=$('#ptTrack'); if(!view||!track) return;
  const ps=list.filter(p=>p.active!==false).sort((a,b)=>(a.order||0)-(b.order||0));
  // كرّر المجموعة حتى تملأ عرض الشاشة، ثم ضاعفها للحلقة اللانهائية
  track.innerHTML = ps.map(p=>partnerCard(p,false)).join('');
  const fix = img => { if(img.dataset.fb) return; img.dataset.fb='1'; img.src=LOGOS.sama; img.closest('.pt-card')?.classList.add('no-logo'); };
  const setW = () => track.scrollWidth;
  let reps=1; while(setW() < view.clientWidth*1.2 && reps<12){ track.insertAdjacentHTML('beforeend', ps.map(p=>partnerCard(p,true)).join('')); reps++; }
  const unit = setW()+16;                                   // عرض مجموعة واحدة كاملة (مع التكرار)
  track.insertAdjacentHTML('beforeend', track.innerHTML.replace(/<button class="pt-card" data-pid="([^"]+)" (?!aria-hidden)/g,'<button class="pt-card" data-pid="$1" aria-hidden="true" tabindex="-1" '));
  $$('img',track).forEach(img=>{ img.addEventListener('error',()=>fix(img)); if(img.complete && !img.naturalWidth && img.src) fix(img); });
  const still = prefersReduced();   // لا quiet(): التحديث الحي الهادئ لا يوقف الشريط
  let x=-1, v=0, last=performance.now(), drag=null, hover=false, raf=0, idleUntil=0;
  const speed = still ? 0 : 0.035;                       // بكسل لكل ملّي ثانية
  const wrap = () => { while(x > 0) x -= unit; while(x <= -unit) x += unit; };
  const paint = () => { track.style.transform = `translate3d(${x}px,0,0)`; };  // الانسياب نحو اليمين: يدخل الشريك من اليسار كما في القراءة العربية
  const tick = t => { if(!view.isConnected) return; const dt=Math.min(50,t-last); last=t;
    if(!drag){ if(Math.abs(v)>0.01){ x+=v*dt; v*=Math.pow(0.94,dt/16); } else if(!hover && t>idleUntil) x+=speed*dt; wrap(); paint(); }
    raf=requestAnimationFrame(tick); };
  raf=requestAnimationFrame(tick);
  // السحب
  view.addEventListener('pointerdown', e=>{ if(e.button!==0) return; drag={x0:e.clientX, xs:x, t:performance.now(), moved:0, hist:[[e.clientX,performance.now()]]}; v=0; view.setPointerCapture(e.pointerId); view.classList.add('dragging'); });
  view.addEventListener('pointermove', e=>{ if(!drag) return; const dx=e.clientX-drag.x0; drag.moved=Math.max(drag.moved,Math.abs(dx)); x=drag.xs + dx; wrap(); paint(); drag.hist.push([e.clientX,performance.now()]); if(drag.hist.length>6) drag.hist.shift(); });
  const end = e=>{ if(!drag) return; const h=drag.hist, a=h[0], b=h[h.length-1], dt=Math.max(1,b[1]-a[1]);
    v = (b[0]-a[0])/dt * (still?0:1); idleUntil=performance.now()+1800; view.classList.remove('dragging');
    const click = drag.moved<6; drag=null;
    if(click){ const card=document.elementsFromPoint(e.clientX,e.clientY).find(el=>el.classList?.contains('pt-card')); if(card) openPartner(list.find(p=>p.id===card.dataset.pid), card); } };
  view.addEventListener('pointerup', end); view.addEventListener('pointercancel', ()=>{ drag=null; view.classList.remove('dragging'); });
  view.addEventListener('mouseenter', ()=>hover=true); view.addEventListener('mouseleave', ()=>hover=false);
  view.addEventListener('focusin', ()=>hover=true); view.addEventListener('focusout', ()=>hover=false);
  // لوحة المفاتيح وأزرار التنقل
  const cardW = () => (track.querySelector('.pt-card')?.offsetWidth||220)+16;
  const nudge = dir => { v = 0; const target=x+dir*cardW(); const s=x, t0=performance.now(); idleUntil=t0+2500;
    const step=t=>{ const k=Math.min(1,(t-t0)/450), e=1-Math.pow(1-k,3); x=s+(target-s)*e; wrap(); paint(); if(k<1) requestAnimationFrame(step); }; requestAnimationFrame(step); };
  $('.pt-nav.prev').onclick=()=>nudge(-1); $('.pt-nav.next').onclick=()=>nudge(1);
  view.addEventListener('keydown', e=>{ if(e.key==='ArrowLeft'){ e.preventDefault(); nudge(1); } if(e.key==='ArrowRight'){ e.preventDefault(); nudge(-1); } });
  $$('.pt-card:not([aria-hidden])',track).forEach(c=>c.addEventListener('keydown',e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); openPartner(list.find(p=>p.id===c.dataset.pid), c); } }));
  $$('.pt-card',track).forEach(c=>c.addEventListener('click',e=>{ if(e.detail===0) return; e.preventDefault(); }));  // النقر يُعالج في pointerup
}

/* ---------- تكبير الشريك من مكانه (FLIP) وعرض بياناته ---------- */
export function openPartner(p, card){
  if(!p) return;
  const root=$('#modalRoot');
  root.innerHTML = `<div class="modal-bg pt-bg" id="ptBg"><div class="modal pt-modal" role="dialog" aria-modal="true" aria-labelledby="ptName">
    <button class="pt-close" id="ptX" aria-label="إغلاق">${ic('x')}</button>
    <div class="pt-hero"><span class="pt-big" id="ptBig"><img src="${p.logo||LOGOS.sama}" alt="شعار ${esc(p.name)}"></span></div>
    <div class="pt-info">
      ${p.type?`<span class="pill dot ${p.type==='جهة اعتماد'?'':'o'}">${esc(p.type)}</span>`:''}
      <h3 id="ptName">${esc(p.name)}</h3>${p.name_en?`<div class="hint" dir="ltr" style="text-align:right">${esc(p.name_en)}</div>`:''}
      ${p.description?`<p>${esc(p.description)}</p>`:''}
      <div class="pt-meta">${p.since?`<span>${ic('calendar')}شريك منذ ${esc(p.since)}</span>`:''}${p.website?`<a href="${esc(p.website)}" target="_blank" rel="noopener" dir="ltr">${ic('next')}${esc(p.website.replace(/^https?:\/\//,'').replace(/\/$/,''))}</a>`:''}</div>
    </div></div></div>`;
  const big=$('#ptBig'), bg=$('#ptBg'), modal=$('.pt-modal');
  if(card && !reduceMotion() && big.animate){
    const a=card.querySelector('.pt-logo').getBoundingClientRect(), b=big.getBoundingClientRect();
    const dx=(a.left+a.width/2)-(b.left+b.width/2), dy=(a.top+a.height/2)-(b.top+b.height/2), s=a.width/b.width;
    big.animate([{transform:`translate(${dx}px,${dy}px) scale(${s})`},{transform:'none'}],{duration:520,easing:'cubic-bezier(0.2,0.8,0.2,1)'});
    modal.animate([{opacity:0,transform:'scale(.96)'},{opacity:1,transform:'none'}],{duration:380,easing:'cubic-bezier(0.2,0.8,0.2,1)'});
    $$('.pt-info>*',modal).forEach((el,i)=>el.animate([{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'none'}],{duration:450,delay:180+i*60,easing:'cubic-bezier(0.2,0.8,0.2,1)',fill:'backwards'}));
  }
  const close=()=>{ const done=()=>{ root.innerHTML=''; card?.focus?.(); };
    if(card && !reduceMotion() && big.animate){ const a=card.querySelector('.pt-logo').getBoundingClientRect(), b=big.getBoundingClientRect();
      const dx=(a.left+a.width/2)-(b.left+b.width/2), dy=(a.top+a.height/2)-(b.top+b.height/2), s=a.width/b.width;
      big.animate([{transform:'none'},{transform:`translate(${dx}px,${dy}px) scale(${s})`}],{duration:320,easing:'cubic-bezier(0.4,0,1,1)',fill:'forwards'});
      bg.animate([{opacity:1},{opacity:0}],{duration:320,fill:'forwards'}).onfinish=done; } else done(); };
  $('#ptX').onclick=close; bg.onclick=e=>{ if(e.target===bg) close(); };
  const esc_=e=>{ if(e.key==='Escape'){ close(); document.removeEventListener('keydown',esc_); } }; document.addEventListener('keydown',esc_);
  $('#ptX').focus();
}

