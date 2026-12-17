/* بطاقة «قيّم برنامجك» في «لوحتي» للمتدرب (الخطوة CX) ↔ student_rate_program. تظهر بعد إتمام البرنامج أو انتهاء الباقة، مرة واحدة. */
import { $$, esc } from './utils.js';
import { ic, toast } from './views2_head.js';
import { setBusy } from './features.js';
import { Store } from './data2.js';
import { REVIEW_MAX, STAR_TXT, checkRating } from './rating_logic.js';

export function ratingCardHtml(D, tid){
  const due = (D.rating_due || []).filter(d => d.trainee_id === tid);
  if(!due.length) return '';
  return due.map((d, i) => `<form class="card pad rv rate-f" data-prate="${i}" data-kind="${esc(d.ref_kind)}" data-ref="${esc(d.ref_id)}" data-tid="${esc(tid)}">
    <h3 class="ctitle">${ic('award')}قيّم ${d.ref_kind === 'plan' ? 'باقتك' : 'برنامجك'}: ${esc(d.name)}</h3>
    <p class="hint" style="margin:-4px 0 10px">رأيك يساعدنا على تحسين البرامج، ويُرسل مرة واحدة.</p>
    <fieldset class="stars" aria-label="التقييم"><legend class="sr-only">التقييم</legend>${[5, 4, 3, 2, 1].map(v => `<input type="radio" id="pr-${i}-${v}" name="stars" value="${v}"><label for="pr-${i}-${v}" title="${STAR_TXT[v]}">★</label>`).join('')}</fieldset>
    <label class="sr-only" for="prt-${i}">رأيك في البرنامج</label>
    <textarea class="inp" id="prt-${i}" name="review" rows="3" maxlength="${REVIEW_MAX}" placeholder="اكتب رأيك في البرنامج: المحتوى، والمدرب، والتنظيم" style="margin-top:8px;padding:10px 14px"></textarea>
    <button class="btn pri sm" style="margin-top:8px">${ic('check')} إرسال التقييم</button></form>`).join('');
}
export function bindRatingCard(root, reload){
  $$('[data-prate]', root).forEach(f => f.onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(f), b = f.querySelector('button');
    let x; try{ x = checkRating({ stars:fd.get('stars'), review:fd.get('review') }); }catch(err){ return toast(err.message); }
    setBusy(b, true, 'جارٍ الإرسال');
    try{ await Store.rateProgram({ trainee_id:f.dataset.tid, ref_kind:f.dataset.kind, ref_id:f.dataset.ref, ...x }); toast('شكرًا لك، وصل تقييمك'); reload(); }
    catch(err){ toast(err.message); setBusy(b, false); }
  });
}
