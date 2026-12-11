-- الخطوة CR: سجل حضور البث، والحضور من البث للبرامج المرخّصة، وجدولة محاضرات الدفعات، وحدث attended
\set ON_ERROR_STOP on
do $$
declare v_adm uuid := gen_random_uuid(); v_prog uuid; v_prog2 uuid; v_coh uuid; v_coh2 uuid; v_te uuid; v_lec uuid; v_t1 uuid; v_t2 uuid; v_u1 uuid := gen_random_uuid(); v_u2 uuid := gen_random_uuid();
  d date := riyadh_now()::date; i int; r jsonb; ok boolean;
begin
  begin
    insert into teachers(full_name, phone, section, subjects) values ('مدرب البرنامج عن بعد', '0557773099', 'boys', '{}') returning id into v_te;
    select id into v_prog from programs where active and not exists (select 1 from cohorts where program_id = programs.id and archived_at is null) order by created_at limit 1;
    select id into v_prog2 from programs where active and id <> v_prog and not exists (select 1 from cohorts where program_id = programs.id and archived_at is null) order by created_at limit 1;
    update programs set elearning_licensed = true where id = v_prog;
    insert into cohorts(program_id, number, start_date, end_date, days, start_time, end_time, seats, teacher_id)
      values (v_prog, 77, d, d + 20, '{0,1,2,3,4,5,6}', '16:00', '17:00', 30, v_te) returning id into v_coh;
    insert into cohorts(program_id, number, start_date, end_date, days, start_time, end_time, seats, teacher_id)
      values (v_prog2, 77, d, d + 20, '{0,1,2,3,4,5,6}', '16:00', '17:00', 30, v_te) returning id into v_coh2;

    -- 1) الجدولة: محاضرة يومية لدفعة البرنامج المرخّص فقط، ولا تتكرر
    perform ensure_cohort_lectures(8);
    assert (select count(*) = 8 from lectures where cohort_id = v_coh and pkg_key like 'coh:%' and status = 'scheduled' and teacher_id = v_te and minutes = 60), 'ثماني محاضرات للدفعة المرخّصة';
    assert not exists (select 1 from lectures where cohort_id = v_coh2), 'لا محاضرات لغير المرخّص';
    perform ensure_cohort_lectures(8);
    assert (select count(*) = 8 from lectures where cohort_id = v_coh), 'لا تكرار';
    update cohorts set days = '{}' where id = v_coh; perform ensure_cohort_lectures(8);
    assert (select count(*) = 8 from lectures where cohort_id = v_coh and status = 'cancelled'), 'حذف أيام الدفعة يلغي محاضراتها غير المبدوءة';
    update cohorts set days = '{0,1,2,3,4,5,6}' where id = v_coh; perform ensure_cohort_lectures(8);
    assert (select count(*) = 8 from lectures where cohort_id = v_coh and status = 'scheduled'), 'إعادتها تعيد الجدولة';
    select id into v_lec from lectures where pkg_key = 'coh:' || v_coh || ':' || d;

    -- 2) متدربان مسجّلان، والبث بدأ
    insert into trainees(national_id, full_name, phone, gender, email, nationality, birth_date) values ('1888777661', 'حاضر علي محمد', '0557773001', 'ذكر', 'h@x.sa', 'السعودية', '2000-01-01') returning id into v_t1;
    insert into trainees(national_id, full_name, phone, gender) values ('1888777662', 'متقطع علي محمد', '0557773002', 'ذكر') returning id into v_t2;
    insert into enrollments(ref, cohort_id, program_id, trainee_id) values ('CR-1', v_coh, v_prog, v_t1), ('CR-2', v_coh, v_prog, v_t2);
    assert (select count(*) = 1 from xapi_outbox where trainee_id = v_t1 and verb = 'registered'), 'registered بعد تغيير التفرّد';
    update lectures set live_started_at = now() - interval '55 minutes' where id = v_lec;

    -- 3) نبضات متصلة 50 دقيقة للأول: فترة واحدة، ويُحتسب حاضرًا عند بلوغ حد الاجتياز الموحّد 75٪ (45 دقيقة؛ الخطوة CS)
    insert into live_presence(lecture_id, uid, trainee_id, name, seen_at) values (v_lec, v_u1, v_t1, 'حاضر', now() - interval '50 minutes');
    for i in 1..50 loop
      update live_presence set seen_at = now() - interval '50 minutes' + (i * interval '1 minute') where lecture_id = v_lec and uid = v_u1;
      if i = 40 then assert not exists (select 1 from attendance where trainee_id = v_t1), '40 دقيقة دون 75٪: لا حضور بعد'; end if;
    end loop;
    assert (select count(*) = 1 from live_attendance where lecture_id = v_lec and trainee_id = v_t1), 'فترة واحدة للنبضات المتصلة';
    assert live_attended_seconds(v_lec, v_t1) between 2990 and 3010, 'المدة 50 دقيقة';
    assert exists (select 1 from attendance where cohort_id = v_coh and trainee_id = v_t1 and att_date = d and not manual), 'حضور اليوم من البث';
    assert (select count(*) = 1 from xapi_outbox where trainee_id = v_t1 and verb = 'attended' and ctx_id = v_lec and status = 'preview'), 'attended في الطابور مرة واحدة';

    -- 4) الثاني: دخولان بينهما انقطاع، ومجموعه دون النسبة فلا يُحتسب
    insert into live_presence(lecture_id, uid, trainee_id, name, seen_at) values (v_lec, v_u2, v_t2, 'متقطع', now() - interval '30 minutes');
    update live_presence set seen_at = now() - interval '29 minutes' where lecture_id = v_lec and uid = v_u2;
    update live_presence set seen_at = now() - interval '10 minutes' where lecture_id = v_lec and uid = v_u2;
    update live_presence set seen_at = now() - interval '9 minutes' where lecture_id = v_lec and uid = v_u2;
    assert (select count(*) = 2 from live_attendance where lecture_id = v_lec and trainee_id = v_t2), 'الانقطاع يبدأ فترة جديدة';
    assert not exists (select 1 from attendance where trainee_id = v_t2), 'دون النسبة: لا حضور';

    -- 5) الكشف: للمدرب أو المسؤول وحدهما
    begin perform teacher_live_attendance(v_lec); ok := false; exception when others then ok := sqlerrm like '%غير مصرح%'; end;
    assert ok, 'الكشف ليس للزائر';
    insert into auth.users(id, email) values (v_adm, 'cr-admin@test'); insert into admins(user_id, role, name) values (v_adm, 'staff', 'موظف');
    perform set_config('app.uid', v_adm::text, true);
    r := teacher_live_attendance(v_lec);
    assert (r->>'min_pct')::int = (select cert_threshold from settings where id = 1), 'الكشف بالنسبة الموحّدة';
    assert (select count(*) = 2 from jsonb_array_elements(r->'rows')), 'الكشف بالمتوقَّعين';
    assert (select (x->>'segments')::int = 2 from jsonb_array_elements(r->'rows') x where x->>'trainee_id' = v_t2::text), 'عدد مرات الدخول';
    assert not exists (select 1 from jsonb_array_elements(r->'rows') x where x ? 'national_id' or x ? 'phone'), 'بلا هوية ولا جوال';
    r := admin_xapi_outbox(50);
    assert (select (x->'lecture'->>'seconds')::int between 2990 and 3010 and x->'object'->'instructor'->>'name' = 'مدرب البرنامج عن بعد'
              from jsonb_array_elements(r->'rows') x where x->>'verb' = 'attended' and x->'trainee'->>'national_id' = '1888777661'), 'سياق attended بالمدة والمدرب';
    perform set_config('app.uid', '', true);

    -- النسبة الموحّدة: مصدرها حد الاجتياز وحده (الخطوة CS)
    assert live_min_pct() = (select cert_threshold from settings where id = 1), 'نسبة البث = حد الاجتياز';
    assert not exists (select 1 from information_schema.columns where table_name = 'settings' and column_name = 'live_att_min_pct'), 'لا نسبة مستقلة للبث';
    assert not has_function_privilege('anon', 'live_min_pct()', 'execute'), 'live_min_pct داخلية';

    -- 6) الصلاحيات وRLS
    assert (select relrowsecurity from pg_class where relname = 'live_attendance'), 'RLS';
    assert not has_function_privilege('anon', 'live_credit(uuid,uuid)', 'execute') and not has_function_privilege('authenticated', 'ensure_cohort_lectures(int)', 'execute')
       and not has_function_privilege('anon', 'teacher_live_attendance(uuid)', 'execute') and has_function_privilege('authenticated', 'teacher_live_attendance(uuid)', 'execute'), 'الصلاحيات';
    raise exception 'CR_ROLLBACK';
  exception when others then
    if sqlerrm <> 'CR_ROLLBACK' then raise; end if;
  end;
end $$;
\echo 'PASS live attendance'
