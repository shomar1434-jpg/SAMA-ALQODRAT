/* =====================================================================
   الخطوة CW: تبويب «أسئلة بلا رد» في «المساعد الذكي» (#admin-assistant).
   - الأسئلة التي لم تجد لها المكتبة ردًّا ولم يُجب عنها النموذج من المصادر، أو حُوِّلت للمركز (مقنّعة، آخر 60 يومًا).
   - «إضافة رد» يفتح محرر مكتبة الردود بالسؤال، فتكبر المكتبة ويقل الاعتماد على النموذج.
   - إعدادات الطبقة الثانية (التفعيل والحدود اليومية) لمدير النظام؛ والتفعيل لا يعمل سحابيًا إلا بمفتاح Anthropic في أسرار الدوال.
   ===================================================================== */
import { Store } from './data2.js';
import { $, esc, fmtNum } from './utils.js';
import { toast, emptyBox } from './views2_head.js';

const when = iso => { try { return new Date(iso).toLocaleString('ar-SA-u-ca-islamic-umalqura-nu-latn', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh' }); } catch (_) { return iso; } };

export async function aiTab(el, onAddResponse) {
  let D;
  try { D = await Store.adminAssistantAi(); }
  catch (e) { el.innerHTML = emptyBox('تعذّر تحميل الأسئلة', esc(e.message)); return; }
  if (!el.isConnected) return;
  const S = D.settings || {};
  el.innerHTML = `<section class="card pad"><h3>الطبقة الثانية للمساعد</h3>
    <p class="hint">حين لا تجد مكتبة الردود جوابًا، يجيب النموذج من المحتوى المنشور فقط (الردود والبرامج والباقات والسياسات)، ولا يرى أي بيانات متدرب. ردوده تُعلَّم «رد آلي».</p>
    <p class="hint" data-aistat>اليوم: ${fmtNum(D.today || 0)} سؤالًا · آخر 60 يومًا: ${fmtNum(D.total || 0)}</p>
    <form id="aiSet" class="grid g2" novalidate>
      <label style="grid-column:1/-1"><input type="checkbox" id="aiOn" ${S.assistant_ai_enabled ? 'checked' : ''}> تفعيل الطبقة الثانية</label>
      <div class="field"><label for="aiDev">أسئلة الجهاز الواحد في اليوم</label><input class="inp" id="aiDev" type="number" inputmode="numeric" min="1" max="100" value="${+S.assistant_ai_per_device || 10}"></div>
      <div class="field"><label for="aiIp">أسئلة عنوان الشبكة في اليوم</label><input class="inp" id="aiIp" type="number" inputmode="numeric" min="1" max="2000" value="${+S.assistant_ai_per_ip || 60}"></div>
      <div class="field"><label for="aiCap">السقف اليومي لكل الزوار</label><input class="inp" id="aiCap" type="number" inputmode="numeric" min="1" max="20000" value="${+S.assistant_ai_daily_cap || 500}"></div>
      <div style="grid-column:1/-1"><p class="errtxt" id="aiErr" role="alert"></p><button class="btn pri" id="aiSave">حفظ الإعدادات</button>
      <p class="hint">لمدير النظام فقط. يلزم سحابيًا إضافة مفتاح Anthropic في أسرار الدوال (ANTHROPIC_API_KEY)، وإلا تبقى المكتبة وحدها كما هي.</p></div>
    </form></section>
    <section class="card pad" style="margin-top:16px"><h3>أسئلة بلا رد</h3>
    <p class="hint">أضف لكل سؤال متكرر ردًّا معتمدًا في المكتبة، ثم علّمه «تمت المراجعة».</p>
    <div id="aiRows">${D.rows.length ? D.rows.map(r => `<div class="row-item" data-airow="${esc(r.id)}" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;border-bottom:1px solid var(--border);padding:10px 0">
      <div style="flex:1 1 260px;min-width:0"><b style="overflow-wrap:anywhere">${esc(r.question)}</b><br><span class="hint">${when(r.created_at)} · ${r.redirect ? 'حُوِّل للمركز' : r.answered === false ? 'لم تكفِ المصادر' : 'لم يكتمل الرد'}</span></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="btn sm pri" data-aiadd="${esc(r.id)}">إضافة رد</button><button type="button" class="btn sm" data-aidone="${esc(r.id)}">تمت المراجعة</button></div></div>`).join('') : emptyBox('لا توجد أسئلة بلا رد', 'كل الأسئلة الأخيرة وجدت جوابًا.')}</div></section>`;
  $('#aiSet').onsubmit = async e => {
    e.preventDefault(); const b = $('#aiSave'); if (b.disabled) return; b.disabled = true; $('#aiErr').textContent = '';
    try {
      await Store.saveAssistantAiSettings({ assistant_ai_enabled: $('#aiOn').checked, assistant_ai_per_device: $('#aiDev').value, assistant_ai_per_ip: $('#aiIp').value, assistant_ai_daily_cap: $('#aiCap').value });
      toast('تم حفظ إعدادات المساعد');
    } catch (x) { $('#aiErr').textContent = x.message; }
    finally { b.disabled = false; }
  };
  el.querySelectorAll('[data-aiadd]').forEach(b => b.onclick = () => { const r = D.rows.find(x => x.id === b.dataset.aiadd); if (r) onAddResponse(r.question); });
  el.querySelectorAll('[data-aidone]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { await Store.reviewAssistantAi(b.dataset.aidone); el.querySelector(`[data-airow="${CSS.escape(b.dataset.aidone)}"]`)?.remove(); toast('تمت المراجعة'); }
    catch (x) { b.disabled = false; toast(x.message); }
  });
}
