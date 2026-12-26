/* القراءة على دفعات (الخطوة DL): الخادم يعيد 1000 صف كحد أقصى لكل طلب دون أي رسالة خطأ، مهما كُتب في limit.
   allRows يكمل القراءة صفحةً صفحة حتى آخر صف، بترتيب ثابت (المفتاح الأساسي فاصل عند التساوي)، ودون تكرار إن أُضيف صف أثناء القراءة.
   build(): استعلام جديد في كل مرة. تعيد {data, error} كما تعيدها مكتبة Supabase، وأي خطأ في أي صفحة يُعاد كاملًا (لا بيانات ناقصة بصمت). */
export const PAGE_ROWS = 1000;
export async function allRows(build, key = 'id', size = PAGE_ROWS){
  const seen = new Set(), out = [];
  for(let from = 0; ; from += size){
    const r = await build().order(key).range(from, from + size - 1);
    if(r.error) return r;
    const rows = r.data || [];
    rows.forEach(x => { if(!seen.has(x[key])){ seen.add(x[key]); out.push(x); } });
    if(rows.length < size) return { ...r, data:out };
  }
}
/* إشعارات آلية لا تعرضها لوحة الإدارة (تصل لصاحبها في بوابته)، فلا تُحمَّل معها: كانت أكثر من 99٪ من الإشعارات */
export const AUTO_NOTES = ['session_soon', 'live_on'];
