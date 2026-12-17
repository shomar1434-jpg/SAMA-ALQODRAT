/* لوحة الإدارة: «الربط مع FutureX» (#admin-futurex) — الخطوة CQ، طلب المالك 11 ديسمبر.
   تعرض البرامج والباقات المرخّصة إلكترونيًا، وأحداث الطابور بوضع المعاينة، وما ينقص كل عبارة xAPI قبل الإرسال،
   ومعاينة العبارة كما ستُرسل. لا إرسال من هنا: الإرسال من الخادم فقط في خطوة لاحقة. */
import { $, $$, esc, fmtNum, fmtShort, matchQ } from './utils.js';
import { ic, emptyBox, toast } from './views2_head.js';
import { Store } from './data2.js';
import { titleBar } from './views2_main.js';
import { AD } from './views2_admin.js';
import { modal, closeModal } from './views2_programs.js';
import { FX_MODES, FX_STATUS, buildStatement, lmsBase } from './xapi_logic.js';
import { durTxt } from './live_attendance.js';

/* ترحيل الخطوة CQ مطبَّق؟ (عمود elearning_licensed يصل مع البرامج سحابيًا). محليًا متاح دائمًا. يحمي النماذج من إرسال حقل لا تعرفه القاعدة */
export const fxReady = D => Store.mode !== 'cloud' || (D?.programs || []).some(p => 'elearning_licensed' in p);
export const teacherEmail = (D, id) => (id && (D?.teacher_contacts || []).find(c => c.teacher_id === id)?.email) || '';

const F = { q:'', issues:'all' };
export async function pageFuturex(){
  const m = $('#main');
  if(!fxReady(AD)){ m.innerHTML = titleBar('الحوكمة', 'الربط مع FutureX', 'التجهيز للربط مع المنصة الوطنية للتعليم الإلكتروني.') + emptyBox('ترحيل قاعدة البيانات لم يُطبَّق بعد', 'طبّق الترحيل 20261211100000_futurex_data.sql من SQL Editor في Supabase، ثم أعد فتح الصفحة.'); return; }
  let d; try { d = await Store.xapiOutbox(500); } catch(e){ m.innerHTML = emptyBox('تعذّر تحميل الطابور', esc(e.message)); return; }
  const cfg = { futurex:d.futurex || { mode:'preview' }, lms_url:d.lms_url }, mode = cfg.futurex.mode || 'preview';
  const built = (d.rows || []).map(r => ({ r, ...buildStatement(r, cfg) }));
  const progs = (AD.programs || []).filter(p => p.elearning_licensed), plans = (AD.plans || []).filter(p => p.elearning_licensed);
  const ready = built.filter(x => !x.issues.length).length;
  const shown = built.filter(x => (F.issues === 'all' || (F.issues === 'bad' ? x.issues.length : !x.issues.length)) && matchQ(F.q, x.r.trainee.full_name, x.r.trainee.national_id, x.r.object?.name));
  m.innerHTML = titleBar('الحوكمة', 'الربط مع FutureX', 'أحداث التعلم للبرامج المرخّصة إلكترونيًا بمعيار xAPI، وما ينقص كل عبارة قبل الإرسال للمركز الوطني للتعليم الإلكتروني.')
    + `<div class="alert t-info rv" data-fxmode="${esc(mode)}"><span class="aic">${ic('shield')}</span><div><b>الوضع: ${esc(FX_MODES[mode] || mode)}.</b> لا يُرسل شيء الآن. الإرسال من الخادم فقط بعد أن يمنح المركز الوطني بيانات الربط (المفتاح والرمز السري ورمز المنصة)، ويُفعَّل في خطوة لاحقة.</div></div>
    <div class="grid g3" style="margin:14px 0">
      <div class="card pad rv"><span class="hint">برامج وباقات مرخّصة إلكترونيًا</span><b class="num" style="display:block;font-size:26px" data-fxlic>${fmtNum(progs.length + plans.length)}</b><span class="hint">${progs.length ? esc(progs.map(p => p.name).join('، ')) : ''}${progs.length && plans.length ? '، ' : ''}${plans.length ? esc(plans.map(p => p.name).join('، ')) : ''}${!progs.length && !plans.length ? 'فعّل «مرخّص إلكترونيًا» من تعديل البرنامج أو الباقة بعد صدور الترخيص.' : ''}</span></div>
      <div class="card pad rv"><span class="hint">أحداث في الطابور</span><b class="num" style="display:block;font-size:26px" data-fxrows>${fmtNum(built.length)}</b><span class="hint">التسجيل (registered) وحضور البث (attended)؛ بقية الأحداث في الخطوات التالية.</span></div>
      <div class="card pad rv"><span class="hint">عبارات مكتملة البيانات</span><b class="num" style="display:block;font-size:26px" data-fxready>${fmtNum(ready)} / ${fmtNum(built.length)}</b><span class="hint">${lmsBase(cfg.lms_url) ? `رابط المنصة: <span dir="ltr">${esc(lmsBase(cfg.lms_url))}</span>` : 'رابط المنصة (https) لم يُضبط.'}</span></div>
    </div>
    <div class="card pad rv"><div class="toolbar" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
      <div class="field" style="flex:1;min-width:200px"><label for="fx-q">بحث</label><input class="inp" id="fx-q" value="${esc(F.q)}" placeholder="الاسم، الهوية، البرنامج"></div>
      <div class="field"><label for="fx-i">العرض</label><select class="inp" id="fx-i">${[['all', 'الكل'], ['bad', 'ما ينقصه بيانات'], ['ok', 'المكتمل']].map(([k, v]) => `<option value="${k}" ${F.issues === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    ${shown.length ? `<div class="tblwrap" style="margin-top:10px"><table class="tb"><thead><tr><th>المتدرب</th><th>البرنامج أو الباقة</th><th>الحدث</th><th>الحالة</th><th>ما ينقص</th><th></th></tr></thead><tbody>
      ${shown.map((x, i) => `<tr data-fxrow="${esc(x.r.id)}"><td><b style="font-weight:500">${esc(x.r.trainee.full_name)}</b><div class="hint">${fmtShort(String(x.r.occurred_at || x.r.created_at).slice(0, 10))}</div></td><td>${esc(x.r.object?.name || '—')}</td><td><span dir="ltr">${esc(x.r.verb)}</span>${x.r.lecture ? `<div class="hint">${esc(x.r.lecture.title)} · ${durTxt(x.r.lecture.seconds)}${x.r.verb === 'watched' && x.r.lecture.total ? ' من ' + durTxt(x.r.lecture.total) : ''}</div>` : ''}${x.r.result ? `<div class="hint">${esc(x.r.result.title)} · ${fmtNum(+x.r.result.score || 0)} من ${fmtNum(+x.r.result.max_score || 0)}</div>` : ''}${x.r.completion ? `<div class="hint">نسبة الحضور ${fmtNum(+x.r.completion.rate || 0)}٪</div>` : ''}${x.r.item ? `<div class="hint">${esc(x.r.item.unit || '')} · ${esc(x.r.item.title)}</div>` : ''}${x.r.post ? `<div class="hint">${x.r.post.reply ? 'رد في' : 'موضوع'}: ${esc(x.r.post.title)}</div>` : ''}</td>
        <td><span class="pill ${x.r.status === 'sent' ? 'ok' : x.r.status === 'failed' ? 'bad' : 'info'}">${esc(FX_STATUS[x.r.status] || x.r.status)}</span></td>
        <td>${x.issues.length ? `<ul class="hint" style="margin:0;padding-inline-start:16px" data-fxissues>${x.issues.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '<span class="pill ok">مكتملة</span>'}</td>
        <td><button class="btn sm" data-fxv="${i}">${ic('eye')} العبارة</button></td></tr>`).join('')}</tbody></table></div>`
      : emptyBox(built.length ? 'لا نتائج مطابقة' : 'لا أحداث بعد', built.length ? 'غيّر البحث أو العرض.' : 'تظهر هنا تسجيلات المتدربين في البرامج والباقات المرخّصة إلكترونيًا (عدا الحسابات التجريبية).')}</div>`;
  $('#fx-q').oninput = e => { F.q = e.target.value; pageFuturex().then(() => { const q = $('#fx-q'); if(q){ q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }); };
  $('#fx-i').onchange = e => { F.issues = e.target.value; pageFuturex(); };
  $$('[data-fxv]').forEach(b => b.onclick = () => { const x = shown[+b.dataset.fxv];
    modal(`<h3>عبارة xAPI · ${esc(x.r.trainee.full_name)}</h3><p class="hint" style="margin:-4px 0 8px">معاينة فقط بالبيانات الحالية؛ عند الإرسال تُبنى من جديد بما تكمله الإدارة.</p>
      <pre dir="ltr" style="max-height:60vh;overflow:auto;background:var(--soft,#f6f7f8);padding:12px;border-radius:8px;font-size:12px;white-space:pre-wrap;word-break:break-all" data-fxjson>${esc(JSON.stringify(x.statement, null, 2))}</pre>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button class="btn" id="fxCopy">${ic('copy')} نسخ</button><button class="btn pri" id="fxX">إغلاق</button></div>`);
    $('#fxX').onclick = closeModal;
    $('#fxCopy').onclick = async () => { try { await navigator.clipboard.writeText(JSON.stringify(x.statement, null, 2)); toast('نُسخت العبارة'); } catch(_){ toast('تعذّر النسخ'); } }; });
}
