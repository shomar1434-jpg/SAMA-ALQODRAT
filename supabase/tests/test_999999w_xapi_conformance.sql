-- الخطوة CX: مطابقة الطابور لدليل الربط الرسمي وقائمة التحقق — البدء، إتمام الدرس والوحدة، التقدم المتزايد،
-- كل محاولة بعبارة، الإفادة برابط عام، تقييم البرنامج، والصلاحيات
\set ON_ERROR_STOP on
do $$
declare v_adm uuid := gen_random_uuid(); v_prog uuid; v_coh uuid; v_te uuid; v_t1 uuid; v_t2 uuid; v_enr uuid; v_pl uuid; v_u uuid; v_i1 uuid; v_i2 uuid;
  v_a uuid; v_s uuid; v_ce uuid; v_tok text; d date := riyadh_now()::date; r jsonb; ok boolean; k text; v_reg timestamptz; v_ini timestamptz;
begin
  begin
    insert into teachers(full_name, phone, section, subjects) values ('مدرب المطابقة', '0557773099', 'boys', '{كمي}') returning id into v_te;
    insert into teacher_contacts(teacher_id, email) values (v_te, 'coach@x.sa') on conflict do nothing;
    select id into v_prog from programs where active and not exists (select 1 from cohorts where program_id = programs.id and archived_at is null) order by created_at limit 1;
    update programs set elearning_licensed = true where id = v_prog;
    insert into cohorts(program_id, number, start_date, end_date, days, start_time, end_time, seats, teacher_id)
      values (v_prog, 77, d - 5, d + 20, '{0,1,2,3,4,5,6}', '16:00', '17:00', 30, v_te) returning id into v_coh;
    k := 'c:' || v_coh;
    insert into trainees(national_id, full_name, phone, gender, email, nationality, birth_date) values ('1888777551', 'مطابق علي محمد صالح', '0557773001', 'ذكر', 'm@x.sa', 'السعودية', '2000-01-01') returning id into v_t1;
    insert into trainees(national_id, full_name, phone, gender) values ('1888777552', 'آخر علي', '0557773002', 'ذكر') returning id into v_t2;
    insert into enrollments(ref, cohort_id, program_id, trainee_id, created_at) values ('CX-1', v_coh, v_prog, v_t1, now() - interval '1 day') returning id into v_enr;
    assert (select count(*) = 1 from xapi_outbox where verb = 'registered' and trainee_id = v_t1), 'registered عند التسجيل';
    assert not exists (select 1 from xapi_outbox where verb = 'initialized' and trainee_id = v_t1), 'لا initialized قبل أي نشاط';

    -- 1) المحتوى: درسان في وحدة منشورة
    perform set_config('app.phone', '0557773099', true);
    v_u := (teacher_save_unit(jsonb_build_object('course_key', k, 'title', 'الوحدة الأولى', 'published', true))->>'id')::uuid;
    v_i1 := (teacher_save_item(jsonb_build_object('unit_id', v_u, 'kind', 'text', 'title', 'الدرس الأول', 'body', 'نص')) ->>'id')::uuid;
    v_i2 := (teacher_save_item(jsonb_build_object('unit_id', v_u, 'kind', 'text', 'title', 'الدرس الثاني', 'body', 'نص')) ->>'id')::uuid;
    perform set_config('app.phone', '0557773001', true);
    perform student_content_done(v_i1, true);
    assert (select count(*) = 1 from xapi_outbox where verb = 'completed' and detail->>'scope' = 'lesson' and ctx_id = v_i1), 'إتمام الدرس الأول';
    select occurred_at into v_reg from xapi_outbox where verb = 'registered' and trainee_id = v_t1;
    select occurred_at into v_ini from xapi_outbox where verb = 'initialized' and trainee_id = v_t1;
    assert v_ini is not null and v_ini > v_reg, 'initialized بعد التسجيل وليس معه';
    assert (select count(*) = 1 and max((detail->>'scaled')::numeric) = 0.5 from xapi_outbox where verb = 'progressed' and trainee_id = v_t1), 'تقدم 50٪';
    assert not exists (select 1 from xapi_outbox where verb = 'completed' and detail->>'scope' = 'module'), 'الوحدة لم تكتمل';
    perform student_content_done(v_i2, true);
    assert (select count(*) = 1 from xapi_outbox where verb = 'completed' and detail->>'scope' = 'module' and ctx_id = v_u), 'إتمام الوحدة';
    assert (select count(*) = 2 and max((detail->>'scaled')::numeric) = 1 from xapi_outbox where verb = 'progressed' and trainee_id = v_t1), 'تقدم 100٪';
    perform student_content_done(v_i2, false); perform student_content_done(v_i2, true);
    assert (select count(*) = 2 from xapi_outbox where verb = 'progressed' and trainee_id = v_t1), 'لا تقدم مكرر ولا متناقص';
    assert (select count(*) = 1 from xapi_outbox where verb = 'initialized' and trainee_id = v_t1), 'initialized مرة واحدة';

    -- 2) الإفادة: رمز عام، completed ثم earned
    insert into certificates(serial, enrollment_id, cohort_id, program_id, trainee_id, rate) values ('CX-CERT-1', v_enr, v_coh, v_prog, v_t1, 90) returning id, public_token into v_ce, v_tok;
    assert length(v_tok) = 40, 'رمز عام بطول 40';
    assert (select count(*) = 1 from xapi_outbox where verb = 'completed' and coalesce(detail->>'scope', 'course') = 'course' and ctx_id = v_enr), 'completed للمقرر';
    assert (select count(*) = 1 from xapi_outbox where verb = 'earned' and ctx_id = v_ce), 'earned لنسخة الإفادة';
    perform set_config('app.phone', '', true);
    r := public_certificate(v_tok);
    assert r->>'serial' = 'CX-CERT-1' and r->>'name_masked' = 'مطابق ••• صالح' and r ? 'program', 'صفحة الإفادة العامة باسم مقنّع';
    assert public_certificate('x') is null and public_certificate(repeat('0', 40)) is null, 'رمز خاطئ: لا شيء';
    update certificates set revoked = true where id = v_ce;
    assert public_certificate(v_tok) is null, 'الملغاة لا تظهر';
    update certificates set revoked = false where id = v_ce;

    -- 3) المحاولات: كل محاولة بعبارة ورقمها ودرجتها وقتها
    select id into v_pl from plans where mode = 'in_person' limit 1;
    update plans set elearning_licensed = true where id = v_pl;
    insert into subscriptions(ref, trainee_id, plan_id, section, subjects, status, start_date) values ('SQ-CX1', v_t1, v_pl, 'boys', '{كمي}', 'active', d - 3);
    insert into assignments(teacher_id, section, subject, title, publish_date, due_date, kind, quiz, max_score, max_attempts)
      values (v_te, 'boys', 'كمي', 'اختبار المطابقة', d, d + 2, 'quiz', '[{"id":"q1","stem":"1+1","options":["1","2"],"answer":1}]'::jsonb, 10, 3) returning id into v_a;
    insert into submissions(assignment_id, trainee_id, status, attempt_no, started_at) values (v_a, v_t1, 'draft', 1, now() - interval '5 minutes') returning id into v_s;
    update submissions set status = 'graded', score = 3, submitted_at = now() where id = v_s;
    update submissions set status = 'draft', attempt_no = 2, best_score = 3, score = null where id = v_s;
    update submissions set status = 'graded', score = 8, submitted_at = now() where id = v_s;
    assert (select count(*) = 2 from xapi_outbox where verb = 'attempted' and ctx_id = v_s), 'محاولتان بعبارتين';
    assert (select (detail->>'score')::numeric = 3 from xapi_outbox where verb = 'attempted' and ctx_id = v_s and seq = 1)
       and (select (detail->>'score')::numeric = 8 from xapi_outbox where verb = 'attempted' and ctx_id = v_s and seq = 2), 'درجة كل محاولة';
    assert (select count(*) = 1 from xapi_outbox where verb = 'registered' and ref_kind = 'plan' and trainee_id = v_t1), 'تسجيل الباقة مرة واحدة';

    -- 4) تقييم البرنامج: بعد الإتمام، مرة واحدة
    perform set_config('app.phone', '0557773002', true);
    ok := false; begin perform student_rate_program(jsonb_build_object('trainee_id', v_t1, 'ref_kind', 'program', 'ref_id', v_prog, 'stars', 5, 'review', 'ممتاز')); exception when others then ok := sqlerrm like '%غير مصرح%'; end;
    assert ok, 'لا يقيّم عن غيره';
    perform set_config('app.phone', '0557773001', true);
    ok := false; begin perform student_rate_program(jsonb_build_object('trainee_id', v_t1, 'ref_kind', 'plan', 'ref_id', v_pl, 'stars', 4, 'review', 'جيد')); exception when others then ok := sqlerrm like '%بعد إتمام%'; end;
    assert ok, 'الباقة القائمة لا تُقيَّم';
    ok := false; begin perform student_rate_program(jsonb_build_object('trainee_id', v_t1, 'ref_kind', 'program', 'ref_id', v_prog, 'stars', 9, 'review', 'ممتاز')); exception when others then ok := sqlerrm like '%من 1 إلى 5%'; end;
    assert ok, 'الدرجة من 1 إلى 5';
    r := portal_data('student');
    assert (select count(*) = 1 from jsonb_array_elements(r->'rating_due') x where x->>'ref_id' = v_prog::text), 'البرنامج المتمم مستحق للتقييم';
    perform student_rate_program(jsonb_build_object('trainee_id', v_t1, 'ref_kind', 'program', 'ref_id', v_prog, 'stars', 4, 'review', 'برنامج مفيد ومنظم'));
    assert (select count(*) = 1 and max((detail->>'stars')::int) = 4 from xapi_outbox where verb = 'rated' and trainee_id = v_t1), 'rated في الطابور';
    ok := false; begin perform student_rate_program(jsonb_build_object('trainee_id', v_t1, 'ref_kind', 'program', 'ref_id', v_prog, 'stars', 5, 'review', 'مرة ثانية')); exception when others then ok := sqlerrm like '%مرة واحدة%'; end;
    assert ok, 'تقييم واحد';
    r := portal_data('student');
    assert jsonb_array_length(r->'rating_due') = 0 and jsonb_array_length(r->'program_ratings') = 1, 'التقييم في البوابة';

    -- 5) السياق للإدارة
    perform set_config('app.phone', '', true);
    insert into auth.users(id, email) values (v_adm, 'cx-admin@test'); insert into admins(user_id, role, name) values (v_adm, 'staff', 'موظف');
    perform set_config('app.uid', v_adm::text, true);
    r := admin_xapi_outbox(200);
    assert (select x->'certificate'->>'token' = v_tok from jsonb_array_elements(r->'rows') x where x->>'verb' = 'earned'), 'سياق earned بالرمز';
    assert (select (x->'result'->>'attempt_no')::int = 2 and (x->'result'->>'score')::numeric = 8 and x->'module'->>'key' = 'كمي' from jsonb_array_elements(r->'rows') x where x->>'verb' = 'attempted' and (x->>'seq')::int = 2), 'سياق المحاولة الثانية';
    assert (select x->'unit'->>'title' = 'الوحدة الأولى' from jsonb_array_elements(r->'rows') x where x->>'verb' = 'completed' and x->'detail'->>'scope' = 'module'), 'سياق إتمام الوحدة';
    assert (select x->'object'->'instructor'->>'email' = 'coach@x.sa' from jsonb_array_elements(r->'rows') x where x->>'verb' = 'initialized' and x->>'ref_kind' = 'program'), 'المدرب وبريده';
    assert (select jsonb_array_length(admin_program_ratings()) = 1), 'تقييمات البرامج للإدارة';
    perform set_config('app.uid', '', true);

    -- 6) الصلاحيات
    assert has_function_privilege('anon', 'public_certificate(text)', 'execute'), 'صفحة الإفادة عامة';
    assert not has_function_privilege('authenticated', 'xapi_send_batch(int)', 'execute') and not has_function_privilege('anon', 'xapi_send_batch(int)', 'execute')
       and not has_function_privilege('authenticated', 'xapi_mark(uuid,text,text,jsonb)', 'execute') and not has_function_privilege('authenticated', 'xapi_row(uuid)', 'execute'), 'طابور الإرسال لمفتاح الخدمة وحده';
    assert not has_function_privilege('anon', 'student_rate_program(jsonb)', 'execute') and has_function_privilege('authenticated', 'student_rate_program(jsonb)', 'execute'), 'التقييم للمسجّلين';
    assert (select relrowsecurity from pg_class where relname = 'program_ratings'), 'RLS';
    raise exception 'CX_ROLLBACK';
  exception when others then
    if sqlerrm <> 'CX_ROLLBACK' then raise; end if;
  end;
end $$;
\echo 'PASS xapi conformance'
