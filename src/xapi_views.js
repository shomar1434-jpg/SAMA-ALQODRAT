/* لوحة الإدارة: «الربط مع FutureX» (#admin-futurex) — الخطوة CQ، طلب المالك 11 ديسمبر.
   تعرض البرامج والباقات المرخّصة إلكترونيًا، وأحداث الطابور بوضع المعاينة، وما ينقص كل عبارة xAPI قبل الإرسال،
   ومعاينة العبارة كما ستُرسل. لا إرسال من هنا: الإرسال من الخادم فقط في خطوة لاحقة. */
import { $, $$, esc, fmtNum, fmtShort, matchQ } from './utils.js';
import { ic, emptyBox, toast } from './views2_head.js';
import { Store } from './data2.js';
import { titleBar } from './views2_main.js';
import { AD } from './views2_admin.js';
import { modal, closeModal } from './views2_programs.js';
import { FX_MODES, FX_STATUS, buildStatement, lmsBase, validateJourney } from './xapi_logic.js';
import { setBusy } from './features.js';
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
  /* فحص المطابقة لقائمة التحقق الآلي (validation-checklist.html) على العبارات المكتملة، بترتيب وقوعها */
  const okStatements = built.filter(x => !x.issues.length).map(x => x.statement).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const checks = okStatements.length ? validateJourney(okStatements) : [], failed = checks.filter(c => !c.ok);
  const pending = built.filter(x => x.r.status === 'pending').length;
  const shown = built.filter(x => (F.issues === 'all' || (F.issues === 'bad' ? x.issues.length : !x.issues.length)) && matchQ(F.q, x.r.trainee.full_name, x.r.trainee.national_id, x.r.object?.name));
  m.innerHTML = titleBar('الحوكمة', 'الربط مع FutureX', 'أحداث التعلم للبرامج المرخّصة إلكترونيًا بمعيار xAPI، وما ينقص كل عبارة قبل الإرسال للمركز الوطني للتعليم الإلكتروني.')
    + `<div class="alert t-info rv" data-fxmode="${esc(mode)}"><span class="aic">${ic('shield')}</span><div><b>الوضع: ${esc(FX_MODES[mode] || mode)}.</b> ${mode === 'preview'
        ? 'لا يُرسل شيء. بيانات الربط تظهر في FutureX عند تسجيل رابط المنصة («خدماتي ← التراخيص ← الربط التقني» ثم «لدي منصة خاصة») في ملف JSON مرة واحدة: احفظه فورًا ولا ترسله في أي محادثة، ويُضاف إلى أسرار الخادم (Edge Function secrets) لا إلى الموقع.'
        : 'الإرسال من الخادم فقط (دالة xapi-send) ببيانات الربط المحفوظة في أسرار الخادم. التسجيل يُرسل أولًا ثم الأحداث بترتيب وقوعها، ولا تُرسل عبارة ناقصة.'}</div></div>
    ${mode !== 'preview' ? `<div class="card pad rv" style="margin-top:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span>بانتظار الإرسال: <b data-fxpending>${fmtNum(pending)}</b></span><button class="btn pri sm" id="fxSend" ${pending ? '' : 'disabled'}>${ic('send')} إرسال المعلّق الآن</button><span class="hint">يُرسل حتى 50 عبارة في كل ضغطة.</span></div>` : ''}
    <div class="grid g3" style="margin:14px 0">
      <div class="card pad rv"><span class="hint">برامج وباقات مرخّصة إلكترونيًا</span><b class="num" style="display:block;font-size:26px" data-fxlic>${fmtNum(progs.length + plans.length)}</b><span class="hint">${progs.length ? esc(progs.map(p => p.name).join('، ')) : ''}${progs.length && plans.length ? '، ' : ''}${plans.length ? esc(plans.map(p => p.name).join('، ')) : ''}${!progs.length && !plans.length ? 'فعّل «مرخّص إلكترونيًا» من تعديل البرنامج أو الباقة بعد صدور الترخيص.' : ''}</span></div>
      <div class="card pad rv"><span class="hint">أحداث في الطابور</span><b class="num" style="display:block;font-size:26px" data-fxrows>${fmtNum(built.length)}</b><span class="hint">التسجيل، والبدء، والدروس والوحدات، والمشاهدة، وحضور البث، والمحاولات، والتقدم، والإتمام، والإفادة، والتقييم.</span></div>
      <div class="card pad rv"><span class="hint">عبارات مكتملة البيانات</span><b class="num" style="display:block;font-size:26px" data-fxready>${fmtNum(ready)} / ${fmtNum(built.length)}</b><span class="hint">${lmsBase(cfg.lms_url) ? `رابط المنصة: <span dir="ltr">${esc(lmsBase(cfg.lms_url))}</span>` : 'رابط المنصة (https) لم يُضبط.'}</span></div>
    </div>
    <div class="card pad rv" style="margin-bottom:14px" data-fxcheck><h3 class="ctitle">${ic('check')} مطابقة قائمة التحقق الآلي للمركز الوطني</h3>
      ${checks.length ? `<p class="hint">على ${fmtNum(okStatements.length)} عبارة مكتملة البيانات: ${failed.length ? `<b style="color:var(--danger-ink)">${fmtNum(failed.length)} بند لم يتحقق</b>` : '<b style="color:var(--success-ink)">كل البنود متحققة</b>'}. بنود «وجود فعل» تكتمل عندما يمر متدرب برحلة كاملة.</p>
        <ul class="fx-checks">${checks.map(c => `<li class="${c.ok ? 'ok' : 'bad'}">${ic(c.ok ? 'check' : 'alert')}<span>${esc(c.rule)}</span></li>`).join('')}</ul>`
        : '<p class="hint">يظهر الفحص عند وجود عبارات مكتملة البيانات.</p>'}</div>
    <div class="card pad rv"><div class="toolbar" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
      <div class="field" style="flex:1;min-width:200px"><label for="fx-q">بحث</label><input class="inp" id="fx-q" value="${esc(F.q)}" placeholder="الاسم، الهوية، البرنامج"></div>
      <div class="field"><label for="fx-i">العرض</label><select class="inp" id="fx-i">${[['all', 'الكل'], ['bad', 'ما ينقصه بيانات'], ['ok', 'المكتمل']].map(([k, v]) => `<option value="${k}" ${F.issues === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    ${shown.length ? `<div class="tblwrap" style="margin-top:10px"><table class="tb"><thead><tr><th>المتدرب</th><th>البرنامج أو الباقة</th><th>الحدث</th><th>الحالة</th><th>ما ينقص</th><th></th></tr></thead><tbody>
      ${shown.map((x, i) => `<tr data-fxrow="${esc(x.r.id)}"><td><b style="font-weight:500">${esc(x.r.trainee.full_name)}</b><div class="hint">${fmtShort(String(x.r.occurred_at || x.r.created_at).slice(0, 10))}</div></td><td>${esc(x.r.object?.name || '—')}</td><td><span dir="ltr">${esc(x.r.verb)}</span>${x.r.lecture ? `<div class="hint">${esc(x.r.lecture.title)} · ${durTxt(x.r.lecture.seconds)}${x.r.verb === 'watched' && x.r.lecture.total ? ' من ' + durTxt(x.r.lecture.total) : ''}</div>` : ''}${x.r.result ? `<div class="hint">${esc(x.r.result.title)} · ${fmtNum(+x.r.result.score || 0)} من ${fmtNum(+x.r.result.max_score || 0)}</div>` : ''}${x.r.completion ? `<div class="hint">نسبة الحضور ${fmtNum(+x.r.completion.rate || 0)}٪</div>` : ''}${x.r.item ? `<div class="hint">${esc(x.r.item.unit || '')} · ${esc(x.r.item.title)}</div>` : ''}${x.r.unit ? `<div class="hint">الوحدة: ${esc(x.r.unit.title)}</div>` : ''}${x.r.detail?.scaled != null ? `<div class="hint">التقدم ${fmtNum(Math.round(x.r.detail.scaled * 100))}٪</div>` : ''}${x.r.rating ? `<div class="hint">${'★'.repeat(+x.r.rating.stars || 0)}</div>` : ''}${x.r.certificate ? `<div class="hint" dir="ltr">${esc(x.r.certificate.serial || '')}</div>` : ''}</td>
        <td><span class="pill ${x.r.status === 'sent' ? 'ok' : x.r.status === 'failed' ? 'bad' : 'info'}">${esc(FX_STATUS[x.r.status] || x.r.status)}</span></td>
        <td>${x.issues.length ? `<ul class="hint" style="margin:0;padding-inline-start:16px" data-fxissues>${x.issues.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '<span class="pill ok">مكتملة</span>'}</td>
        <td><button class="btn sm" data-fxv="${i}">${ic('eye')} العبارة</button></td></tr>`).join('')}</tbody></table></div>`
      : emptyBox(built.length ? 'لا نتائج مطابقة' : 'لا أحداث بعد', built.length ? 'غيّر البحث أو العرض.' : 'تظهر هنا تسجيلات المتدربين في البرامج والباقات المرخّصة إلكترونيًا (عدا الحسابات التجريبية).')}</div>`;
  $('#fx-q').oninput = e => { F.q = e.target.value; pageFuturex().then(() => { const q = $('#fx-q'); if(q){ q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }); };
  $('#fx-i').onchange = e => { F.issues = e.target.value; pageFuturex(); };
  const sb = $('#fxSend'); if(sb) sb.onclick = async () => { setBusy(sb, true, 'جارٍ الإرسال');
    try { const r = await Store.xapiSend(); toast(`أُرسلت ${fmtNum(r?.sent || 0)} · فشلت ${fmtNum(r?.failed || 0)} · متجاوزة ${fmtNum(r?.skipped || 0)}`); pageFuturex(); }
    catch(e){ setBusy(sb, false); toast(e.message); } };
  $$('[data-fxv]').forEach(b => b.onclick = () => { const x = shown[+b.dataset.fxv];
    modal(`<h3>عبارة xAPI · ${esc(x.r.trainee.full_name)}</h3><p class="hint" style="margin:-4px 0 8px">معاينة فقط بالبيانات الحالية؛ عند الإرسال تُبنى من جديد بما تكمله الإدارة.</p>
      <pre dir="ltr" style="max-height:60vh;overflow:auto;background:var(--soft,#f6f7f8);padding:12px;border-radius:8px;font-size:12px;white-space:pre-wrap;word-break:break-all" data-fxjson>${esc(JSON.stringify(x.statement, null, 2))}</pre>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button class="btn" id="fxCopy">${ic('copy')} نسخ</button><button class="btn pri" id="fxX">إغلاق</button></div>`);
    $('#fxX').onclick = closeModal;
    $('#fxCopy').onclick = async () => { try { await navigator.clipboard.writeText(JSON.stringify(x.statement, null, 2)); toast('نُسخت العبارة'); } catch(_){ toast('تعذّر النسخ'); } }; });
}
