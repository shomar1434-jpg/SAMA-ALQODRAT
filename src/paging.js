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
/* جداول لوحة الإدارة بنداء واحد (الخطوة DO، admin_bundle): الترتيب نفسه الذي تُفكّ به في CloudStore.adminData.
   questions خارجها (بنوك الأسئلة تُحمَّل في صفحتها، الخطوة DL)، وتُمرَّر نتيجتها كما هي. */
export const ADMIN_TABLES = ['programs','packages','trainees','cohorts','enrollments','attendance','settings','certificates','partners','plans',
  'schedule_templates','schedule_exceptions','subscriptions','sub_attendance','checkin_attempts','custom_requests','teachers','guardian_links',
  'notifications','daily_reports','policies','policy_acceptances','profile_change_requests','questions','orders','order_events','invoices',
  'program_requests','absence_alerts','teacher_contacts'];
export function bundleRows(d, questions){
  return ADMIN_TABLES.map(k => k === 'questions' ? questions
    : k === 'settings' ? (d.settings ? { data:d.settings, error:null } : { data:null, error:{ message:'تعذّرت قراءة الإعدادات' } })
    : { data:Array.isArray(d[k]) ? d[k] : [], error:null });
}
