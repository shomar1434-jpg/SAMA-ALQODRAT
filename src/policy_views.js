/* مركز السياسات: الصفحة العامة (#policies، #policy-<slug>[~<version>])، وصفحة الإدارة (#admin-policies)، وخانة القبول في نموذج التسجيل */
import { $, esc, fmtDate, fmtNum, riyadhNow } from './utils.js';
import { ic, emptyBox } from './views2_head.js';
import { Store } from './data2.js';

import { siteFooter } from './landing.js';
import { currentPolicies, upcomingPolicies, requiredPolicies, historyOf, renderPolicyBody } from './policy_logic.js';

const meta = p => `<span class="pill info">الإصدار ${fmtNum(p.version)}</span><span class="pill g">يسري من ${fmtDate(p.effective_date)}</span><span class="pill g">اعتماد: ${esc(p.approved_by)}</span>`;

/* ---------- العامة ---------- */
export async function viewPolicies(){
  const app = $('#app'), all = await Store.publicPolicies(), today = riyadhNow().date, cur = currentPolicies(all, today), up = upcomingPolicies(all, today);
  app.innerHTML = `<div class="wrap"><div class="sec-head rv" style="margin-bottom:18px"><span class="kicker">مركز السياسات</span><h2>سياسات <em>المعهد</em></h2>
      <p class="hint" style="margin:8px 0 0">لكل سياسة رقم إصدار وتاريخ سريان وجهة اعتماد. نحتفظ بالإصدارات السابقة للرجوع إليها.</p></div>
    ${cur.length ? `<div class="grid g3 pol-grid">${cur.map((p, i) => `<a class="card pad pol-card rv" style="--i:${i}" href="#policy-${p.slug}"><span class="kic-lg t-info">${ic('form')}</span><b>${esc(p.title)}</b>
        <span class="hint">الإصدار ${fmtNum(p.version)} · يسري من ${fmtDate(p.effective_date)}</span></a>`).join('')}</div>`
      : emptyBox('لم تُنشر السياسات بعد', 'تعمل إدارة المعهد على اعتماد نصوص السياسات، وتظهر هنا فور نشرها.')}
    ${up.length ? `<div class="card pad rv" style="margin-top:16px"><h3 class="ctitle">${ic('calendar')}إصدارات قادمة</h3><ul class="pol-hist">${up.map(p => `<li><a href="#policy-${p.slug}~${p.version}">${esc(p.title)} — الإصدار ${fmtNum(p.version)}</a><span class="hint">يسري من ${fmtDate(p.effective_date)}</span></li>`).join('')}</ul></div>` : ''}
  </div>${siteFooter()}`;
}
export async function viewPolicy(arg){
  const [slug, ver] = arg.split('~'), all = await Store.publicPolicies(), today = riyadhNow().date, hist = historyOf(all, slug);
  const cur = currentPolicies(all, today).find(p => p.slug === slug), p = ver ? hist.find(x => x.version === +ver) : cur;
  const app = $('#app');
  if(!p){ app.innerHTML = `<div class="wrap">${emptyBox('السياسة غير منشورة', 'لم يُنشر هذا الإصدار بعد.')}<p style="text-align:center"><a class="btn" href="#policies">${ic('next')} مركز السياسات</a></p></div>`; return; }
  const old = cur && p.id !== cur.id;
  app.innerHTML = `<div class="wrap pol-wrap"><a class="hint" href="#policies">${ic('next')} مركز السياسات</a>
    <article class="card pad rv pol-doc" aria-labelledby="polT"><h2 id="polT">${esc(p.title)}</h2><div class="pol-meta">${meta(p)}</div>
      ${old ? `<div class="alert t-warning" role="note"><span class="aic">${ic('alert')}</span><div>${p.effective_date > today ? 'هذا إصدار قادم لم يسرِ بعد.' : 'هذا إصدار سابق.'} <a href="#policy-${slug}">اعرض الإصدار الساري</a></div></div>` : ''}
      <div class="pol-body">${renderPolicyBody(p.body)}</div></article>
    ${hist.length > 1 ? `<div class="card pad rv" style="margin-top:14px"><h3 class="ctitle">${ic('clock')}سجل الإصدارات</h3><ul class="pol-hist">${hist.map(x => `<li>${x.id === p.id ? `<b>الإصدار ${fmtNum(x.version)}</b>` : `<a href="#policy-${slug}~${x.version}">الإصدار ${fmtNum(x.version)}</a>`}<span class="hint">يسري من ${fmtDate(x.effective_date)}${cur && x.id === cur.id ? ' · الساري' : ''}</span></li>`).join('')}</ul></div>` : ''}
  </div>${siteFooter()}`;
}

/* ---------- نموذج التسجيل: قبول السياسات السارية الواجبة ---------- */
export async function bindPolicyConsent(box){
  if(!box) return [];
  let req = [];
  try { req = requiredPolicies(await Store.publicPolicies(), riyadhNow().date); } catch(_) { req = []; }
  if(!req.length){ box.hidden = false; box.innerHTML = `<p class="hint pol-note">${ic('form')} للاطلاع: <a href="#policies" target="_blank" rel="noopener">سياسات المنصة</a> (الخصوصية، والحضور والانضباط، والنزاهة الأكاديمية وغيرها).</p>`; return []; }
  box.hidden = false;
  box.innerHTML = `<label class="check"><input type="checkbox" name="policies" id="rf-pol" value="${req.map(p => p.id).join(',')}" aria-describedby="rfE"><span>قرأت وأوافق على: ${req.map(p => `<a href="#policy-${p.slug}" target="_blank" rel="noopener">${esc(p.title)}</a> (الإصدار ${fmtNum(p.version)})`).join('، ')}</span></label>`;
  return req;
}

