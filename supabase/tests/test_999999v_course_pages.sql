-- الخطوة CW: صفحات المقررات — المحتوى والإتمام والمنتدى والبلاغات وحدث experienced/commented، ونطاق كل دور
\set ON_ERROR_STOP on
do $$
declare v_adm uuid := gen_random_uuid(); v_te uuid; v_te2 uuid; v_t1 uuid; v_t2 uuid; v_t3 uuid; v_pl uuid; v_u uuid; v_u2 uuid; v_i uuid; v_i2 uuid; v_tp uuid; v_po uuid; v_rep uuid;
  v_prog uuid; v_coh uuid; d date := riyadh_now()::date; r jsonb; ok boolean; n int; k text := 'boys:كمي';
begin
  begin
    insert into teachers(full_name, phone, section, subjects) values ('مدرب المقرر', '0557775099', 'boys', '{كمي}') returning id into v_te;
    insert into teachers(full_name, phone, section, subjects) values ('مدربة أخرى', '0557775098', 'girls', '{كمي}') returning id into v_te2;
    insert into trainees(national_id, full_name, phone, gender, email, nationality, birth_date) values ('1888777781', 'متعلم علي محمد', '0557775001', 'ذكر', 'c@x.sa', 'السعودية', '2000-01-01') returning id into v_t1;
    insert into trainees(national_id, full_name, phone, gender) values ('1888777782', 'خارج النطاق علي', '0557775002', 'ذكر') returning id into v_t2;
    insert into trainees(national_id, full_name, phone, gender) values ('1888777783', 'زميل أحمد محمد', '0557775003', 'ذكر') returning id into v_t3;
    select id into v_pl from plans where mode = 'in_person' limit 1;
    insert into subscriptions(ref, trainee_id, plan_id, section, subjects, status) values ('SQ-CW1', v_t1, v_pl, 'boys', '{كمي}', 'active'), ('SQ-CW3', v_t3, v_pl, 'boys', '{كمي}', 'active'),
      ('SQ-CW2', v_t2, v_pl, 'boys', '{لفظي}', 'active');

    -- 1) المدرب: النطاق والتحقق
    ok := false; begin perform teacher_save_unit(jsonb_build_object('course_key', k, 'title', 'الوحدة الأولى')); exception when others then ok := sqlerrm like '%غير مصرح%'; end;
    assert ok, 'بلا جلسة مدرب: مرفوض';
    perform set_config('app.phone', '0557775098', true);
    ok := false; begin perform teacher_save_unit(jsonb_build_object('course_key', k, 'title', 'الوحدة الأولى')); exception when others then ok := sqlerrm like '%خارج نطاقك%'; end;
    assert ok, 'مدربة البنات لا تكتب في مقرر البنين';
    perform set_config('app.phone', '0557775099', true);
    ok := false; begin perform teacher_save_unit(jsonb_build_object('course_key', k, 'title', 'و')); exception when others then ok := sqlerrm like '%3 إلى 120%'; end;
    assert ok, 'العنوان القصير مرفوض';
    v_u := (teacher_save_unit(jsonb_build_object('course_key', k, 'title', 'الوحدة الأولى', 'published', false))->>'id')::uuid;
    v_i := (teacher_save_item(jsonb_build_object('unit_id', v_u, 'kind', 'text', 'title', 'مقدمة الوحدة', 'body', 'نص الدرس الأول')) ->>'id')::uuid;
    ok := false; begin perform teacher_save_item(jsonb_build_object('unit_id', v_u, 'kind', 'link', 'title', 'رابط مفيد', 'url', 'http://x.sa')); exception when others then ok := sqlerrm like '%https%'; end;
    assert ok, 'الرابط بلا https مرفوض';
    ok := false; begin perform teacher_save_item(jsonb_build_object('unit_id', v_u, 'kind', 'file', 'title', 'ملف خارجي', 'path', gen_random_uuid()::text || '/abcdefgh12.pdf')); exception when others then ok := sqlerrm like '%الملف غير صالح%'; end;
    assert ok, 'مسار ملف لوحدة ليست له مرفوض';
    v_i2 := (teacher_save_item(jsonb_build_object('unit_id', v_u, 'kind', 'file', 'title', 'ملخص PDF', 'path', v_u::text || '/abcdefgh12.pdf'))->>'id')::uuid;
    perform teacher_save_item(jsonb_build_object('unit_id', v_u, 'kind', 'video', 'title', 'شرح بالفيديو', 'url', 'https://youtu.be/abcdefghijk'));
    assert course_upload_ok(v_u::text || '/zzzzzzzz99.mp4') and not course_upload_ok(v_u::text || '/../x.mp4'), 'فحص مسار الرفع';
    assert not exists (select 1 from notifications where kind = 'content'), 'المسودة لا تُشعر';

    -- 2) المتدرب لا يرى المسودة، ويُشعر عند النشر مرة واحدة
    perform set_config('app.phone', '0557775001', true);
    r := portal_data('student');
    assert jsonb_array_length(r->'course_units') = 0 and jsonb_array_length(r->'course_items') = 0, 'المسودة مخفية عن المتدرب';
    ok := false; begin perform student_content_done(v_i, true); exception when others then ok := sqlerrm like '%غير مصرح%'; end;
    assert ok, 'لا إتمام لعنصر غير منشور';
    perform set_config('app.phone', '0557775099', true);
    perform teacher_save_unit(jsonb_build_object('id', v_u, 'title', 'الوحدة الأولى', 'published', true));
    assert (select count(*) = 2 from notifications where kind = 'content' and trainee_id in (v_t1, v_t3)) and not exists (select 1 from notifications where kind = 'content' and trainee_id = v_t2), 'إشعار متدربي المقرر فقط';
    n := (select count(*) from notifications where kind = 'content');
    perform teacher_save_unit(jsonb_build_object('id', v_u, 'title', 'الوحدة الأولى (محدّثة)', 'published', true));
    assert (select count(*) from notifications where kind = 'content') = n, 'لا يتكرر الإشعار';
    -- وحدة مجدولة: لا تظهر قبل يومها
    v_u2 := (teacher_save_unit(jsonb_build_object('course_key', k, 'title', 'الوحدة الثانية', 'published', true, 'release_on', d + 3))->>'id')::uuid;
    assert (select count(*) from notifications where kind = 'content') = n, 'المجدولة لا تُشعر قبل يومها';
    perform set_config('app.phone', '0557775001', true);
    r := portal_data('student');
    assert jsonb_array_length(r->'course_units') = 1 and jsonb_array_length(r->'course_items') = 3, 'المنشورة المتاحة فقط';
    assert course_object_ok(v_u::text || '/abcdefgh12.pdf') and not course_object_ok(v_u::text || '/nothere000.pdf'), 'قراءة ملف عنصر منشور فقط';
    perform set_config('app.phone', '0557775002', true);
    assert not course_object_ok(v_u::text || '/abcdefgh12.pdf'), 'خارج النطاق لا يقرأ الملف';
    r := portal_data('student');
    assert jsonb_array_length(r->'course_units') = 0, 'خارج النطاق لا يرى الوحدة';
    ok := false; begin perform student_content_done(v_i, true); exception when others then ok := sqlerrm like '%غير مصرح%'; end;
    assert ok, 'خارج النطاق لا يُتم';

    -- 3) الإتمام، وحذف الوحدة يُمنع بعده
    perform set_config('app.phone', '0557775001', true);
    perform student_content_done(v_i, true); perform student_content_done(v_i, true);
    assert (select count(*) = 1 from content_progress where trainee_id = v_t1), 'إتمام واحد';
    assert not exists (select 1 from xapi_outbox where verb = 'experienced'), 'غير المرخّص: لا experienced';
    perform set_config('app.phone', '0557775099', true);
    ok := false; begin perform teacher_delete_unit(v_u); exception when others then ok := sqlerrm like '%أخفِها%'; end;
    assert ok, 'لا حذف لوحدة أُتمّت عناصرها';
    ok := false; begin perform teacher_delete_item(v_i); exception when others then ok := sqlerrm like '%عدّله%'; end;
    assert ok, 'لا حذف لعنصر أُتمّ';
    perform teacher_delete_unit(v_u2);
    assert not exists (select 1 from course_units where id = v_u2), 'حذف وحدة بلا إتمام';
    r := portal_data('teacher');
    assert jsonb_array_length(r->'course_units') = 1 and jsonb_array_length(r->'content_progress') = 1, 'المدرب يرى وحداته والإتمام';
    perform teacher_reorder('item', array[v_i2, v_i]);
    assert (select position from course_items where id = v_i2) = 0, 'إعادة الترتيب';

    -- 4) المرخّص: experienced مرة واحدة
    update plans set elearning_licensed = true where id = v_pl; delete from xapi_outbox;
    perform set_config('app.phone', '0557775001', true);
    perform student_content_done(v_i2, true);
    assert (select count(*) = 1 from xapi_outbox where verb = 'experienced' and trainee_id = v_t1 and ctx_id = v_i2 and ref_kind = 'plan'), 'experienced للمرخّص';
    perform student_content_done(v_i2, false); perform student_content_done(v_i2, true);
    assert (select count(*) = 1 from xapi_outbox where verb = 'experienced'), 'لا يتكرر';

    -- 5) المنتدى: موضوع ورد وإشعارات وحدود
    v_tp := (forum_post(jsonb_build_object('course_key', k, 'title', 'سؤال عن المقدمة', 'body', 'ما المقصود بالفكرة الثانية؟', 'item_id', v_i))->>'id')::uuid;
    assert (select author_name = 'متعلم' and author_kind = 'student' and item_id = v_i from forum_topics where id = v_tp), 'الاسم الأول فقط';
    assert exists (select 1 from notifications where kind = 'forum' and "to" = 'teacher' and teacher_id = v_te), 'إشعار المدرب بالسؤال';
    assert exists (select 1 from xapi_outbox where verb = 'commented' and ctx_id = v_tp), 'commented للمرخّص';
    perform set_config('app.phone', '0557775002', true);
    ok := false; begin perform forum_post(jsonb_build_object('topic_id', v_tp, 'body', 'رد من خارج المقرر')); exception when others then ok := sqlerrm like '%غير مصرح%'; end;
    assert ok, 'خارج النطاق لا يرد';
    perform set_config('app.phone', '0557775099', true);
    v_po := (forum_post(jsonb_build_object('topic_id', v_tp, 'body', 'المقصود هو الربط بين الفقرتين.'))->>'id')::uuid;
    assert exists (select 1 from notifications where kind = 'forum' and trainee_id = v_t1 and dedupe_key = 'fpost:' || v_po), 'إشعار صاحب الموضوع بالرد';
    perform teacher_forum_mod('post', v_po, 'accept'); perform teacher_forum_mod('topic', v_tp, 'lock');
    perform set_config('app.phone', '0557775003', true);
    ok := false; begin perform forum_post(jsonb_build_object('topic_id', v_tp, 'body', 'شكرًا')); exception when others then ok := sqlerrm like '%مغلق%'; end;
    assert ok, 'المغلق لا يرد عليه المتدرب';
    r := portal_data('student');
    assert (select (x->>'mine')::boolean = false and x ? 'trainee_id' = false from jsonb_array_elements(r->'forum_topics') x where x->>'id' = v_tp::text), 'بلا معرّف الزميل';
    assert (select (x->>'accepted')::boolean from jsonb_array_elements(r->'forum_posts') x where x->>'id' = v_po::text), 'الإجابة المعتمدة';
    perform forum_report('topic', v_tp, 'غير لائق'); perform forum_report('topic', v_tp, 'مكرر');
    assert (select count(*) = 1 from forum_reports where topic_id = v_tp), 'بلاغ واحد لكل مُبلِّغ';
    ok := false; begin
      for i in 1..7 loop perform forum_post(jsonb_build_object('course_key', k, 'title', 'موضوع رقم ' || i, 'body', 'نص الموضوع')); end loop;
    exception when others then ok := sqlerrm like '%تمهّل%'; end;
    assert ok, 'حد النشر في الدقيقة';

    -- 6) الإدارة: البلاغ يُخفي الموضوع
    perform set_config('app.phone', '', true);
    ok := false; begin perform admin_course_overview(); exception when others then ok := sqlerrm like '%غير مصرح%'; end;
    assert ok, 'الإدارة فقط';
    insert into auth.users(id, email) values (v_adm, 'cw-admin@test'); insert into admins(user_id, role, name) values (v_adm, 'staff', 'موظف');
    perform set_config('app.uid', v_adm::text, true);
    r := admin_course_overview();
    assert (select (x->>'units')::int = 1 and (x->>'topics')::int >= 1 from jsonb_array_elements(r->'courses') x where x->>'course_key' = k), 'نظرة المقررات';
    select (x->>'id')::uuid into v_rep from jsonb_array_elements(r->'reports') x limit 1;
    perform admin_forum_report(v_rep, 'hide');
    assert (select hidden from forum_topics where id = v_tp) and not exists (select 1 from forum_reports where resolved_at is null and topic_id = v_tp), 'إخفاء وحسم البلاغ';
    r := admin_xapi_outbox(50);
    assert (select x->'item'->>'title' = 'ملخص PDF' and x->'object'->'instructor'->>'name' = 'مدرب المقرر' from jsonb_array_elements(r->'rows') x where x->>'verb' = 'experienced'), 'سياق experienced';
    assert (select x->'post'->>'title' = 'سؤال عن المقدمة' from jsonb_array_elements(r->'rows') x where x->>'verb' = 'commented' limit 1), 'سياق commented';
    perform set_config('app.uid', '', true);
    perform set_config('app.phone', '0557775001', true);
    r := portal_data('student');
    assert not exists (select 1 from jsonb_array_elements(r->'forum_topics') x where x->>'id' = v_tp::text), 'المخفي لا يراه المتدرب';

    -- 7) نسخ المقرر إلى دفعة للمدرب
    select id into v_prog from programs where active and not exists (select 1 from cohorts where program_id = programs.id and archived_at is null) order by created_at limit 1;
    insert into cohorts(program_id, number, start_date, end_date, days, start_time, end_time, seats, teacher_id)
      values (v_prog, 89, d, d + 20, '{0,1,2,3,4,5,6}', '16:00', '17:00', 30, v_te) returning id into v_coh;
    perform set_config('app.phone', '0557775099', true);
    r := teacher_copy_course(k, 'c:' || v_coh);
    assert (r->>'units')::int = 1 and (select count(*) = 3 from course_items i join course_units u on u.id = i.unit_id where u.course_key = 'c:' || v_coh)
       and not (select published from course_units where course_key = 'c:' || v_coh), 'النسخ بلا نشر';

    -- 8) الصلاحيات وRLS
    assert not has_function_privilege('anon', 'forum_post(jsonb)', 'execute') and not has_function_privilege('anon', 'student_content_done(uuid,boolean)', 'execute'), 'لا للزائر';
    assert not has_function_privilege('authenticated', 'course_notify_unit(uuid)', 'execute') and not has_function_privilege('authenticated', 'xapi_course_event(text,text,uuid,uuid)', 'execute'), 'الداخلية مسحوبة';
    raise exception 'CW_ROLLBACK';
  exception when others then
    if sqlerrm <> 'CW_ROLLBACK' then raise; end if;
  end;
end $$;
\echo 'PASS course pages'
