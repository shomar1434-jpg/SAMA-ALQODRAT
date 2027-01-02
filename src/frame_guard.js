/* منع الخداع بالنقر (الخطوة DS): لا تعمل أي صفحة داخل إطار من موقع آخر.
   GitHub Pages لا يرسل ترويسة X-Frame-Options، وframe-ancestors لا تعمل من وسم meta، فالفحص هنا قبل أي شيء آخر. */
export function framed(){
  let out = true; try { out = window.top !== window.self; } catch(_){}
  if(!out) return false;
  document.body.innerHTML = '<p style="padding:24px;font:16px sans-serif">لا يمكن فتح هذه الصفحة داخل موقع آخر. <a id="fgOut" target="_blank" rel="noopener">افتحها مباشرة من موقع المركز</a>.</p>';
  document.getElementById('fgOut').href = location.href;
  return true;
}
