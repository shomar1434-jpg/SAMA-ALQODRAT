/* صفحة التحقق العامة لإفادة البرنامج المرخّص إلكترونيًا (الخطوة CX) ↔ public_certificate.
   قائمة تحقق المركز الوطني تشترط رابطًا عامًا لنسخة إفادة المتدرب يفتح دون دخول. الرابط برمز عشوائي من 40 حرفًا
   (لا الرقم التسلسلي)، والاسم مقنّع، ولغير المرخّص أو الملغاة لا شيء. صفحة التحقق القديمة بالرقم (#verify) تبقى ملغاة. */
import { $, esc, fmtDate, fmtNum } from './utils.js';
import { ic, skeleton } from './views2_head.js';
import { Store } from './data2.js';
import { CENTER } from './catalog.js';
import { siteFooter } from './landing.js';

export async function viewCertPage(token){
  $('#app').innerHTML = `<div class="wrap" style="max-width:720px">${skeleton()}</div>`;
  let c = null; try{ c = /^[0-9a-f]{40}$/.test(token) ? await Store.publicCertificate(token) : null; }catch(e){ c = null; }
  $('#app').innerHTML = `<div class="wrap" style="max-width:720px"><div class="sec-head rv" style="margin-bottom:18px"><span class="kicker">${esc(CENTER.name)}</span><h2>التحقق من <em>إفادة الإتمام</em></h2></div>
    ${c ? `<div class="card pad rv" id="certOk" data-cert="${esc(c.serial)}">
        <p class="alert t-success" style="margin:0 0 14px"><span class="aic">${ic('check')}</span><span>إفادة صحيحة صادرة من ${esc(CENTER.name)}.</span></p>
        <dl class="kv">
          <dt>المتدرب</dt><dd>${esc(c.name_masked)}</dd>
          <dt>البرنامج</dt><dd>${esc(c.program)}</dd>
          ${c.hours ? `<dt>عدد الساعات</dt><dd>${fmtNum(c.hours)} ساعة</dd>` : ''}
          ${c.start_date ? `<dt>مدة البرنامج</dt><dd>${esc(fmtDate(c.start_date))} – ${esc(fmtDate(c.end_date))}</dd>` : ''}
          <dt>نسبة الحضور</dt><dd>${fmtNum(c.rate)}٪</dd>
          <dt>رقم الإفادة</dt><dd dir="ltr">${esc(c.serial)}</dd>
          <dt>تاريخ الإصدار</dt><dd>${esc(fmtDate(String(c.issued_at).slice(0, 10)))}</dd>
        </dl>
        <p class="hint" style="margin:14px 0 0">هذه إفادة حضور من المركز. الشهادة المعتمدة تصدر من منصة منار.</p></div>`
      : `<div class="card pad rv" id="certNo"><p class="alert t-warning" style="margin:0"><span class="aic">${ic('alert')}</span><span>لم نجد إفادة سارية بهذا الرابط. تأكد من نسخ الرابط كاملًا، أو تواصل مع المركز.</span></p></div>`}
  </div>${siteFooter()}`;
}
