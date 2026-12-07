// Only a revision number is streamed. Each page refetches through its own authorized APIs.
export function watchData(store, changed, { target = window, doc = document, pollMs = 15000 } = {}) {
  let revision = null, seen = null, channel = null, stopped = false, checking = false;
  // الخطوة CQ: مع الرقم خريطة {جدول: آخر رقم غيّره}؛ يُمرَّر للصفحة أي الجداول تغيّرت (أو null إن تعذّر التحديد)
  const diff = tables => {
    if (!seen || !tables || typeof tables !== 'object') return null;
    const list = Object.keys(tables).filter(table => String(tables[table]) !== String(seen[table] ?? ''));
    return list.length ? list : null;
  };
  const accept = (value, tables) => {
    if (stopped || value == null) return;
    const next = String(value);
    if (revision !== null && BigInt(next) <= BigInt(revision)) return;
    if (revision !== null && next !== revision) changed(diff(tables));
    revision = next;
    seen = tables && typeof tables === 'object' ? tables : null;
  };
  const check = async () => {
    if (stopped || checking || doc.hidden || store.mode !== 'cloud') return;
    checking = true;
    try {
      const result = await store.sb.from('app_data_revision').select('*').eq('id', 1).single();   // '*': يعمل قبل تطبيق ترحيل الخطوة CQ وبعده
      if (!result.error) accept(result.data?.version, result.data?.tables);
    } catch (_) { /* Reconnection and polling retry transient failures. */ }
    finally { checking = false; }
  };
  // الاتصال وعودة التبويب يراجعان رقم الإصدار فقط؛ لا إعادة عرض ما لم تتغير البيانات فعلًا (كانت سبب الومضات عند الفتح)
  const resume = () => { if (!doc.hidden) check(); };
  const peek = () => { check(); };
  const local = event => {
    if (event.key !== store.key) return;
    store.load();
    changed(null);
  };
  const same = () => changed(null);
  if (store.mode === 'cloud') {
    // الخطوة CS: بث خاص من مشغّل القاعدة (realtime.send) بدل postgres_changes التي كانت تقرأ كل ما يُكتب في القاعدة؛
    // القناة خاصة فلا يرسل إليها أحد من المتصفح، والاستطلاع كل 15ث يبقى احتياطًا
    channel = store.sb.channel('app-data-revision', { config: { private: true } })
      .on('broadcast', { event: 'rev' }, msg => accept(msg.payload?.version, msg.payload?.tables))
      .subscribe(status => { if (status === 'SUBSCRIBED') check(); });
    check();
  }
  const timer = setInterval(check, pollMs);
  target.addEventListener('online', resume);
  target.addEventListener('focus', peek);
  target.addEventListener('storage', local);
  target.addEventListener('sama-data-changed', same);
  doc.addEventListener('visibilitychange', resume);
  return () => {
    stopped = true;
    clearInterval(timer);
    if (channel) store.sb.removeChannel(channel);
    target.removeEventListener('online', resume);
    target.removeEventListener('focus', peek);
    target.removeEventListener('storage', local);
    target.removeEventListener('sama-data-changed', same);
    doc.removeEventListener('visibilitychange', resume);
  };
}

// Coalesce events and wait until the current edit has been saved or dismissed.
export function refreshQueue(refresh, blocked, { delay = 350, retry = 1000, minGap = 0, jitter = 0 } = {}) {
  let pending = false, running = false, stopped = false, timer, last = 0;
  const flush = async () => {
    if (stopped || running || !pending) return;
    if (blocked()) { timer = setTimeout(flush, retry); return; }
    const wait = last + minGap - Date.now();   // حد أدنى بين إعادتي عرض (لوحة الإدارة ثقيلة)
    if (wait > 0) { timer = setTimeout(flush, wait); return; }
    pending = false;
    running = true; last = Date.now();
    try { await refresh(); } catch (_) { pending = true; }
    finally { running = false; if (pending && !stopped) timer = setTimeout(flush, retry); }
  };
  // jitter: تأخير عشوائي لكل جهاز حتى لا تطلب البوابات المفتوحة كلها البيانات في اللحظة نفسها
  const request = () => { if (stopped) return; pending = true; clearTimeout(timer); timer = setTimeout(flush, delay + Math.floor(Math.random() * jitter)); };
  request.stop = () => { stopped = true; clearTimeout(timer); };
  return request;
}
