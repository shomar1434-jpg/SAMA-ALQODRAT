-- الخطوة DO (طلب المالك 30 ديسمبر، بعد الفحص اليومي):
-- 1) admin_bundle: كل جداول لوحة الإدارة بنداء واحد بدل نحو 30 قراءة متزامنة كانت تصطف على الخادم (5–7 ثوانٍ عند الفتح).
--    SECURITY INVOKER: تُقرأ بصلاحيات المتصل وسياساته (RLS) نفسها التي تحكم القراءة المباشرة اليوم، فلا يرى أحد أكثر مما كان يرى.
--    الناتج قيمة واحدة (jsonb) فلا يقصّها حد الألف صف. الترتيب والتصفية كما في CloudStore.adminData (المفتاح فاصل عند التساوي كـallRows).
--    بنوك الأسئلة خارجه (تُحمَّل في صفحتها كما في الخطوة DL).
-- 2) سياسة منع صريحة (restrictive) لكل جدول داخلي عليه RLS بلا سياسة: لا تغيير في السلوك (الوصول عبر دوال الخادم وحدها)،
--    وحاجز يبقى حتى لو أُضيفت لاحقًا صلاحية عامة بالخطأ. واختبار test_999999zg يمنع أي جدول جديد بلا سياسة.

create or replace function public.admin_bundle(p_since date, p_recent date, p_reports date, p_skip text[] default '{}')
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare r jsonb;
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  select jsonb_build_object(
    'programs',                (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), '[]') from programs x),
    'packages',                (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from packages x),
    'trainees',                (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from trainees x),
    'cohorts',                 (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from cohorts x),
    'enrollments',             (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from enrollments x),
    'attendance',              (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from attendance x where x.att_date >= p_since),
    'settings',                (select to_jsonb(x) from settings x where x.id = 1),
    'certificates',            (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from certificates x),
    'partners',                (select coalesce(jsonb_agg(to_jsonb(x) order by x.sort_order, x.id), '[]') from partners x),
    'plans',                   (select coalesce(jsonb_agg(to_jsonb(x) order by x.sort, x.id), '[]') from plans x),
    'schedule_templates',      (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from schedule_templates x),
    'schedule_exceptions',     (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from schedule_exceptions x where x.date >= p_since),
    'subscriptions',           (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from subscriptions x),
    'sub_attendance',          (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from sub_attendance x where x.att_date >= p_since),
    'checkin_attempts',        (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from checkin_attempts x where x.date >= p_recent),
    'custom_requests',         (select coalesce(jsonb_agg(y.j order by y.created_at desc), '[]') from (select to_jsonb(x) j, x.created_at from custom_requests x order by x.created_at desc limit 500) y),
    'teachers',                (select coalesce(jsonb_agg(to_jsonb(x) order by x.full_name, x.id), '[]') from teachers x),
    'guardian_links',          (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from guardian_links x),
    'notifications',           (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from notifications x where x.date >= p_recent and not (x.kind = any(coalesce(p_skip, '{}')))),
    'daily_reports',           (select coalesce(jsonb_agg(to_jsonb(x) order by x.date desc, x.id), '[]') from daily_reports x where x.date >= p_reports),
    'policies',                (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), '[]') from policies x),
    'policy_acceptances',      (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from policy_acceptances x),
    'profile_change_requests', (select coalesce(jsonb_agg(y.j order by y.created_at desc), '[]') from (select to_jsonb(x) j, x.created_at from profile_change_requests x order by x.created_at desc limit 500) y),
    'orders',                  (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id), '[]') from orders x),
    'order_events',            (select coalesce(jsonb_agg(to_jsonb(x) order by x.at, x.id), '[]') from order_events x),
    'invoices',                (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id), '[]') from invoices x),
    'program_requests',        (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), '[]') from program_requests x),
    'absence_alerts',          (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from absence_alerts x),
    'teacher_contacts',        (select coalesce(jsonb_agg(to_jsonb(x) order by x.teacher_id), '[]') from teacher_contacts x)
  ) into r;
  return r;
end $$;
revoke all on function public.admin_bundle(date, date, date, text[]) from public, anon;
grant execute on function public.admin_bundle(date, date, date, text[]) to authenticated;

-- سياسة منع صريحة للجداول الداخلية (تُقرأ وتُكتب عبر دوال الخادم وحدها؛ صاحب الجدول ومفتاح الخدمة يتجاوزان RLS كما اليوم)
do $$
declare t text;
begin
  foreach t in array array['activation_attempts','admin_invites','app_migrations','backup_sub_dates_20261117','bootstrap_allow',
    'device_link_codes','expense_receipts','invoice_receipts','login_requests','op_log','plan_reviews','portal_passwords','reg_limits_log','yt_auth'] loop
    if to_regclass('public.' || t) is not null
       and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'internal_deny_all') then
      execute format('alter table public.%I enable row level security', t);
      execute format('create policy internal_deny_all on public.%I as restrictive for all to anon, authenticated using (false) with check (false)', t);
    end if;
  end loop;
end $$;
