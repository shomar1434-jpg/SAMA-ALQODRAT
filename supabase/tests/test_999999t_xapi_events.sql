-- الخطوة CT: أحداث watched وattempted وcompleted للمرخّص إلكترونيًا، ولا أثر على غير المرخّص ولا على التجريبي
\set ON_ERROR_STOP on
do $$
declare v_adm uuid := gen_random_uuid(); v_prog uuid; v_coh uuid; v_te uuid; v_lec uuid; v_t1 uuid; v_t2 uuid; v_t3 uuid; v_enr uuid; v_pl uuid; v_a uuid; v_s uuid; v_s3 uuid;
  d date := riyadh_now()::date; r jsonb; ok boolean;
begin
  begin
    insert into teachers(full_name, phone, section, subjects) values ('مدرب الأحداث', '0557774099', 'boys', '{كمي}') returning id into v_te;
    select id into v_prog from programs where active and not exists (select 1 from cohorts where program_id = programs.id and archived_at is null) order by created_at limit 1;
    insert into cohorts(program_id, number, start_date, end_date, days, start_time, end_time, seats, teacher_id)
      values (v_prog, 88, d - 5, d + 20, '{0,1,2,3,4,5,6}', '16:00', '17:00', 30, v_te) returning id into v_coh;
    insert into trainees(national_id, full_name, phone, gender, email, nationality, birth_date) values ('1888777771', 'مشاهد علي محمد', '0557774001', 'ذكر', 'w@x.sa', 'السعودية', '2000-01-01') returning id into v_t1;
    insert into trainees(national_id, full_name, phone, gender) values ('1888777772', 'خارج النطاق علي', '0557774002', 'ذكر') returning id into v_t2;
    insert into trainees(national_id, full_name, phone, gender, is_test) values ('1888777773', 'تجريبي علي محمد', '0557774003', 'ذكر', true) returning id into v_t3;
    insert into enrollments(ref, cohort_id, program_id, trainee_id) values ('CT-1', v_coh, v_prog, v_t1) returning id into v_enr;
    insert into lectures(teacher_id, section, cohort_id, title, starts_at, minutes, youtube_id, recording, status, live_started_at, live_ended_at)
      values (v_te, 'all', v_coh, 'محاضرة مسجلة', now() - interval '3 hours', 60, '', true, 'ended', now() - interval '3 hours', now() - interval '2 hours') returning id into v_lec;
    insert into lecture_parts(lecture_id, idx, path, seconds, bytes) values (v_lec, 0, v_lec::text || '/0.webm', 600, 10), (v_lec, 1, v_lec::text || '/1.webm', 600, 10);

    -- 1) غير مرخّص بعد: المشاهدة تُحفظ ولا حدث
    ok := false; begin perform student_watch_progress(v_lec, 50); exception when others then ok := sqlerrm like '%غير مصرح%'; end;
    assert ok, 'بلا جلسة: مرفوض';
    perform set_config('app.phone', '0557774002', true);
    ok := false; begin perform student_watch_progress(v_lec, 50); exception when others then ok := sqlerrm like '%غير مصرح%'; end;
    assert ok, 'خارج النطاق: مرفوض';
    perform set_config('app.phone', '0557774001', true);
    r := student_watch_progress(v_lec, 5000);
    assert (r->>'seconds')::int = 90 and (r->>'total')::int = 1200, 'أول تحديث لا يتجاوز 90 ثانية (مكافحة القفز)';
    update recording_views set updated_at = now() - interval '25 minutes' where lecture_id = v_lec;
    r := student_watch_progress(v_lec, 1150);
    assert (r->>'seconds')::int = 1150 and (r->>'watched')::boolean, '1150 من 1200 ≥ 90٪';
    assert not exists (select 1 from xapi_outbox where verb = 'watched'), 'غير المرخّص: لا watched';
    r := student_watch_progress(v_lec, 100);
    assert (r->>'seconds')::int = 1150, 'لا ينقص المحفوظ';

    -- 2) مرخّص: watched عند 90٪ مرة واحدة
    update programs set elearning_licensed = true where id = v_prog;
    delete from recording_views where lecture_id = v_lec;
    r := student_watch_progress(v_lec, 60);
    assert not exists (select 1 from xapi_outbox where verb = 'watched'), 'دون 90٪: لا حدث';
    update recording_views set updated_at = now() - interval '25 minutes' where lecture_id = v_lec;
    r := student_watch_progress(v_lec, 1100);
    assert (r->>'seconds')::int = 1100 and (select count(*) = 1 from xapi_outbox where verb = 'watched' and trainee_id = v_t1 and ctx_id = v_lec and ref_kind = 'program' and status = 'preview'), 'watched في الطابور';
    update recording_views set updated_at = now() - interval '5 minutes' where lecture_id = v_lec;
    perform student_watch_progress(v_lec, 1200);
    assert (select count(*) = 1 from xapi_outbox where verb = 'watched'), 'مرة واحدة';
    perform set_config('app.phone', '', true);

    -- 3) completed: الإفادة في دفعة مرخّصة، والملغاة لا
    insert into certificates(serial, enrollment_id, cohort_id, program_id, trainee_id, rate) values ('CT-CERT-1', v_enr, v_coh, v_prog, v_t1, 80);
    assert (select count(*) = 1 from xapi_outbox where verb = 'completed' and trainee_id = v_t1 and ctx_id = v_enr), 'completed عند إصدار الإفادة';

    -- 4) attempted: اختبار مصحَّح في باقة مرخّصة للمقرر، والتجريبي لا
    select id into v_pl from plans where mode = 'in_person' limit 1;
    update plans set elearning_licensed = true where id = v_pl;
    insert into subscriptions(ref, trainee_id, plan_id, section, subjects, status) values ('SQ-CT1', v_t1, v_pl, 'boys', '{كمي}', 'active'), ('SQ-CT3', v_t3, v_pl, 'boys', '{كمي}', 'active');
    delete from xapi_outbox where verb = 'registered';
    insert into assignments(teacher_id, section, subject, title, publish_date, due_date, kind, quiz) values (v_te, 'boys', 'كمي', 'اختبار الوحدة', d, d + 2, 'quiz', '[]'::jsonb) returning id into v_a;
    insert into submissions(assignment_id, trainee_id, status) values (v_a, v_t1, 'draft') returning id into v_s;
    insert into submissions(assignment_id, trainee_id, status) values (v_a, v_t3, 'draft') returning id into v_s3;
    assert not exists (select 1 from xapi_outbox where verb = 'attempted'), 'المسودة لا تُعد محاولة';
    update submissions set status = 'graded', score = 8, submitted_at = now(), started_at = now() - interval '10 minutes' where id in (v_s, v_s3);
    assert (select count(*) = 1 from xapi_outbox where verb = 'attempted' and trainee_id = v_t1 and ctx_id = v_s and ref_kind = 'plan'), 'attempted للمرخّص';
    assert not exists (select 1 from xapi_outbox where verb = 'attempted' and trainee_id = v_t3), 'التجريبي مستبعد';
    update submissions set score = 9 where id = v_s;
    assert (select count(*) = 1 from xapi_outbox where verb = 'attempted'), 'مرة واحدة لكل تسليم';

    -- 5) الكشف والسياق للإدارة
    insert into auth.users(id, email) values (v_adm, 'ct-admin@test'); insert into admins(user_id, role, name) values (v_adm, 'staff', 'موظف');
    perform set_config('app.uid', v_adm::text, true);
    r := teacher_live_attendance(v_lec);
    assert (r->'lecture'->>'rec_total')::int = 1200 and (select (x->>'watched')::int = 1200 from jsonb_array_elements(r->'rows') x where x->>'trainee_id' = v_t1::text), 'الكشف بما شوهد';
    r := admin_xapi_outbox(50);
    assert (select (x->'lecture'->>'seconds')::int = 1200 and (x->'lecture'->>'total')::int = 1200 from jsonb_array_elements(r->'rows') x where x->>'verb' = 'watched'), 'سياق watched';
    assert (select (x->'result'->>'score')::numeric = 8 and x->'result'->>'title' = 'اختبار الوحدة' and x->'object'->'instructor'->>'name' = 'مدرب الأحداث'
              from jsonb_array_elements(r->'rows') x where x->>'verb' = 'attempted'), 'سياق attempted بدرجة المحاولة وقت التصحيح والمدرب';
    assert (select (x->'completion'->>'rate')::int = 80 from jsonb_array_elements(r->'rows') x where x->>'verb' = 'completed'), 'سياق completed';
    perform set_config('app.uid', '', true);

    -- 6) الصلاحيات وRLS
    assert (select relrowsecurity from pg_class where relname = 'recording_views'), 'RLS';
    assert not has_function_privilege('anon', 'student_watch_progress(uuid,int)', 'execute') and has_function_privilege('authenticated', 'student_watch_progress(uuid,int)', 'execute')
       and not has_function_privilege('authenticated', 'xapi_lecture_ref(uuid,uuid)', 'execute') and not has_function_privilege('authenticated', 'xapi_enqueue_attempt()', 'execute'), 'الصلاحيات';
    raise exception 'CT_ROLLBACK';
  exception when others then
    if sqlerrm <> 'CT_ROLLBACK' then raise; end if;
  end;
end $$;
\echo 'PASS xapi events'
