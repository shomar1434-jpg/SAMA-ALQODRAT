/* =====================================================================
   صفحات المقررات (الخطوة CW، طلب المالك 17 ديسمبر) — معيار المركز الوطني 1.2.5:
   تبويب «مقرراتي» للمتدرب والمدرب: لكل مقرر صفحة مستقلة بأقسامها: المحتوى، والنقاش، والواجبات، والبث.
   وبطاقة تقدم المحتوى لولي الأمر، وصفحة الإدارة «المحتوى والنقاش» (#admin-courses) للبلاغات والمتابعة.
   ===================================================================== */
import { $, $$, esc, fmtNum, fmtShort, riyadhNow, uid } from './utils.js';
import { ic, emptyBox, toast } from './views2_head.js';
import { Store } from './data2.js';
import { modal, closeModal } from './views2_programs.js';
import { setBusy } from './features.js';
import { assignmentsFor } from './learning_logic.js';
import { lectureState } from './studio_logic.js';
import { ITEM_KINDS, ITEM_ICON, courseTitle, traineeCourses, teacherCourses, courseOutline, courseProgress, courseTraineeIds, unitVisible, topicOrder,
  isCohortKey, keyCohort, keyParts, checkFile, ytOf, TITLE_MAX, POST_MAX, BODY_MAX } from './course_logic.js';

const S = { key:null, sec:'content', topic:null, open:{} };   // حالة الصفحة داخل الجلسة (لا تُحفظ)
const today = () => riyadhNow().date;
const nl2br = s => esc(s).replace(/\n/g, '<br>');
const ago = iso => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'الآن' : m < 60 ? `قبل ${fmtNum(m)} د` : m < 1440 ? `قبل ${fmtNum(Math.round(m / 60))} س` : fmtShort(String(iso).slice(0, 10)); };
const SECS = [['content', 'layers', 'المحتوى'], ['forum', 'chat', 'النقاش'], ['hw', 'form', 'الواجبات'], ['live', 'tv', 'البث والتسجيلات']];
const T_SECS = [['content', 'layers', 'المحتوى'], ['forum', 'chat', 'النقاش'], ['progress', 'chart', 'تقدم المتدربين']];
const secBar = (list, cur) => `<div class="seg crs-seg" role="tablist">${list.map(([k, i, l]) => `<button role="tab" data-csec="${k}" class="${cur === k ? 'on' : ''}" aria-selected="${cur === k}">${ic(i)}${l}</button>`).join('')}</div>`;
const lecturesOf = (D, key) => (D.lectures || []).filter(l => l.status !== 'cancelled' && (isCohortKey(key) ? l.cohort_id === keyCohort(key) : (() => { const p = keyParts(key); return !l.cohort_id && l.section === p.section && l.subject === p.subject; })()));
const pct = p => p.pct == null ? '—' : fmtNum(p.pct) + '٪';

/* فتح ملف المحتوى برابط مؤقت (حاوية «course» الخاصة) */
async function openFile(path, b){ setBusy(b, true, 'جارٍ الفتح'); try { const u = await Store.courseFileUrl(path); if(!u) throw new Error('الملف غير متاح'); window.open(u, '_blank', 'noopener'); } catch(x){ toast(x.message, 'error'); } finally { setBusy(b, false); } }

/* ---------- عرض المحتوى (مشترك) ---------- */
function itemBody(it, D, role){
  const desc = it.body && it.kind !== 'text' ? `<p class="crs-desc">${nl2br(it.body)}</p>` : '';
  if(it.kind === 'text') return `<div class="crs-text">${nl2br(it.body)}</div>`;
  if(it.kind === 'link') return `${desc}<a class="btn sm" href="${esc(it.url)}" target="_blank" rel="noopener">${ic('next')} فتح الرابط</a>`;
  if(it.kind === 'video' && !it.path){ const id = ytOf(it.url); return `${desc}<div class="crs-video"><iframe src="https://www.youtube-nocookie.com/embed/${esc(id)}?rel=0" title="${esc(it.title)}" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></div>`; }
  if(it.kind === 'video') return `${desc}<button class="btn sm" data-cvid="${esc(it.path)}">${ic('tv')} تشغيل الفيديو</button><div class="crs-video" data-cvbox="${esc(it.path)}" hidden></div>`;
  if(it.kind === 'file') return `${desc}<button class="btn sm" data-cfile="${esc(it.path)}">${ic('form')} فتح الملف</button>`;
  if(it.kind === 'assignment'){ const a = (D.assignments || []).find(x => x.id === it.ref_id); return `${desc}${a ? `<p class="hint">${esc(a.title)}${a.due_date ? ' · آخر موعد ' + fmtShort(a.due_date) : ''}</p>` : '<p class="hint">الواجب غير متاح لك</p>'}${role !== 'guardian' ? `<button class="btn sm" data-cgo="hw">${ic('form')} ${role === 'teacher' ? 'فتح الواجبات' : 'افتح في واجباتي'}</button>` : ''}`; }
  if(it.kind === 'lecture'){ const l = (D.lectures || []).find(x => x.id === it.ref_id); return `${desc}${l ? `<p class="hint">${esc(l.title)} · ${fmtShort(String(l.starts_at).slice(0, 10))}</p>` : ''}${role !== 'guardian' ? `<button class="btn sm" data-cgo="live">${ic('tv')} افتح في البث والتسجيلات</button>` : ''}`; }
  return desc;
}
function outlineHtml(D, key, { role, tid, editable }){
  const units = courseOutline(D, key, today(), editable), done = new Set((D.content_progress || []).filter(p => p.trainee_id === tid).map(p => p.item_id));
  if(!units.length) return `<div class="card pad">${emptyBox(editable ? 'لا وحدات بعد' : 'لم يُنشر محتوى لهذا المقرر بعد', editable ? 'ابدأ بـ«وحدة جديدة»، ثم أضف إليها دروسًا وملفات وفيديو وروابط.' : 'يصلك إشعار عند نشر محتوى جديد.')}</div>`;
  return units.map((u, ui) => { const open = S.open[u.id] ?? (ui === 0), n = u.items.filter(i => done.has(i.id)).length;
    const st = !u.published ? '<span class="pill g">مسودة</span>' : !unitVisible(u, today()) ? `<span class="pill info">تُتاح ${fmtShort(u.release_on)}</span>` : editable ? '<span class="pill ok">منشورة</span>' : '';
    return `<div class="card crs-unit rv" data-cunit="${u.id}"><div class="crs-uh"><button class="crs-ut" data-ctog="${u.id}" aria-expanded="${open}">${ic(open ? 'chevd' : 'prev')}<b>${esc(u.title)}</b></button>
        <span class="crs-um">${st}${role === 'student' && u.items.length ? `<span class="hint num">${fmtNum(n)}/${fmtNum(u.items.length)}</span>` : ''}</span>
        ${editable ? `<span class="crs-act"><button class="btn sm" data-cuup="${u.id}" aria-label="تقديم الوحدة" ${ui === 0 ? 'disabled' : ''}>↑</button><button class="btn sm" data-cudn="${u.id}" aria-label="تأخير الوحدة" ${ui === units.length - 1 ? 'disabled' : ''}>↓</button><button class="btn sm" data-cued="${u.id}">${ic('edit')} تعديل</button><button class="btn sm" data-cudel="${u.id}" aria-label="حذف الوحدة">${ic('trash')}</button></span>` : ''}</div>
      <div class="crs-items" ${open ? '' : 'hidden'}>
        ${u.items.map((it, ii) => { const ok = done.has(it.id), xo = S.open['i' + it.id];
          return `<div class="crs-item${ok ? ' done' : ''}" data-citem="${it.id}"><div class="crs-ih"><button class="crs-it" data-citog="${it.id}" aria-expanded="${!!xo}"><span class="crs-ic">${ic(ITEM_ICON[it.kind])}</span><span><b>${esc(it.title)}</b><small>${ITEM_KINDS[it.kind]}</small></span></button>
            ${role === 'student' ? `<button class="btn sm ${ok ? 'pri' : ''} crs-done" data-cdone="${it.id}" aria-pressed="${ok}">${ic('check')} ${ok ? 'أتممته' : 'أتممت'}</button>` : ''}
            ${editable ? `<span class="crs-act"><button class="btn sm" data-ciup="${it.id}" aria-label="تقديم العنصر" ${ii === 0 ? 'disabled' : ''}>↑</button><button class="btn sm" data-cidn="${it.id}" aria-label="تأخير العنصر" ${ii === u.items.length - 1 ? 'disabled' : ''}>↓</button><button class="btn sm" data-cied="${it.id}" aria-label="تعديل العنصر">${ic('edit')}</button><button class="btn sm" data-cidel="${it.id}" aria-label="حذف العنصر">${ic('trash')}</button></span>` : ''}</div>
            <div class="crs-ib" ${xo ? '' : 'hidden'}>${itemBody(it, D, role)}${role !== 'guardian' ? `<button class="linkbtn crs-disc" data-cdisc="${it.id}">${ic('chat')} ناقش هذا العنصر</button>` : ''}</div></div>`; }).join('') || '<p class="hint" style="margin:6px 0">لا عناصر في هذه الوحدة بعد.</p>'}
        ${editable ? `<button class="btn sm crs-add" data-ciadd="${u.id}">${ic('plus')} عنصر جديد</button>` : ''}</div></div>`; }).join('');
}
function bindOutline(D, key, { rerender, go }){
  $$('[data-ctog]').forEach(b => b.onclick = () => { const id = b.dataset.ctog, u = $(`[data-cunit="${id}"] .crs-items`); S.open[id] = u.hidden; rerender(); });
  $$('[data-citog]').forEach(b => b.onclick = () => { S.open['i' + b.dataset.citog] = !S.open['i' + b.dataset.citog]; rerender(); });
  $$('[data-cfile]').forEach(b => b.onclick = () => openFile(b.dataset.cfile, b));
  $$('[data-cvid]').forEach(b => b.onclick = async () => { setBusy(b, true, 'جارٍ التحميل'); try { const u = await Store.courseFileUrl(b.dataset.cvid), box = $(`[data-cvbox="${b.dataset.cvid}"]`);
    box.innerHTML = `<video src="${esc(u)}" controls playsinline preload="metadata"></video>`; box.hidden = false; b.hidden = true; } catch(x){ toast(x.message, 'error'); setBusy(b, false); } });
  $$('[data-cgo]').forEach(b => b.onclick = () => go && go(b.dataset.cgo));
  $$('[data-cdisc]').forEach(b => b.onclick = () => topicModal(key, b.dataset.cdisc, rerender));
}

/* ---------- المنتدى (مشترك) ---------- */
function forumHtml(D, key, role){
  const tps = (D.forum_topics || []).filter(t => t.course_key === key).sort(topicOrder), posts = id => (D.forum_posts || []).filter(p => p.topic_id === id);
  const tp = S.topic && tps.find(t => t.id === S.topic);
  if(tp){ const it = tp.item_id && (D.course_items || []).find(i => i.id === tp.item_id), list = posts(tp.id);
    return `<div class="card pad rv crs-topic"><button class="linkbtn" data-cback>${ic('next')} كل المواضيع</button>
      <h3 class="ctitle" style="margin:8px 0 4px">${tp.pinned ? ic('pin') : ''}${esc(tp.title)}</h3>
      <p class="hint" style="margin:0 0 10px">${tp.author_kind === 'teacher' ? '<span class="pill info">المدرب</span> ' : ''}${esc(tp.author_name)} · ${ago(tp.created_at)}${it ? ' · عن «' + esc(it.title) + '»' : ''}${tp.locked ? ' · <span class="pill g">مغلق</span>' : ''}${tp.hidden ? ' · <span class="pill bad">مخفي</span>' : ''}</p>
      <div class="crs-post first"><p>${nl2br(tp.body)}</p>${postTools(role, 'topic', tp)}</div>
      ${list.map(p => `<div class="crs-post${p.accepted ? ' accepted' : ''}${p.hidden ? ' hid' : ''}" data-cpost="${p.id}"><div class="crs-ph">${p.author_kind === 'teacher' ? '<span class="pill info">المدرب</span>' : ''}<b>${esc(p.author_name)}</b><span class="hint">${ago(p.created_at)}</span>${p.accepted ? `<span class="pill ok">${ic('check')} إجابة معتمدة</span>` : ''}${p.hidden ? '<span class="pill bad">مخفي</span>' : ''}</div><p>${nl2br(p.body)}</p>${postTools(role, 'post', p)}</div>`).join('')}
      ${tp.locked && role !== 'teacher' ? '<p class="hint">أغلق المدرب هذا الموضوع.</p>' : `<form id="cRep" class="grid" novalidate style="margin-top:12px"><label for="c-rep" class="sr-only">ردك</label><textarea class="inp" id="c-rep" rows="3" maxlength="${POST_MAX}" placeholder="اكتب ردك" style="padding:10px 14px;line-height:1.8"></textarea><div class="errtxt" id="cRepE" role="alert"></div><div style="text-align:end"><button class="btn pri" id="cRepB">${ic('send')} إرسال الرد</button></div></form>`}</div>`; }
  return `<div class="card pad rv"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center"><h3 class="ctitle" style="margin:0">${ic('chat')} نقاش المقرر</h3><button class="btn pri sm" id="cNewT">${ic('plus')} موضوع جديد</button></div>
    <p class="hint" style="margin:6px 0 12px">مساحة لأسئلة المقرر ونقاشه بين المتدربين والمدرب. تظهر الأسماء الأولى فقط. احترم زملاءك، وأبلغ عن أي مشاركة غير لائقة.</p>
    ${tps.length ? `<ul class="crs-topics">${tps.map(t => { const n = posts(t.id).length, acc = posts(t.id).some(p => p.accepted);
      return `<li><button class="crs-tl" data-ctopic="${t.id}"><span><b>${t.pinned ? ic('pin') : ''}${esc(t.title)}</b><small>${t.author_kind === 'teacher' ? 'المدرب' : esc(t.author_name)} · ${ago(t.last_at || t.created_at)}${t.locked ? ' · مغلق' : ''}${t.hidden ? ' · مخفي' : ''}</small></span><span class="crs-tn">${acc ? `<span class="pill ok">${ic('check')}</span>` : ''}<span class="pill g num">${fmtNum(n)} ${n === 1 ? 'رد' : 'ردود'}</span></span></button></li>`; }).join('')}</ul>` : emptyBox('لا مواضيع بعد', 'ابدأ أول نقاش في هذا المقرر.')}</div>`;
}
function postTools(role, kind, x){
  if(role === 'teacher'){ const acts = kind === 'topic' ? [[x.pinned ? 'unpin' : 'pin', x.pinned ? 'إلغاء التثبيت' : 'تثبيت'], [x.locked ? 'unlock' : 'lock', x.locked ? 'فتح الردود' : 'إغلاق الردود'], [x.hidden ? 'unhide' : 'hide', x.hidden ? 'إظهار' : 'إخفاء']]
      : [[x.accepted ? 'unaccept' : 'accept', x.accepted ? 'إلغاء الاعتماد' : 'إجابة معتمدة'], [x.hidden ? 'unhide' : 'hide', x.hidden ? 'إظهار' : 'إخفاء']];
    return `<div class="crs-tools">${acts.map(([a, l]) => `<button class="btn sm" data-cmod="${kind}:${x.id}:${a}">${l}</button>`).join('')}</div>`; }
  return x.mine ? '' : `<div class="crs-tools"><button class="linkbtn" data-crep="${kind}:${x.id}">${ic('flag')} إبلاغ</button></div>`;
}
function bindForum(D, key, role, rerender){
  $$('[data-ctopic]').forEach(b => b.onclick = () => { S.topic = b.dataset.ctopic; rerender(); });
  if($('[data-cback]')) $('[data-cback]').onclick = () => { S.topic = null; rerender(); };
  if($('#cNewT')) $('#cNewT').onclick = () => topicModal(key, null, rerender);
  $$('[data-cmod]').forEach(b => b.onclick = async () => { const [k, id, a] = b.dataset.cmod.split(':'); setBusy(b, true, '…'); try { await Store.forumMod(k, id, a); toast('تم'); rerender(true); } catch(x){ setBusy(b, false); toast(x.message, 'error'); } });
  $$('[data-crep]').forEach(b => b.onclick = () => { const [k, id] = b.dataset.crep.split(':');
    modal(`<h3>${ic('flag')} إبلاغ الإدارة</h3><p class="hint">يصل البلاغ إدارة المركز لمراجعة المشاركة. لا يرى صاحبها من أبلغ.</p><div class="field"><label for="crp-r">السبب (اختياري)</label><input class="inp" id="crp-r" maxlength="300"></div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" id="crpC">إلغاء</button><button class="btn pri" id="crpS">إرسال البلاغ</button></div>`);
    $('#crpC').onclick = closeModal; $('#crpS').onclick = async e => { setBusy(e.currentTarget, true, 'جارٍ الإرسال'); try { await Store.forumReport(k, id, $('#crp-r').value); closeModal(); toast('وصل البلاغ للإدارة'); } catch(x){ setBusy(e.currentTarget, false); toast(x.message, 'error'); } }; });
  if($('#cRep')) $('#cRep').onsubmit = async e => { e.preventDefault(); const b = $('#cRepB'), v = $('#c-rep').value; $('#cRepE').textContent = '';
    if(v.trim().length < 2){ $('#cRepE').textContent = 'اكتب ردك (حرفان على الأقل).'; $('#c-rep').setAttribute('aria-invalid', 'true'); return; }
    setBusy(b, true, 'جارٍ الإرسال'); try { await Store.forumPost({ topic_id:S.topic, body:v }); toast('أُرسل الرد'); rerender(true); } catch(x){ setBusy(b, false); $('#cRepE').textContent = x.message; } };
}
function topicModal(key, itemId, rerender){
  modal(`<h3>${ic('chat')} موضوع جديد</h3><form id="cTF" class="grid" novalidate>
    <div class="field"><label for="ct-t">العنوان</label><input class="inp" id="ct-t" maxlength="${TITLE_MAX}" required aria-describedby="ctE"></div>
    <div class="field"><label for="ct-b">نص الموضوع</label><textarea class="inp" id="ct-b" rows="5" maxlength="${POST_MAX}" required style="padding:10px 14px;line-height:1.8"></textarea></div>
    <div class="errtxt" id="ctE" role="alert"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="ctC">إلغاء</button><button class="btn pri" id="ctS">${ic('send')} نشر</button></div></form>`);
  $('#ctC').onclick = closeModal;
  $('#cTF').onsubmit = async e => { e.preventDefault(); const t = $('#ct-t').value.trim(), body = $('#ct-b').value.trim(); $('#ctE').textContent = '';
    if(t.length < 3){ $('#ct-t').setAttribute('aria-invalid', 'true'); return $('#ctE').textContent = 'العنوان 3 أحرف على الأقل.'; }
    if(body.length < 2){ $('#ct-b').setAttribute('aria-invalid', 'true'); return $('#ctE').textContent = 'اكتب نص الموضوع.'; }
    const b = $('#ctS'); setBusy(b, true, 'جارٍ النشر');
    try { const r = await Store.forumPost({ course_key:key, title:t, body, item_id:itemId }); closeModal(); S.sec = 'forum'; S.topic = r.id; toast('نُشر الموضوع'); rerender(true); } catch(x){ setBusy(b, false); $('#ctE').textContent = x.message; } };
}

/* ======================= المتدرب ======================= */
export function studentCourses(D, tr, reload, go){
  const keys = traineeCourses(D, tr.id); if(S.key && !keys.includes(S.key)) S.key = null;
  const rerender = async fresh => { if(fresh) return reload(); const v = studentCourses(D, tr, reload, go); $('#sBody').innerHTML = v.html; v.bind(); };
  if(!S.key){
    return { html: keys.length ? `<div class="crs-grid">${keys.map((k, i) => { const p = courseProgress(D, k, tr.id, today()), tn = (D.forum_topics || []).filter(t => t.course_key === k).length;
        return `<button class="card pad crs-card rv" style="--i:${i}" data-ckey="${esc(k)}"><span class="crs-ci">${ic(isCohortKey(k) ? 'grad' : 'book')}</span><b>${esc(courseTitle(D, k))}</b>
          <span class="hint">${p.total ? `أتممت ${fmtNum(p.done)} من ${fmtNum(p.total)} عنصرًا` : 'لا محتوى منشور بعد'} · ${fmtNum(tn)} موضوع نقاش</span>
          <span class="tbar" role="img" aria-label="التقدم ${pct(p)}"><i style="width:${p.pct || 0}%"></i></span></button>`; }).join('')}</div>`
        : `<div class="card pad">${emptyBox('لا مقررات بعد', 'تظهر هنا مقررات باقتك وبرامجك.')}</div>`,
      bind(){ $$('[data-ckey]').forEach(b => b.onclick = () => { S.key = b.dataset.ckey; S.sec = 'content'; S.topic = null; rerender(); scrollTo(0, ($('#sBody')?.offsetTop || 0) - 80); }); } };
  }
  const k = S.key, p = courseProgress(D, k, tr.id, today());
  let body = '';
  if(S.sec === 'content') body = outlineHtml(D, k, { role:'student', tid:tr.id });
  else if(S.sec === 'forum') body = forumHtml(D, k, 'student');
  else if(S.sec === 'hw'){ const { section, subject } = keyParts(k), list = isCohortKey(k) ? [] : assignmentsFor(D, tr.id).filter(a => a.section === section && a.subject === subject);
    body = `<div class="card pad rv">${list.length ? `<ul class="crs-topics">${list.map(a => `<li><button class="crs-tl" data-cgo="hw"><span><b>${esc(a.title)}</b><small>${a.due_date ? 'آخر موعد ' + fmtShort(a.due_date) : ''}</small></span><span class="pill g">${esc(({ new:'جديد', draft:'قيد الحل', submitted:'مُرسل', needs_revision:'يحتاج تعديلًا', graded:'مصحح', late:'متأخر' })[a.state] || '')}</span></button></li>`).join('')}</ul>` : emptyBox('لا واجبات لهذا المقرر')}</div>`; }
  else { const list = lecturesOf(D, k).sort((a, b) => b.starts_at.localeCompare(a.starts_at)).slice(0, 20);
    body = `<div class="card pad rv">${list.length ? `<ul class="crs-topics">${list.map(l => `<li><button class="crs-tl" data-cgo="live"><span><b>${esc(l.title)}</b><small>${fmtShort(String(l.starts_at).slice(0, 10))}</small></span><span class="pill ${lectureState(l) === 'live' ? 'ok' : 'g'}">${lectureState(l) === 'live' ? 'مباشر الآن' : (l.parts || []).length ? 'تسجيل' : lectureState(l) === 'ended' ? 'انتهت' : 'قادمة'}</span></button></li>`).join('')}</ul>` : emptyBox('لا محاضرات لهذا المقرر')}</div>`; }
  return { html:`<div class="crs-head card pad rv"><button class="linkbtn" data-cback-all>${ic('next')} كل مقرراتي</button><h2>${esc(courseTitle(D, k))}</h2>
      <div class="crs-prog"><span class="tbar big" role="img" aria-label="تقدمي ${pct(p)}"><i style="width:${p.pct || 0}%"></i></span><span class="hint">${p.total ? `تقدمي في المحتوى ${pct(p)} · ${fmtNum(p.done)} من ${fmtNum(p.total)}` : 'لا محتوى منشور بعد'}</span></div></div>
    ${secBar(SECS, S.sec)}${body}`,
    bind(){
      $('[data-cback-all]').onclick = () => { S.key = null; rerender(); };
      $$('[data-csec]').forEach(b => b.onclick = () => { S.sec = b.dataset.csec; S.topic = null; rerender(); });
      if(S.sec === 'content'){ bindOutline(D, k, { rerender, go });
        $$('[data-cdone]').forEach(b => b.onclick = async () => { const on = b.getAttribute('aria-pressed') !== 'true'; setBusy(b, true, '…');
          try { await Store.contentDone(b.dataset.cdone, on); if(on){ D.content_progress = [...(D.content_progress || []), { item_id:b.dataset.cdone, trainee_id:tr.id, done_at:new Date().toISOString() }]; }
            else D.content_progress = (D.content_progress || []).filter(x => !(x.item_id === b.dataset.cdone && x.trainee_id === tr.id)); rerender(); } catch(x){ setBusy(b, false); toast(x.message, 'error'); } }); }
      if(S.sec === 'forum') bindForum(D, k, 'student', rerender);
      $$('[data-cgo]').forEach(b => b.onclick = () => go && go(b.dataset.cgo));
    } };
}

/* ======================= ولي الأمر: تقدم المحتوى ======================= */
export function guardianCoursesCard(D, tid){
  const keys = traineeCourses(D, tid).filter(k => courseOutline(D, k, today()).length); if(!keys.length) return '';
  return `<div class="card pad rv" style="margin-top:16px" data-gcourses><h3 class="ctitle">${ic('layers')} تقدمه في محتوى المقررات</h3>
    ${keys.map(k => { const p = courseProgress(D, k, tid, today()); return `<div class="crs-gl"><span>${esc(courseTitle(D, k))}</span><span class="tbar" role="img" aria-label="${pct(p)}"><i style="width:${p.pct || 0}%"></i></span><b class="num">${pct(p)}</b></div>`; }).join('')}
    <p class="hint" style="margin:8px 0 0">النسبة = العناصر التي أتمها من المحتوى المنشور.</p></div>`;
}

/* ======================= المدرب ======================= */
export function teacherCourses_(D, reload, go){
  const me = D.me, keys = teacherCourses(D, me); if(!S.key || !keys.includes(S.key)) S.key = keys[0] || null;
  if(!['content', 'forum', 'progress'].includes(S.sec)) S.sec = 'content';
  const rerender = async fresh => { if(fresh) return reload(); const v = teacherCourses_(D, reload, go); $('#tBody').innerHTML = v.html; v.bind(); };
  if(!S.key) return { html:`<div class="card pad">${emptyBox('لا مقررات مسندة إليك', 'تظهر هنا مقرراتك ودفعاتك.')}</div>`, bind(){} };
  const k = S.key;
  let body = '';
  if(S.sec === 'content') body = `<div class="crs-bar"><button class="btn pri" id="cNewU">${ic('plus')} وحدة جديدة</button>${keys.length > 1 ? `<button class="btn" id="cCopy">${ic('copy')} نسخ من مقرر آخر</button>` : ''}
      <span class="hint">المسودة لا يراها المتدربون. يصلهم إشعار عند أول نشر للوحدة (أو في تاريخ إتاحتها).</span></div>${outlineHtml(D, k, { role:'teacher', editable:true })}`;
  else if(S.sec === 'forum') body = forumHtml(D, k, 'teacher');
  else { const ids = courseTraineeIds(D, k), names = [...(D.trainees || []), ...(D.cohort_trainees || [])], total = courseOutline(D, k, today()).flatMap(u => u.items).length;
    const rows = ids.map(id => ({ name:names.find(t => t.id === id)?.full_name || '—', p:courseProgress(D, k, id, today()) })).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    body = `<div class="card pad rv"><h3 class="ctitle">${ic('chart')} تقدم المتدربين في المحتوى</h3><p class="hint" style="margin:-4px 0 10px">${fmtNum(total)} عنصرًا منشورًا. النسبة = ما أتمه المتدرب منها.</p>
      ${rows.length ? `<div class="tblwrap"><table class="tb"><thead><tr><th>المتدرب</th><th>أتم</th><th>التقدم</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.name)}</td><td class="num">${fmtNum(r.p.done)} / ${fmtNum(r.p.total)}</td><td><span class="tbar" style="display:inline-block;width:110px;vertical-align:middle"><i style="width:${r.p.pct || 0}%"></i></span> <span class="num">${pct(r.p)}</span></td></tr>`).join('')}</tbody></table></div>` : emptyBox('لا متدربين في هذا المقرر')}</div>`; }
  return { html:`${keys.length > 1 ? `<div class="tabs crs-keys" role="tablist">${keys.map(x => `<button class="tab" data-ckey="${esc(x)}" aria-selected="${x === k}">${ic(isCohortKey(x) ? 'grad' : 'book')}${esc(courseTitle(D, x))}</button>`).join('')}</div>` : ''}
      <div class="crs-head card pad rv"><h2>${esc(courseTitle(D, k))}</h2><p class="hint" style="margin:0">صفحة المقرر كما يراها متدربوك: المحتوى، والنقاش، وواجباته وبثوثه في تبويباتها.</p></div>
      ${secBar(T_SECS, S.sec)}${body}`,
    bind(){
      $$('[data-ckey]').forEach(b => b.onclick = () => { S.key = b.dataset.ckey; S.topic = null; rerender(); });
      $$('[data-csec]').forEach(b => b.onclick = () => { S.sec = b.dataset.csec; S.topic = null; rerender(); });
      if(S.sec === 'forum') bindForum(D, k, 'teacher', rerender);
      if(S.sec !== 'content') return;
      bindOutline(D, k, { rerender, go });
      const units = courseOutline(D, k, today(), true), swap = async (kind, list, id, d) => { const ids = list.map(x => x.id), i = ids.indexOf(id), j = i + d; if(j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]];
        try { await Store.reorderCourse(kind, ids); rerender(true); } catch(x){ toast(x.message, 'error'); } };
      $('#cNewU').onclick = () => unitModal(k, null, () => rerender(true));
      if($('#cCopy')) $('#cCopy').onclick = () => copyModal(D, k, keys, () => rerender(true));
      $$('[data-cued]').forEach(b => b.onclick = () => unitModal(k, units.find(u => u.id === b.dataset.cued), () => rerender(true)));
      $$('[data-cuup]').forEach(b => b.onclick = () => swap('unit', units, b.dataset.cuup, -1));
      $$('[data-cudn]').forEach(b => b.onclick = () => swap('unit', units, b.dataset.cudn, 1));
      $$('[data-cudel]').forEach(b => b.onclick = () => confirmDel('حذف الوحدة وكل عناصرها؟', async () => { const u = units.find(x => x.id === b.dataset.cudel); await Store.deleteUnit(u.id); for(const it of u.items) if(it.path) await Store.removeCourseFile(it.path).catch(() => {}); }, () => rerender(true)));
      $$('[data-ciadd]').forEach(b => b.onclick = () => itemModal(D, k, units.find(u => u.id === b.dataset.ciadd), null, () => rerender(true)));
      const itemsOf = id => units.find(u => u.items.some(i => i.id === id));
      $$('[data-cied]').forEach(b => b.onclick = () => { const u = itemsOf(b.dataset.cied); itemModal(D, k, u, u.items.find(i => i.id === b.dataset.cied), () => rerender(true)); });
      $$('[data-ciup]').forEach(b => b.onclick = () => swap('item', itemsOf(b.dataset.ciup).items, b.dataset.ciup, -1));
      $$('[data-cidn]').forEach(b => b.onclick = () => swap('item', itemsOf(b.dataset.cidn).items, b.dataset.cidn, 1));
      $$('[data-cidel]').forEach(b => b.onclick = () => confirmDel('حذف هذا العنصر؟', async () => { const it = itemsOf(b.dataset.cidel).items.find(i => i.id === b.dataset.cidel); await Store.deleteItem(it.id); if(it.path) await Store.removeCourseFile(it.path).catch(() => {}); }, () => rerender(true)));
    } };
}
function confirmDel(q, fn, done){
  modal(`<h3>${esc(q)}</h3><p class="hint">لا يمكن التراجع. إن أتمّه متدربون فلن يُحذف؛ أخفِ الوحدة أو عدّل العنصر بدلًا من ذلك.</p><div class="errtxt" id="cdE" role="alert"></div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" id="cdC">إلغاء</button><button class="btn danger" id="cdS">${ic('trash')} حذف</button></div>`);
  $('#cdC').onclick = closeModal; $('#cdS').onclick = async e => { setBusy(e.currentTarget, true, 'جارٍ الحذف'); try { await fn(); closeModal(); toast('حُذف'); done(); } catch(x){ setBusy(e.currentTarget, false); $('#cdE').textContent = x.message; } };
}
function unitModal(key, u, done){
  modal(`<h3>${ic('layers')} ${u ? 'تعديل الوحدة' : 'وحدة جديدة'}</h3><form id="cUF" class="grid" novalidate>
    <div class="field"><label for="cu-t">عنوان الوحدة</label><input class="inp" id="cu-t" maxlength="${TITLE_MAX}" value="${esc(u?.title || '')}" placeholder="مثال: الوحدة الأولى — التناظر اللفظي"></div>
    <label class="chk"><input type="checkbox" id="cu-p" ${u?.published ? 'checked' : ''}> منشورة (يراها المتدربون)</label>
    <div class="field"><label for="cu-r">تاريخ الإتاحة (اختياري)</label><input class="inp" type="date" id="cu-r" value="${esc(u?.release_on || '')}"><small class="hint">الوحدة المنشورة لا تظهر للمتدربين قبل هذا التاريخ، ويصلهم إشعارها في يومه.</small></div>
    <div class="errtxt" id="cuE" role="alert"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="cuC">إلغاء</button><button class="btn pri" id="cuS">${ic('check')} حفظ</button></div></form>`);
  $('#cuC').onclick = closeModal;
  $('#cUF').onsubmit = async e => { e.preventDefault(); const t = $('#cu-t').value.trim(); $('#cuE').textContent = '';
    if(t.length < 3){ $('#cu-t').setAttribute('aria-invalid', 'true'); return $('#cuE').textContent = 'عنوان الوحدة 3 أحرف على الأقل.'; }
    const b = $('#cuS'); setBusy(b, true, 'جارٍ الحفظ');
    try { await Store.saveUnit({ id:u?.id, course_key:key, title:t, published:$('#cu-p').checked, release_on:$('#cu-r').value || null }); closeModal(); toast('حُفظت الوحدة'); done(); } catch(x){ setBusy(b, false); $('#cuE').textContent = x.message; } };
}
function itemModal(D, key, unit, it, done){
  const kinds = Object.entries(ITEM_KINDS), { section, subject } = keyParts(key);
  const hw = isCohortKey(key) ? [] : (D.assignments || []).filter(a => a.section === section && a.subject === subject), lec = lecturesOf(D, key).sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  modal(`<h3>${ic('plus')} ${it ? 'تعديل العنصر' : 'عنصر جديد'} · ${esc(unit.title)}</h3><form id="cIF" class="grid" novalidate>
    <div class="field"><label for="ci-k">النوع</label><select class="inp" id="ci-k">${kinds.map(([v, l]) => `<option value="${v}" ${it?.kind === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="field"><label for="ci-t">العنوان</label><input class="inp" id="ci-t" maxlength="${TITLE_MAX}" value="${esc(it?.title || '')}"></div>
    <div class="field" data-cif="body"><label for="ci-b" data-cbl>نص الدرس</label><textarea class="inp" id="ci-b" rows="6" maxlength="${BODY_MAX}" style="padding:10px 14px;line-height:1.8">${esc(it?.body || '')}</textarea></div>
    <div class="field" data-cif="url"><label for="ci-u" data-cul>الرابط</label><input class="inp" id="ci-u" dir="ltr" inputmode="url" value="${esc(it?.url || '')}" placeholder="https://"></div>
    <div class="field" data-cif="file"><label for="ci-f">الملف</label><input class="inp" type="file" id="ci-f" accept=".pdf,.jpg,.jpeg,.png,.webp,.mp3,.mp4,.pptx">${it?.path ? `<small class="hint">الملف الحالي محفوظ؛ اختر ملفًا جديدًا لاستبداله.</small>` : `<small class="hint">PDF، صور، عرض PowerPoint، صوت mp3، فيديو mp4 · حتى ${Store.mode === 'cloud' ? '20' : '1'} ميغابايت.</small>`}</div>
    <div class="field" data-cif="assignment"><label for="ci-a">الواجب أو الاختبار</label><select class="inp" id="ci-a">${hw.length ? hw.map(a => `<option value="${a.id}" ${it?.ref_id === a.id ? 'selected' : ''}>${esc(a.title)}</option>`).join('') : '<option value="">لا واجبات لهذا المقرر</option>'}</select></div>
    <div class="field" data-cif="lecture"><label for="ci-l">المحاضرة</label><select class="inp" id="ci-l">${lec.length ? lec.map(l => `<option value="${l.id}" ${it?.ref_id === l.id ? 'selected' : ''}>${esc(l.title)} · ${fmtShort(String(l.starts_at).slice(0, 10))}</option>`).join('') : '<option value="">لا محاضرات لهذا المقرر</option>'}</select></div>
    <div class="errtxt" id="ciE" role="alert"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="ciC">إلغاء</button><button class="btn pri" id="ciS">${ic('check')} حفظ</button></div></form>`);
  const sync = () => { const k = $('#ci-k').value, show = { text:['body'], link:['url', 'body'], video:['file', 'url', 'body'], file:['file', 'body'], assignment:['assignment', 'body'], lecture:['lecture', 'body'] }[k];
    $$('[data-cif]').forEach(f => f.hidden = !show.includes(f.dataset.cif)); $('[data-cbl]').textContent = k === 'text' ? 'نص الدرس' : 'وصف قصير (اختياري)';
    $('[data-cul]').textContent = k === 'video' ? 'أو رابط يوتيوب (إن لم ترفع ملفًا)' : 'الرابط'; };
  sync(); $('#ci-k').onchange = sync; $('#ciC').onclick = closeModal;
  $('#cIF').onsubmit = async e => { e.preventDefault(); const b = $('#ciS'), k = $('#ci-k').value, file = $('#ci-f').files[0]; $('#ciE').textContent = '';
    let path = (k === 'file' || k === 'video') && it?.path && it.kind === k ? it.path : '';
    try { if(file) checkFile(file, Store.mode !== 'cloud'); } catch(x){ return $('#ciE').textContent = x.message; }
    setBusy(b, true, file ? 'جارٍ رفع الملف' : 'جارٍ الحفظ');
    try { if(file){ const old = path; path = (await Store.uploadCourseFile(unit.id, file, uid().replace(/-/g, '').slice(0, 20))).path; if(old && old !== path) setTimeout(() => Store.removeCourseFile(old).catch(() => {}), 0); }
      await Store.saveItem({ id:it?.id, unit_id:unit.id, kind:k, title:$('#ci-t').value, body:$('#ci-b').value, url:k === 'video' && path ? '' : $('#ci-u').value, path, ref_id:k === 'assignment' ? $('#ci-a').value : k === 'lecture' ? $('#ci-l').value : null });
      closeModal(); toast('حُفظ العنصر'); done(); } catch(x){ setBusy(b, false); $('#ciE').textContent = x.message; } };
}
function copyModal(D, to, keys, done){
  const from = keys.filter(x => x !== to && (D.course_units || []).some(u => u.course_key === x));
  modal(`<h3>${ic('copy')} نسخ محتوى من مقرر آخر</h3><p class="hint">تُنسخ الوحدات والعناصر إلى «${esc(courseTitle(D, to))}» مسوداتٍ غير منشورة، فتراجعها قبل النشر. لا يُنسخ التقدم ولا النقاش.</p>
    ${from.length ? `<div class="field"><label for="cc-f">من</label><select class="inp" id="cc-f">${from.map(x => `<option value="${esc(x)}">${esc(courseTitle(D, x))}</option>`).join('')}</select></div>` : '<p>لا مقررات أخرى فيها محتوى.</p>'}
    <div class="errtxt" id="ccE" role="alert"></div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" id="ccC">إلغاء</button>${from.length ? `<button class="btn pri" id="ccS">${ic('copy')} نسخ</button>` : ''}</div>`);
  $('#ccC').onclick = closeModal;
  if($('#ccS')) $('#ccS').onclick = async e => { setBusy(e.currentTarget, true, 'جارٍ النسخ'); try { const r = await Store.copyCourse($('#cc-f').value, to); closeModal(); toast(`نُسخت ${fmtNum(r.units)} وحدة مسوداتٍ`); done(); } catch(x){ setBusy(e.currentTarget, false); $('#ccE').textContent = x.message; } };
}

/* ======================= الإدارة: «المحتوى والنقاش» ======================= */
export async function pageCourses(titleBar){
  const main = $('#main'); main.innerHTML = `${titleBar('المتدربون والتعليم', 'المحتوى والنقاش', 'محتوى المقررات وتقدم المتدربين ونقاشاتها، وبلاغات المنتدى (معيار المركز الوطني 1.2.5)')}<div id="crsAdm"><div class="card pad">${ic('refresh')} جارٍ التحميل…</div></div>`;
  let R, RT = []; try { R = await Store.adminCourseOverview(); RT = await Store.adminProgramRatings().catch(() => []); } catch(x){ $('#crsAdm').innerHTML = `<div class="card pad">${emptyBox('تعذّر التحميل', x.message)}</div>`; return; }
  const draw = () => { $('#crsAdm').innerHTML = `
    <div class="card pad rv" style="margin-bottom:16px" data-crsrep><h3 class="ctitle">${ic('flag')} بلاغات المنتدى ${R.reports.length ? `<span class="badge-n">${fmtNum(R.reports.length)}</span>` : ''}</h3>
      ${R.reports.length ? R.reports.map(r => `<div class="crs-post" data-rep="${r.id}"><div class="crs-ph"><span class="pill warn">${r.kind === 'topic' ? 'موضوع' : 'رد'}</span><b>${esc(r.author || '')}</b><span class="hint">${esc(r.course || '')} · «${esc(r.title || '')}» · ${ago(r.created_at)}</span></div>
          <p>${nl2br(r.body || '')}</p><p class="hint">أبلغ: ${esc(r.reporter || '')}${r.reason ? ' · السبب: ' + esc(r.reason) : ''}</p>
          <div class="crs-tools"><button class="btn sm danger" data-repa="${r.id}:hide">${ic('eye')} إخفاء المشاركة</button><button class="btn sm" data-repa="${r.id}:dismiss">${ic('check')} إبقاؤها وإغلاق البلاغ</button></div></div>`).join('') : `<p class="hint">لا بلاغات مفتوحة.</p>`}</div>
    <div class="card pad rv"><h3 class="ctitle">${ic('layers')} المقررات</h3>
      ${R.courses.length ? `<div class="tblwrap"><table class="tb"><thead><tr><th>المقرر</th><th>الوحدات</th><th>المنشورة</th><th>العناصر</th><th>المتدربون</th><th>مرات الإتمام</th><th>المواضيع</th><th>الردود</th><th></th></tr></thead><tbody>
        ${R.courses.map(c => `<tr><td>${esc(c.title)}</td><td class="num">${fmtNum(c.units)}</td><td class="num">${fmtNum(c.published)}</td><td class="num">${fmtNum(c.items)}</td><td class="num">${fmtNum(c.trainees)}</td><td class="num">${fmtNum(c.done)}</td><td class="num">${fmtNum(c.topics)}</td><td class="num">${fmtNum(c.posts)}</td><td><button class="btn sm" data-cview="${esc(c.course_key)}">${ic('eye')} المحتوى</button></td></tr>`).join('')}
      </tbody></table></div>` : emptyBox('لا محتوى ولا نقاش بعد', 'يضيف المدربون المحتوى من تبويب «مقرراتي» في بوابتهم.')}</div>
    <div class="card pad rv" style="margin-top:16px" data-pratings><h3 class="ctitle">${ic('award')} تقييمات البرامج ${RT.length ? `<span class="badge-n">${fmtNum(RT.length)}</span>` : ''}</h3>
      ${RT.length ? `<p class="hint">المتوسط ${fmtNum(Math.round(RT.reduce((a, r) => a + r.stars, 0) / RT.length * 10) / 10)} من 5 · يقيّم المتدرب بعد إتمام البرنامج أو انتهاء الباقة، مرة واحدة.</p>
        <div class="tblwrap"><table class="tb"><thead><tr><th>البرنامج أو الباقة</th><th>المتدرب</th><th>التقييم</th><th>الرأي</th><th>التاريخ</th></tr></thead><tbody>
        ${RT.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.trainee)}</td><td class="num" aria-label="${r.stars} من 5">${'★'.repeat(r.stars)}</td><td>${esc(r.review)}</td><td>${ago(r.created_at)}</td></tr>`).join('')}</tbody></table></div>`
        : `<p class="hint">لا تقييمات بعد. تظهر للمتدرب بطاقة «قيّم برنامجك» في «لوحتي» بعد إتمام البرنامج أو انتهاء الباقة.</p>`}</div>`;
    $$('[data-repa]').forEach(b => b.onclick = async () => { const [id, a] = b.dataset.repa.split(':'); setBusy(b, true, '…'); try { await Store.adminForumReport(id, a); R = await Store.adminCourseOverview(); toast(a === 'hide' ? 'أُخفيت المشاركة' : 'أُغلق البلاغ'); draw(); } catch(x){ setBusy(b, false); toast(x.message, 'error'); } });
    $$('[data-cview]').forEach(b => b.onclick = () => { const k = b.dataset.cview, us = R.units.filter(u => u.course_key === k);
      modal(`<h3>${esc(R.courses.find(c => c.course_key === k)?.title || '')}</h3>${us.length ? us.map(u => `<div class="crs-unit card pad" style="margin-bottom:8px"><b>${esc(u.title)}</b> ${u.published ? '<span class="pill ok">منشورة</span>' : '<span class="pill g">مسودة</span>'}${u.release_on ? ` <span class="pill info">تُتاح ${fmtShort(u.release_on)}</span>` : ''}
        <ul style="margin:6px 0 0;padding-inline-start:18px">${u.items.map(i => `<li>${ITEM_KINDS[i.kind]}: ${esc(i.title)} ${i.path ? `<button class="linkbtn" data-afile="${esc(i.path)}">فتح</button>` : ''}</li>`).join('') || '<li class="hint">لا عناصر</li>'}</ul></div>`).join('') : '<p class="hint">لا وحدات.</p>'}<div style="text-align:end;margin-top:10px"><button class="btn pri" id="cvX">إغلاق</button></div>`);
      $('#cvX').onclick = closeModal; $$('[data-afile]').forEach(x => x.onclick = () => openFile(x.dataset.afile, x)); }); };
  draw();
}
