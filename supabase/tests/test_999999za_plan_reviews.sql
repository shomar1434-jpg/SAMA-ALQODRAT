-- الخطوة DD: «تأكد من الباقة» — ملاحظة مراجعة لا تغيّر الاشتراك، تُغلق بقرار وملاحظة ومنفّذ
\set ON_ERROR_STOP on
do $$
declare v_fin uuid := gen_random_uuid(); v_t uuid; v_s uuid; v_pl uuid; v_pl2 uuid; v_r uuid; v_r2 uuid; r jsonb; ok boolean; s0 subscriptions; s1 subscriptions;
begin
  select id into v_pl from plans where mode = 'in_person' and active and coalesce(status, '') <> 'coming_soon' order by sort limit 1;
  insert into trainees(national_id, full_name, phone, gender) values ('1999999930', 'ريم علي محمد الزهراني', '0557779930', 'أنثى') returning id into v_t;
  insert into subscriptions(ref, trainee_id, plan_id, section, subjects, status, start_date, end_date, start_manual, created_at)
    select 'SQ-REV930', v_t, id, 'girls', subjects, 'active', '2026-10-06', '2027-03-01', true, '2026-10-06' from plans where id = v_pl returning id into v_s;
  select * into s0 from subscriptions where id = v_s;
  insert into plan_reviews(subscription_id, kind, file_value, source, note) values (v_s, 'plan', 'الباقة الذهبية', 'كشف ديسمبر', 'الكشف يذكر باقة أخرى') returning id into v_r;
  insert into plan_reviews(subscription_id, kind, file_value, source, note) values (v_s, 'status', 'قائم', 'كشف ديسمبر', 'تحقق من الحالة') returning id into v_r2;
  assert (select plan_at = v_pl and status = 'open' from plan_reviews where id = v_r), 'الملاحظة تحفظ الباقة وقت تسجيلها';
  select * into s1 from subscriptions where id = v_s;
  assert s1.plan_id = s0.plan_id and s1.end_date = s0.end_date and s1.start_date = s0.start_date, 'الملاحظة لا تغيّر الاشتراك ولا مدته';

  insert into auth.users(id, email) values (v_fin, 'fin-rev@test');
  insert into admins(user_id, role, name) values (v_fin, 'finance', 'مسؤولة الفوترة');
  perform set_config('app.uid', v_fin::text, true);
  r := plan_reviews_data();
  assert exists (select 1 from jsonb_array_elements(r) e where (e->>'id')::uuid = v_r and e->>'status' = 'open'), 'مسؤول الفوترة يرى الملاحظات';
  begin perform admin_resolve_plan_review(v_r, 'kept', 'مؤكد'); ok := false; exception when others then ok := true; end;
  assert ok, 'الإغلاق خارج سياق الفوترة مرفوض لمسؤول الفوترة';
  begin perform billing_op('admin_resolve_plan_review', jsonb_build_object('p_id', v_r, 'p_decision', 'kept', 'p_note', '')); ok := false; exception when others then ok := true; end;
  assert ok, 'الإغلاق بلا ملاحظة مرفوض';
  begin perform billing_op('admin_resolve_plan_review', jsonb_build_object('p_id', v_r, 'p_decision', 'changed', 'p_note', 'غُيّرت')); ok := false; exception when others then ok := true; end;
  assert ok, '«غُيّرت» مرفوض ما دامت الباقة لم تتغير';
  perform billing_op('admin_resolve_plan_review', jsonb_build_object('p_id', v_r, 'p_decision', 'kept', 'p_note', 'راجعت الكشف الأصلي: الباقة صحيحة'));
  assert (select status = 'kept' and resolved_by = v_fin and resolved_at is not null from plan_reviews where id = v_r), 'الإغلاق بقراره ومنفّذه ووقته';
  begin perform billing_op('admin_resolve_plan_review', jsonb_build_object('p_id', v_r, 'p_decision', 'kept', 'p_note', 'مرة أخرى')); ok := false; exception when others then ok := true; end;
  assert ok, 'المغلقة لا تُغلق مرة أخرى';
  -- «غُيّرت» بعد تغيير الباقة فعلًا
  select id into v_pl2 from plans where mode = 'in_person' and active and id <> v_pl order by sort limit 1;
  perform set_config('app.uid', '', true);
  update subscriptions set plan_id = v_pl2 where id = v_s;
  perform set_config('app.uid', v_fin::text, true);
  insert into plan_reviews(subscription_id, kind, file_value, source, note) values (v_s, 'plan', 'الباقة الفضية', 'كشف يناير', 'فرق') returning id into v_r;
  update subscriptions set plan_id = v_pl where id = v_s;
  perform billing_op('admin_resolve_plan_review', jsonb_build_object('p_id', v_r, 'p_decision', 'changed', 'p_note', 'غُيّرت الباقة بعد التأكد'));
  assert (select status = 'changed' from plan_reviews where id = v_r), '«غُيّرت» بعد تغيير الباقة';
  begin delete from plan_reviews where id = v_r2; ok := false; exception when others then ok := true; end;
  assert ok, 'الملاحظات لا تُحذف';
  begin update plan_reviews set note = 'تعديل' where id = v_r2; ok := false; exception when others then ok := true; end;
  assert ok, 'الملاحظة لا تُعدَّل';
  perform set_config('app.uid', '', true);
  assert not has_function_privilege('anon', 'plan_reviews_data()', 'execute') and not has_function_privilege('anon', 'admin_resolve_plan_review(uuid, text, text)', 'execute'), 'لا وصول للزائر';
end $$;
