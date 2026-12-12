/* زر «دليل الاستخدام» العائم أسفل يسار الشاشة.
   المدرب والمتدرب: دليل عام (public/guide/*.html) في نافذة جديدة.
   لوحة الإدارة (الخطوة CU): «دليل المالك ومدير النظام» ليس عامًّا؛ الزر يظهر للمالك ومدير النظام الكامل فقط،
   ويُجلب الدليل من الحاوية الخاصة guides (السياسة على الخادم) ويُفتح من رابط مؤقت في المتصفح. المسؤول العادي لا يراه. */
import { ic, toast } from './views2_head.js';
import { Store } from './data2.js';
import { isFull, isOwner } from './admin_logic.js';
import { $ } from './utils.js';

export const GUIDES = { teacher:'trainer', student:'trainee' };

function fabEl(tag){
  const a = document.createElement(tag);
  a.id = 'guideFab'; a.className = 'guide-fab';
  a.innerHTML = `${ic('book')}<span>دليل الاستخدام</span>`;
  document.body.appendChild(a); document.body.classList.add('has-guide');
  /* شاشة القاعة والباركود تُعرض للعامة: لا زر فيها */
  const sync = () => { a.hidden = a.dataset.off === '1' || /^#(display|qr-)/.test(location.hash); }; sync(); window.addEventListener('hashchange', sync);
  a._sync = sync; return a;
}

export function mountGuide(kind){
  if(document.getElementById('guideFab')) return;
  if(kind === 'admin') return mountAdminGuide();
  const g = GUIDES[kind]; if(!g) return;
  const a = fabEl('a'); a.href = `../guide/${g}.html`; a.target = '_blank'; a.rel = 'noopener';
  a.setAttribute('aria-label', 'دليل الاستخدام (يفتح في نافذة جديدة)');
}

/* يفتح الدليل الخاص: النافذة تُفتح فورًا (قبل الانتظار) حتى لا يحجبها المتصفح، ثم تُوجَّه إلى رابط مؤقت للملف */
export async function openAdminGuide(){
  const w = window.open('', '_blank');
  try{
    const blob = await Store.adminGuide();
    if(!blob){ w && w.close(); toast('لم يُرفع ملف الدليل بعد'); return false; }
    const url = URL.createObjectURL(blob);
    if(w){ w.location.href = url; } else { location.assign(url); }
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    return true;
  }catch(e){ w && w.close(); toast(e.message || 'تعذّر فتح الدليل'); return false; }
}

function uploadModal(){
  const root = $('#modalRoot'); if(!root) return;
  root.innerHTML = `<div class="modal-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="gdT">
    <h3 id="gdT">دليل المالك ومدير النظام</h3>
    <p class="muted">الدليل محفوظ في مساحة خاصة لا يفتحها إلا المالك ومدير النظام الكامل. لتحديثه اختر ملف <b>admin.html</b> المبني من أداة الدليل.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px">
      <button class="btn" id="gdOpen">${ic('book')} فتح الدليل</button>
      <label class="btn ghost" for="gdFile">${ic('refresh')} تحديث ملف الدليل</label>
      <input type="file" id="gdFile" accept=".html,text/html" hidden>
      <button class="btn ghost" id="gdX">إغلاق</button>
    </div><p id="gdMsg" class="muted" role="status" aria-live="polite"></p></div></div>`;
  const close = () => { root.innerHTML = ''; };
  $('.modal-bg').onclick = e => { if(e.target.classList.contains('modal-bg')) close(); };
  $('#gdX').onclick = close;
  $('#gdOpen').onclick = async () => { if(await openAdminGuide()) close(); };
  $('#gdFile').onchange = async e => {
    const f = e.target.files[0]; const m = $('#gdMsg'); m.textContent = 'جارٍ الرفع…';
    try{ await Store.uploadAdminGuide(f); m.textContent = ''; toast('حُدّث ملف الدليل'); close(); }
    catch(err){ m.textContent = err.message || 'تعذّر الرفع'; }
  };
}

function mountAdminGuide(){
  const b = fabEl('button'); b.type = 'button'; b.dataset.off = '1'; b._sync();
  b.setAttribute('aria-label', 'دليل الاستخدام (للمالك ومدير النظام)');
  let role = null;
  const check = async () => {
    try{ role = (await Store.adminMe())?.role || null; }catch(e){ role = null; }
    b.dataset.off = isFull(role) ? '0' : '1'; b._sync();
  };
  b.onclick = () => { if(!isFull(role)) return; if(isOwner(role)) uploadModal(); else openAdminGuide(); };
  check(); window.addEventListener('hashchange', check); window.addEventListener('sama-admin-auth', check);
}
