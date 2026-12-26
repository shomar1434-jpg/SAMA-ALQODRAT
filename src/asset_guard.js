/* ملف من الموقع لم يصل (الخطوة DL): إما نُشر تحديث والصفحة مفتوحة بنسختها القديمة، أو انقطعت الشبكة أثناء التحميل.
   تُعاد الصفحة مرة واحدة تلقائيًا، وإن تكرر ظهرت رسالة بزر، فلا تبقى الشاشة فارغة. */
const KEY = 'sama_asset_reload';
export function guardAssets(){
  window.addEventListener('vite:preloadError', e => {
    let last = 0; try { last = +sessionStorage.getItem(KEY) || 0; } catch(_){}
    if(Date.now() - last < 60e3) return loadFailed();
    try { sessionStorage.setItem(KEY, String(Date.now())); } catch(_){ return loadFailed(); }
    e.preventDefault(); location.reload();
  });
}
export function loadFailed(){
  const app = document.getElementById('app'); if(!app) return;
  app.innerHTML = '<div class="wrap"><div class="card pad" role="alert" style="text-align:center;max-width:460px;margin:40px auto"><h2 style="font-size:19px;margin:0 0 8px">لم يكتمل تحميل الصفحة</h2><p class="hint" style="margin:0 0 14px">تحقق من الاتصال بالإنترنت ثم أعد المحاولة.</p><button class="btn pri" id="lfGo">إعادة المحاولة</button></div></div>';
  document.getElementById('lfGo').onclick = () => location.reload();
}
