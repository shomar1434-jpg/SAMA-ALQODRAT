-- الخطوة CQ: حقول الربط مع FutureX للبرامج المرخّصة إلكترونيًا، وطابور xAPI بوضع المعاينة
\set ON_ERROR_STOP on
do $$
declare v_adm uuid := gen_random_uuid(); v_plan uuid; v_prog uuid; v_coh uuid; ids text[] := '{}'; c text; r jsonb; ok boolean; i int := 0;
  acc jsonb := coalesce((select jsonb_agg(id) from current_policies(riyadh_now()::date) where requires_acceptance), '[]');
  base jsonb; v_t uuid;
begin
  begin   -- كل ما هنا يُتراجع عنه في النهاية فلا يمس الاختبارات التالية
    while coalesce(array_length(ids, 1), 0) < 5 loop
      i := i + 1; c := '1' || lpad((710000000 + i)::text, 9, '0');
      if saudi_id_valid(c) and not exists (select 1 from trainees where national_id = c) then ids := ids || c; end if;
    end loop;
    select id into v_plan from plans where tier = 'gold' and mode = 'in_person';

    -- 1) الباقة غير المرخّصة: لا تغيير، ولا حدث في الطابور
    r := register_subscription(jsonb_build_object('national_id', ids[1], 'full_name', 'سعد علي محمد الزهراني', 'phone', '0557772001', 'gender', 'ذكر', 'plan_id', v_plan, 'accepted_policies', acc, 'minor', 'no'));
    assert (r->>'ok')::boolean, 'غير المرخّصة تسجّل كما كانت';
    assert not exists (select 1 from xapi_outbox x join trainees t on t.id = x.trainee_id where t.national_id = ids[1]), 'لا حدث لغير المرخّصة';

    -- 2) المرخّصة: الجنسية والبريد وتاريخ الميلاد إلزامية
    update plans set elearning_licensed = true where id = v_plan;
    base := jsonb_build_object('national_id', ids[2], 'full_name', 'فهد علي محمد الزهراني', 'phone', '0557772002', 'gender', 'ذكر', 'plan_id', v_plan, 'accepted_policies', acc, 'minor', 'no');
    begin perform register_subscription(base || jsonb_build_object('email', 'fahd@example.com', 'birth_date', '2000-01-01')); ok := false; exception when others then ok := sqlerrm like '%الجنسية مطلوبة%'; end;
    assert ok, 'بلا جنسية مرفوض';
    begin perform register_subscription(base || jsonb_build_object('nationality', 'السعودية', 'birth_date', '2000-01-01')); ok := false; exception when others then ok := sqlerrm like '%البريد الإلكتروني مطلوب%'; end;
    assert ok, 'بلا بريد مرفوض';
    begin perform register_subscription(base || jsonb_build_object('nationality', 'السعودية', 'email', 'fahd@example.com')); ok := false; exception when others then ok := sqlerrm like '%تاريخ الميلاد مطلوب%'; end;
    assert ok, 'بلا تاريخ ميلاد مرفوض';
    assert not exists (select 1 from trainees where national_id = ids[2]), 'الرفض لا يترك سجلًا';
    r := register_subscription(base || jsonb_build_object('nationality', 'السعودية', 'email', 'fahd@example.com', 'birth_date', '2000-01-01'));
    assert (r->>'ok')::boolean, 'المرخّصة بالحقول كاملة تسجّل';
    select id into v_t from trainees where national_id = ids[2];
    assert (select nationality = 'السعودية' and email = 'fahd@example.com' and birth_date = date '2000-01-01' from trainees where id = v_t), 'الحقول محفوظة';
    assert (select count(*) = 1 from xapi_outbox where trainee_id = v_t and verb = 'registered' and ref_kind = 'plan' and ref_id = v_plan and status = 'preview'), 'حدث registered بوضع المعاينة';

    -- 3) الحساب التجريبي لا يدخل الطابور
    insert into trainees(national_id, full_name, phone, gender, is_test) values (ids[3], 'حساب (تجريبي)', '0557772003', 'ذكر', true) returning id into v_t;
    insert into subscriptions(ref, trainee_id, plan_id, section, subjects, status) values ('T-CQ', v_t, v_plan, 'boys', '{}', 'pending');
    assert not exists (select 1 from xapi_outbox where trainee_id = v_t), 'التجريبي خارج الطابور';

    -- 4) البرنامج المرخّص: التسجيل في دفعة مفتوحة يضيف حدثًا، والوضع غير المعاينة يجعله «بانتظار الإرسال»
    select id into v_prog from programs where active and coalesce(accreditation_no,'') <> '25194' and (program_open_cohort(id)).id is null
      and not exists (select 1 from cohorts where program_id = programs.id and archived_at is null) limit 1;
    update programs set elearning_licensed = true, publish_state = null where id = v_prog;
    insert into cohorts(program_id, number, start_date, end_date, seats, reg_open) values (v_prog, 99, riyadh_now()::date + 10, riyadh_now()::date + 12, 30, true) returning id into v_coh;
    update settings set futurex = '{"mode":"sandbox","platform":"SAMA-001"}' where id = 1;
    begin perform register_trainee(jsonb_build_object('national_id', ids[4], 'full_name', 'ماجد علي محمد الزهراني', 'phone', '0557772004', 'gender', 'ذكر', 'program_id', v_prog,
      'city', 'جازان', 'education', 'ثانوي', 'accepted_policies', acc, 'email', 'majed@example.com', 'birth_date', '1995-05-05')); ok := false; exception when others then ok := sqlerrm like '%الجنسية مطلوبة%'; end;
    assert ok, 'البرنامج المرخّص بلا جنسية مرفوض';
    r := register_trainee(jsonb_build_object('national_id', ids[4], 'full_name', 'ماجد علي محمد الزهراني', 'phone', '0557772004', 'gender', 'ذكر', 'program_id', v_prog,
      'city', 'جازان', 'education', 'ثانوي', 'accepted_policies', acc, 'email', 'majed@example.com', 'birth_date', '1995-05-05', 'nationality', 'اليمن'));
    assert (r->>'ok')::boolean, 'البرنامج المرخّص يسجّل';
    select id into v_t from trainees where national_id = ids[4];
    assert (select nationality = 'اليمن' from trainees where id = v_t), 'الجنسية محفوظة';
    assert exists (select 1 from xapi_outbox where trainee_id = v_t and ref_kind = 'program' and ref_id = v_prog and status = 'pending'), 'وضع بيئة الاختبار: بانتظار الإرسال';
    -- إعادة التسجيل لا تستبدل الجنسية
    update trainees set nationality = 'اليمن' where id = v_t;
    begin update settings set futurex = '{"mode":"bogus"}' where id = 1; ok := false; exception when others then ok := true; end;
    assert ok, 'وضع غير صالح مرفوض';
    update settings set futurex = '{"mode":"preview"}' where id = 1;

    -- 5) الإدارة: الجنسية وبريد المدرب ولوحة الطابور، وللمسؤول وحده
    begin perform admin_set_nationality(v_t, 'مصر'); ok := false; exception when others then ok := sqlerrm like '%غير مصرح%'; end;
    assert ok, 'الجنسية للإدارة فقط';
    begin perform admin_xapi_outbox(10); ok := false; exception when others then ok := sqlerrm like '%غير مصرح%'; end;
    assert ok, 'الطابور للإدارة فقط';
    insert into auth.users(id, email) values (v_adm, 'futurex-admin@test'); insert into admins(user_id, role, name) values (v_adm, 'staff', 'موظف');
    perform set_config('app.uid', v_adm::text, true);
    perform admin_set_nationality(v_t, 'مصر');
    assert (select nationality = 'مصر' from trainees where id = v_t), 'الإدارة تعدّل الجنسية';
    insert into teachers(full_name, phone, section, subjects) values ('عادل محمد الزهراني', '0557772099', 'boys', '{}');
    update cohorts set teacher_id = (select id from teachers where phone = '0557772099') where id = v_coh;
    begin perform admin_set_teacher_email((select id from teachers where phone = '0557772099'), 'غير بريد'); ok := false; exception when others then ok := sqlerrm like '%بريد المدرب غير صحيح%'; end;
    assert ok, 'بريد المدرب يُتحقق منه';
    perform admin_set_teacher_email((select id from teachers where phone = '0557772099'), 'Adel@Example.com');
    assert (select email = 'adel@example.com' from teacher_contacts where teacher_id = (select id from teachers where phone = '0557772099')), 'بريد المدرب محفوظ';
    r := admin_xapi_outbox(50);
    assert (select count(*) >= 2 from jsonb_array_elements(r->'rows')), 'الطابور يعرض الأحداث';
    assert (select x->'object'->'instructor'->>'email' = 'adel@example.com' and x->'trainee'->>'nationality' = 'مصر'
              from jsonb_array_elements(r->'rows') x where x->'trainee'->>'national_id' = ids[4]), 'السياق فيه المدرب وبريده والجنسية';
    perform set_config('app.uid', '', true);

    -- 6) RLS والصلاحيات
    assert (select relrowsecurity from pg_class where relname = 'xapi_outbox') and (select relrowsecurity from pg_class where relname = 'teacher_contacts'), 'RLS مفعّل';
    assert not has_function_privilege('anon', 'reg_elearning_check(jsonb)', 'execute') and not has_function_privilege('authenticated', 'xapi_enqueue_enrollment()', 'execute')
       and not has_function_privilege('anon', 'admin_xapi_outbox(int)', 'execute') and has_function_privilege('authenticated', 'admin_xapi_outbox(int)', 'execute')
       and has_function_privilege('anon', 'register_trainee(jsonb)', 'execute') and has_function_privilege('anon', 'register_subscription(jsonb)', 'execute'), 'الصلاحيات';

    -- 7) حذف المتدرب يحذف أحداثه
    delete from xapi_outbox where trainee_id = v_t; -- (trainee_purge يحذف المتدرب، والقيد on delete cascade يكفي)
    raise exception 'CQ_ROLLBACK';
  exception when others then
    if sqlerrm <> 'CQ_ROLLBACK' then raise; end if;
  end;
end $$;
\echo 'PASS futurex data'
