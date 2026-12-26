/* واجهات الباقات العامة: الشريط، التصاميم، المقارنة، الطلب المخصص، وصفحة الباقة (الخطوة DL). صفحة الإدارة في qudurat_views.js. */
import { fmtNum, esc, $, $$ } from './utils.js';
import { ic, toast, emptyBox } from './views2_head.js';
import { planOpen, planName, TIERS, MODES, DURATION_TXT, planTotal, SECTIONS } from './qudurat.js';
import { initMarquee } from './marquee.js';
import { modal, closeModal, toLatin, setBusy } from './ui_kit.js';
import { COMPARE_ART, planPoster } from './plan_art.js';
import { Store, sectionDaysTxt } from './data2.js';
import { siteFooter } from './landing.js';
import { regFormHtml, bindRegForm } from './views2_main.js';

export const TIER_TONE = { basic:'basic', silver:'silver', gold:'gold', diamond:'diamond', custom:'custom' };
export const priceLine = p => p.tier === 'custom' && p.installments === 1 ? `على دفعتين: ${fmtNum(p.reg_fee)} ريال كل شهر` : p.installments ? `${fmtNum(p.reg_fee)} تسجيل + ${fmtNum(p.installments)} ${p.installments === 2 ? 'قسطان' : 'أقساط'} × ${fmtNum(p.installment_amount)}` : `${fmtNum(p.reg_fee)} ريال`;
const planHref = p => `#plan-${p.id}`;
export function plansSectionHtml(plans){
  if(!plans?.length) return '';
  return `<section class="plans" aria-labelledby="plTitle" id="plans">
    <div class="sec-head" data-reveal><span class="kicker">القدرات والتحصيلي</span><h2 id="plTitle">باقات <em>القدرات والتحصيلي</em></h2>
      <p class="hint" style="margin:8px 0 0">اسحب الشريط أو استخدم الأزرار. الاشتراك يبدأ من أول يوم تحضر فيه.</p>
      <p style="margin:12px 0 0;display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" id="plCompare">${ic('grid')} قارن بين الباقات</button><a class="btn sm pri" href="#placement" data-pl-link>${ic('target')} اختبر مستواك مجانًا</a></p></div>
    <div class="pl-filter" role="group" aria-label="نوع الحضور" data-reveal>
      <button class="chip on" data-mode="in_person" aria-pressed="true">${ic('users')} حضوري</button>
      <button class="chip" data-mode="remote" aria-pressed="false">${ic('tv')} عن بُعد <span class="soon-tag">قريبًا</span></button></div>
    <div data-reveal><div class="mq" id="plMq">
      <button class="pt-nav" data-mq="prev" aria-label="الباقة السابقة">${ic('prev')}</button>
      <div class="mq-view" role="region" aria-roledescription="شريط منزلق" aria-label="باقات القدرات والتحصيلي" tabindex="0"><div class="mq-track"></div></div>
      <button class="pt-nav" data-mq="next" aria-label="الباقة التالية">${ic('next')}</button>
      <button class="mq-toggle" data-mq="toggle" aria-pressed="false" aria-label="إيقاف الحركة"><span class="i-pause">${PAUSE}</span><span class="i-play">${PLAY}</span></button>
    </div></div></section>`;
}
const PAUSE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
const PLAY = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
export function planCard(p, clone){
  const soon = p.mode === 'remote' || p.status === 'coming_soon', closed = !soon && !planOpen(p) && p.id !== 'custom';
  const hide = clone ? 'aria-hidden="true" tabindex="-1"' : '';
  if(p.id === 'custom') return `<button class="pl-card t-custom" data-mq-id="${p.id}" ${hide} aria-label="الباقة المخصصة: اطلب عرضًا">
    <span class="pl-tier">${ic('spark')} المخصصة</span><b class="pl-name">باقة مخصصة</b><p class="pl-sum">حدد احتياجك: البرنامج والمستوى والمقررات والأوقات، ونرسل لك عرضًا من إدارة المعهد.</p>
    <span class="pl-cta">اطلب عرضًا ${ic('next')}</span></button>`;
  return `<button class="pl-card t-${TIER_TONE[p.tier]}${soon ? ' soon' : ''}" data-mq-id="${p.id}" ${hide} ${soon ? 'aria-disabled="true"' : ''} aria-label="${esc(planName(p))}${soon ? '، قريبًا' : ''}">
    ${soon ? '<span class="soon-ribbon">قريبًا</span>' : ''}
    ${p.image ? `<span class="pl-img"><img src="${p.image}" alt="" draggable="false"></span>` : ''}
    <span class="pl-tier">${ic('award')} ${esc(TIERS[p.tier])} · ${esc(MODES[p.mode])}</span>
    <b class="pl-name">${esc(p.name)}</b>
    <span class="pl-meta"><span>${ic('calendar')}${DURATION_TXT(p)}</span><span>${ic('hourglass')}${fmtNum(p.hours)} ساعة</span></span>
    <p class="pl-sum">${esc(p.summary || '')}</p>
    <span class="pl-price"><b>${fmtNum(planTotal(p))}</b> ريال <small>${priceLine(p)}</small></span>
    <span class="pl-cta">${soon ? 'تُتاح قريبًا' : closed ? 'التسجيل مغلق' : 'التفاصيل والتسجيل'} ${soon ? '' : ic('next')}</span></button>`;
}
export function initPlansMarquee(plans){
  if(!$('#plMq')) return;
  const custom = { id:'custom', tier:'custom', name:'المخصصة' };
  if($('#plCompare')) $('#plCompare').onclick = () => compareModal($('.pl-filter .chip.on')?.dataset.mode || 'in_person');
  const render = mode => {
    const list = plans.filter(p => p.mode === mode && p.active !== false).sort((a, b) => a.sort - b.sort).concat(mode === 'in_person' && !plans.some(p => p.tier === 'custom' && p.mode === mode && p.active !== false) ? [custom] : []);
    const old = $('#plMq'), fresh = old.cloneNode(true); old.replaceWith(fresh);      // تصفير مستمعي الشريط السابق
    initMarquee(fresh, list, planCard, (p, el) => {
      if(!p) return;
      if(p.id === 'custom') return customRequestModal();
      if(p.mode === 'remote' || p.status === 'coming_soon'){ toast('هذه الباقة تُتاح قريبًا'); el?.animate?.([{ transform:'translateX(0)' }, { transform:'translateX(-6px)' }, { transform:'translateX(6px)' }, { transform:'translateX(0)' }], { duration:300 }); return; }
      location.hash = planHref(p);
    });
  };
  render('in_person');
  $$('.pl-filter .chip').forEach(b => b.onclick = () => { $$('.pl-filter .chip').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); render(b.dataset.mode); });
}
/* طلب باقة مخصصة: يُرسل للمراجعة ولا يُعتمد سعر أو موعد قبل موافقة الإدارة */
/* التصاميم التعريفية للباقات ونموذجا المقارنة (من مطويات المركز): تكبير في نافذة */
export function posterModal(src, title){
  modal(`<h3>${esc(title)}</h3><div class="pl-zoom"><img src="${src}" alt="${esc(title)}"></div><div style="text-align:end;margin-top:12px"><a class="btn sm" href="${src}" target="_blank" rel="noopener">${ic('search')} فتح بالحجم الكامل</a> <button class="btn" id="pzX">إغلاق</button></div>`);
  $('#pzX').onclick = closeModal;
}
export function compareModal(mode = 'in_person'){
  const tab = m => `<button class="tab" role="tab" data-cm="${m}" aria-selected="${m === mode}">${ic(m === 'remote' ? 'tv' : 'users')}${m === 'remote' ? 'عن بُعد' : 'حضوري'}</button>`;
  modal(`<h3>مقارنة بين الباقات</h3><p class="hint" style="margin:-4px 0 10px">نموذج توضيحي من مركز سما القدرات لما تشمله كل باقة ورسومها. باقة «خصصناها لك» لها تصميمها المستقل.</p>
    <div class="tabs" role="tablist" style="margin-bottom:10px">${tab('in_person')}${tab('remote')}</div>
    <div class="pl-zoom"><img id="cmImg" src="${COMPARE_ART[mode]}" alt="جدول مقارنة الباقات الأساسية والفضية والذهبية والماسية (${mode === 'remote' ? 'عن بُعد' : 'حضوري'})"></div>
    <div style="text-align:end;margin-top:12px"><button class="btn" id="pzX">إغلاق</button></div>`);
  $('#pzX').onclick = closeModal;
  $$('[data-cm]').forEach(b => b.onclick = () => { $$('[data-cm]').forEach(x => x.setAttribute('aria-selected', x === b)); $('#cmImg').src = COMPARE_ART[b.dataset.cm]; });
}
export function customRequestModal(){
  modal(`<h3>طلب باقة مخصصة</h3><p class="hint" style="margin:-4px 0 14px">نراجع طلبك ونتواصل معك بعرض مناسب. لا يُعتمد السعر أو الموعد قبل موافقة إدارة المعهد.</p>
    <form id="crF" class="grid g2" novalidate>
      <div class="field" style="grid-column:1/-1"><label for="cr-name">الاسم <i>*</i></label><input class="inp" id="cr-name" name="name" maxlength="80"></div>
      <div class="field"><label for="cr-phone">الجوال <i>*</i></label><input class="inp num" id="cr-phone" name="phone" inputmode="numeric" maxlength="10" dir="ltr" placeholder="05XXXXXXXX"></div>
      <div class="field"><label for="cr-program">البرنامج</label><select class="inp" id="cr-program" name="program"><option>القدرات</option><option>التحصيلي</option><option>القدرات والتحصيلي</option></select></div>
      <div class="field"><label for="cr-section">القسم</label><select class="inp" id="cr-section" name="section"><option value="boys">البنون</option><option value="girls">البنات</option></select></div>
      <div class="field"><label for="cr-mode">نوع الحضور</label><select class="inp" id="cr-mode" name="mode"><option value="in_person">حضوري</option><option value="remote">عن بُعد</option></select></div>
      <div class="field" style="grid-column:1/-1"><label for="cr-notes">الاحتياج: المقررات، والمستوى، والأوقات المفضلة، والمدة</label><textarea class="inp" id="cr-notes" name="notes" rows="3" maxlength="600" style="padding:10px 14px;line-height:1.8"></textarea></div>
      <div class="errtxt" id="crE" style="grid-column:1/-1"></div>
      <div style="grid-column:1/-1;display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="crC">إلغاء</button><button class="btn pri" id="crS">${ic('check')} إرسال الطلب</button></div></form>`);
  $('#crC').onclick = closeModal;
  $('#cr-phone').addEventListener('input', e => e.target.value = toLatin(e.target.value).replace(/\D/g, ''));
  $('#crF').onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    if(f.name.trim().split(/\s+/).length < 2) return $('#crE').textContent = 'اكتب الاسم الثنائي على الأقل.';
    if(!/^05\d{8}$/.test(f.phone)) return $('#crE').textContent = 'رقم الجوال 10 أرقام يبدأ بـ 05.';
    const b = $('#crS'); setBusy(b, true, 'جارٍ الإرسال');
    try { await Store.requestCustomPlan(f); closeModal(); toast('وصل طلبك، وسنتواصل معك قريبًا'); } catch(x){ setBusy(b, false); $('#crE').textContent = x.message; } };
}
export async function viewPlanPage(id){
  const app = $('#app'); let data;
  try { data = await Store.publicPlans(); } catch(e){ app.innerHTML = `<div class="wrap">${emptyBox('تعذّر تحميل الباقة', esc(e.message))}</div>`; return; }
  const p = data.plans.find(x => x.id === id);
  if(!p){ app.innerHTML = `<div class="wrap">${emptyBox('الباقة غير موجودة', 'تحقق من الرابط.')}<div style="text-align:center;margin-top:14px"><a class="btn pri" href="#home">${ic('book')} الباقات</a></div></div>${siteFooter()}`; return; }
  const soon = p.mode === 'remote' || p.status === 'coming_soon', D = { schedule_templates:data.schedule };
  const sched = s => `<div class="pl-sched"><b>${SECTIONS[s]}</b><span>${esc(sectionDaysTxt(D, s))}</span></div>`;
  app.innerHTML = `<div class="wrap">
    <section class="hero pl-hero t-${TIER_TONE[p.tier]} rv"><div style="flex:1;min-width:0">
      <span class="hero-pill">${ic('award')}${esc(TIERS[p.tier])} · ${esc(MODES[p.mode])}${soon ? ' · قريبًا' : ''}</span>
      <h1>${esc(p.name)}</h1><p>${esc(p.summary || '')}${p.audience ? ` ${esc(p.audience)}.` : ''}</p>
      <ul class="stats" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">
        <li>${ic('calendar')}<b style="font-size:20px">${DURATION_TXT(p)}</b><span>من أول يوم حضور</span></li>
        <li>${ic('hourglass')}<b>${fmtNum(p.hours)}</b><span>ساعة تدريبية</span></li>
        <li>${ic('wallet')}<b>${fmtNum(planTotal(p))}</b><span>${priceLine(p)}</span></li>
        <li>${ic('grid')}<b style="font-size:20px">${fmtNum(3)} أيام</b><span>أسبوعيًا · ساعتان للجلسة</span></li></ul></div>
      ${p.image ? `<div class="pl-hero-img"><img src="${p.image}" alt="${esc(p.name)}"></div>` : ''}</section>
    ${planPoster(p.tier) ? `<div class="card pad rv pl-art" style="margin-top:18px"><div><h3 class="ctitle">${ic('award')}تعريف الباقة</h3>
        <p class="hint" style="margin:0 0 12px">التصميم التعريفي للباقة من مركز سما القدرات: المدة والرسوم والأقساط وما تشمله. اضغط الصورة لتكبيرها.</p>
        <p style="margin:0;display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" id="plZoom">${ic('search')} تكبير التصميم</button><button class="btn sm" id="plCompare">${ic('grid')} قارن بين الباقات</button><a class="btn sm pri" href="#placement" data-pl-link>${ic('target')} اختبر مستواك مجانًا</a></p></div>
      <button class="pl-poster" id="plPoster" aria-label="تكبير التصميم التعريفي لباقة ${esc(p.name)}"><img src="${planPoster(p.tier)}" alt="التصميم التعريفي لباقة ${esc(p.name)}: ${esc(DURATION_TXT(p))}، ${fmtNum(planTotal(p))} ريال ${esc(priceLine(p))}" loading="lazy" width="1024" height="1536"></button></div>` : ''}
    <div class="grid g2" style="margin-top:18px;align-items:start">
      <div class="card pad rv" style="--i:1"><h3 class="ctitle">${ic('check')}مزايا الباقة</h3><ul class="pl-feats">${(p.features || []).map(f => `<li>${ic('check')}${esc(f)}</li>`).join('')}</ul></div>
      <div class="card pad rv" style="--i:2"><h3 class="ctitle">${ic('clock')}المواعيد</h3>${sched('girls')}${sched('boys')}
        <p class="hint" style="margin:10px 0 0">تُحدَّد مواعيدك حسب القسم (بنين أو بنات) من بيانات تسجيلك. يبدأ اشتراكك من أول يوم تحضر فيه بالباركود، وأيام الغياب تُحتسب من مدة الباقة.</p></div></div>
    <div id="plReg" style="margin-top:18px"></div></div>${siteFooter()}`;
  if($('#plPoster')){ const z = () => posterModal(planPoster(p.tier), 'باقة ' + p.name); $('#plPoster').onclick = z; $('#plZoom').onclick = z; $('#plCompare').onclick = () => compareModal(p.mode); }
  const box = $('#plReg');
  if(soon){ box.innerHTML = `<div class="card pad rv" style="text-align:center">${emptyBox('تُتاح قريبًا', 'التسجيل في باقات الحضور عن بُعد سيُفتح قريبًا. يمكنك التسجيل الآن في الباقة الحضورية المماثلة.')}</div>`; return; }
  if(!planOpen(p)){ box.innerHTML = emptyBox('التسجيل مغلق حاليًا', 'تواصل مع المركز لمعرفة موعد فتح التسجيل.'); return; }
  box.innerHTML = regFormHtml(`الاشتراك في ${p.name}`, 'يبدأ اشتراكك من أول يوم تحضر فيه');
  bindRegForm({ plan_id:p.id }, () => []);
}
