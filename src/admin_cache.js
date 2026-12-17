/* الخطوة CQ (تأخير القاعدة 5 ديسمبر): ذاكرة جداول لوحة الإدارة.
   كانت adminData تقرأ نحو 30 جدولًا كاملًا في كل تحديث (وشاشة الباركود كل 8 ثوانٍ) فتنشغل اتصالات القاعدة.
   الآن يُعاد جلب الجدول الذي تغيّر رقمه في app_data_revision.tables فقط (↔ signal_data_change)،
   والجداول بلا مشغّل (ADMIN_UNTRACKED) كل ADMIN_UNTRACKED_MS على الأكثر، وarchive_ended_cohorts كل ADMIN_ARCHIVE_MS. */
import { addDays } from './utils.js';

/* جداول لوحة الإدارة: [المفتاح، الجدول، الاستعلام، خطأ مقبول]. الترتيب والمرشحات كما كانت قبل الخطوة CQ */
export const ADMIN_UNTRACKED = new Set(['checkin_attempts','notifications','teacher_contacts']);   // بلا مشغّل signal_data_change (الخطوة CE)
export const ADMIN_UNTRACKED_MS = 20000, ADMIN_ARCHIVE_MS = 300000;
export function adminTableSpecs(sb, today){
  const since=addDays(today,-400), q=(t,f)=>()=>f(sb.from(t).select('*'));
  return [['programs','programs',q('programs',x=>x.order('created_at'))], ['packages','packages',q('packages',x=>x)], ['trainees','trainees',q('trainees',x=>x.limit(10000))], ['cohorts','cohorts',q('cohorts',x=>x)],
    ['enrollments','enrollments',q('enrollments',x=>x.limit(20000))], ['attendance','attendance',q('attendance',x=>x.gte('att_date',since).limit(50000))], ['settings','settings',()=>sb.from('settings').select('*').eq('id',1).single()], ['certificates','certificates',q('certificates',x=>x.limit(20000))], ['partners','partners',q('partners',x=>x.order('sort_order'))],
    ['plans','plans',q('plans',x=>x.order('sort'))], ['schedule_templates','schedule_templates',q('schedule_templates',x=>x)], ['schedule_exceptions','schedule_exceptions',q('schedule_exceptions',x=>x.gte('date',since))], ['subscriptions','subscriptions',q('subscriptions',x=>x.limit(20000))],
    ['sub_attendance','sub_attendance',q('sub_attendance',x=>x.gte('att_date',since).limit(100000))], ['checkin_attempts','checkin_attempts',q('checkin_attempts',x=>x.gte('date',addDays(today,-30)).limit(20000))], ['custom_requests','custom_requests',q('custom_requests',x=>x.order('created_at',{ascending:false}).limit(500))],
    ['teachers','teachers',q('teachers',x=>x.order('full_name'))], ['guardian_links','guardian_links',q('guardian_links',x=>x)], ['notifications','notifications',q('notifications',x=>x.gte('date',addDays(today,-30)).limit(5000))], ['daily_reports','daily_reports',q('daily_reports',x=>x.gte('date',addDays(today,-60)).order('date',{ascending:false}))], ['policies','policies',q('policies',x=>x.order('created_at'))], ['policy_acceptances','policy_acceptances',q('policy_acceptances',x=>x.limit(50000))], ['profile_change_requests','profile_change_requests',q('profile_change_requests',x=>x.order('created_at',{ascending:false}).limit(500))], ['questions','questions',q('questions',x=>x.neq('status','deleted').limit(20000))], ['orders','orders',q('orders',x=>x.order('created_at',{ascending:false}).limit(5000))], ['order_events','order_events',q('order_events',x=>x.order('at').limit(50000))], ['invoices','invoices',q('invoices',x=>x.order('created_at',{ascending:false}).limit(20000))], ['program_requests','program_requests',q('program_requests',x=>x.order('created_at').limit(5000))], ['absence_alerts','absence_alerts',q('absence_alerts',x=>x.limit(50000)),true], ['teacher_contacts','teacher_contacts',q('teacher_contacts',x=>x),true]];
}

export function newAdminCache(){ return { rows:{}, ver:{}, at:{}, day:null, arch:0 }; }

/* يجلب ما يلزم فقط ويعيد قائمة الجداول التي جُلبت (للاختبارات والقياس) */
export async function refreshAdminCache(sb, C, { today, now, check }){
  if(C.day!==today){ C.rows={}; C.ver={}; C.at={}; C.day=today; }   // نوافذ التواريخ تتبع اليوم
  if(now-C.arch>ADMIN_ARCHIVE_MS){ C.arch=now; await sb.rpc('archive_ended_cohorts'); }
  let rev=null;
  try{ const r=await sb.from('app_data_revision').select('tables').eq('id',1).single(); if(!r.error && r.data && r.data.tables) rev=r.data.tables; }catch(_){ rev=null; }   // تعذّر الرقم = جلب كامل
  const need=adminTableSpecs(sb, today).filter(([k,t])=>!(k in C.rows) || !rev ||
    (ADMIN_UNTRACKED.has(t) ? now-(C.at[k]||0)>ADMIN_UNTRACKED_MS : String(rev[t]??'')!==String(C.ver[k]??'')));
  const got=await Promise.all(need.map(([, , q])=>q()));
  need.forEach(([k,t,,soft],i)=>{ const r=got[i]; C.rows[k]=soft ? (r.error?[]:(r.data||[])) : check(r); C.ver[k]=rev?.[t]??''; C.at[k]=now; });
  return need.map(([k])=>k);
}
