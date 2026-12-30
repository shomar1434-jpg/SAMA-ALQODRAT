-- الخطوة DO: جداول لوحة الإدارة بنداء واحد، وسياسة منع صريحة لكل جدول داخلي
\set ON_ERROR_STOP on
do $$
declare v_a uuid := gen_random_uuid(); v_b uuid := gen_random_uuid(); v_t uuid; r jsonb; ok boolean; bad text;
  keys text[] := array['programs','packages','trainees','cohorts','enrollments','attendance','settings','certificates','partners','plans',
    'schedule_templates','schedule_exceptions','subscriptions','sub_attendance','checkin_attempts','custom_requests','teachers','guardian_links',
    'notifications','daily_reports','policies','policy_acceptances','profile_change_requests','orders','order_events','invoices',
    'program_requests','absence_alerts','teacher_contacts'];
begin
  insert into auth.users(id, email) values (v_a, 'bundle-staff@test'), (v_b, 'bundle-none@test');
  insert into admins(user_id, role, name) values (v_a, 'staff', 'مسؤول');
  insert into trainees(national_id, full_name, phone, gender) values ('1999999948', 'سلمان علي محمد الزهراني', '0557779948', 'ذكر') returning id into v_t;
  insert into notifications(trainee_id, sender, "to", kind, text, date) values
    (v_t, 'النظام', 'student', 'session_soon', 'آلي', riyadh_now()::date), (v_t, 'الإدارة', 'student', 'general', 'إداري', riyadh_now()::date),
    (v_t, 'الإدارة', 'student', 'general', 'قديم', riyadh_now()::date - 90);

  perform set_config('app.uid', v_a::text, true);
  r := admin_bundle(riyadh_now()::date - 400, riyadh_now()::date - 30, riyadh_now()::date - 60, array['session_soon','live_on']);
  select string_agg(k, ' ') into bad from unnest(keys) k where not r ? k; assert bad is null, 'مفاتيح ناقصة: ' || bad;
  assert (select count(*) from jsonb_object_keys(r)) = array_length(keys, 1), 'لا مفاتيح زائدة';
  assert jsonb_typeof(r->'settings') = 'object' and (r->'settings'->>'id')::int = 1, 'الإعدادات صف واحد';
  assert jsonb_array_length(r->'programs') = (select count(*) from programs) and jsonb_array_length(r->'plans') = (select count(*) from plans), 'كل الصفوف';
  assert exists (select 1 from jsonb_array_elements(r->'trainees') e where e->>'id' = v_t::text), 'المتدرب موجود';
  assert exists (select 1 from jsonb_array_elements(r->'notifications') e where e->>'text' = 'إداري')
     and not exists (select 1 from jsonb_array_elements(r->'notifications') e where e->>'text' in ('آلي', 'قديم')), 'الإشعارات الآلية والقديمة لا تُحمَّل';
  assert (select array_agg(e->>'created_at' order by o) = array_agg(e->>'created_at' order by e->>'created_at')
          from jsonb_array_elements(r->'programs') with ordinality t(e, o)), 'البرامج مرتبة بتاريخ الإنشاء';

  -- غير المسؤول مرفوض، وحساب الفوترة يقرأ من finance_data وحدها
  perform set_config('app.uid', v_b::text, true);
  begin perform admin_bundle(current_date, current_date, current_date); ok := false; exception when others then ok := sqlerrm like '%غير مصرح%'; end;
  assert ok, 'غير المسؤول مرفوض';
  perform set_config('app.uid', '', true);

  -- تُقرأ بصلاحيات المتصل (RLS نفسها)، ومتاحة للداخل وحده
  assert not (select prosecdef from pg_proc where oid = 'admin_bundle(date,date,date,text[])'::regprocedure), 'SECURITY INVOKER';
  assert not has_function_privilege('anon', 'admin_bundle(date,date,date,text[])', 'execute')
     and has_function_privilege('authenticated', 'admin_bundle(date,date,date,text[])', 'execute'), 'الصلاحيات';

  -- لا جدول عليه RLS بلا أي سياسة (الداخلي يأخذ سياسة منع صريحة internal_deny_all)
  select string_agg(c.relname, ' ') into bad from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relrowsecurity
    and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname);
  assert bad is null, 'جداول بلا سياسة (أضف internal_deny_all): ' || bad;
  assert (select permissive = 'RESTRICTIVE' and qual = 'false' from pg_policies where tablename = 'op_log' and policyname = 'internal_deny_all'), 'سياسة المنع مقيِّدة';
end $$;
\echo 'PASS admin bundle'
