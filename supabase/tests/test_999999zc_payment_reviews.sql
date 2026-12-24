-- الخطوة DF: «راجع المدفوعات» لا تغيّر مبلغًا، و«صُحّحت» تشترط تغيّر المتبقي
\set ON_ERROR_STOP on
do $$
declare v_fin uuid := gen_random_uuid(); v_t uuid; v_s uuid; v_o uuid; v_r uuid; v_r2 uuid; ok boolean; s0 subscriptions; s1 subscriptions;
begin
  insert into trainees(national_id, full_name, phone, gender) values ('1999999931', 'سمر علي محمد الزهراني', '0557779931', 'أنثى') returning id into v_t;
  insert into subscriptions(ref, trainee_id, plan_id, section, subjects, status, start_date, end_date, start_manual, created_at)
    select 'SQ-REV931', v_t, id, 'girls', subjects, 'active', '2026-10-06', '2027-03-01', true, '2026-10-06' from plans where tier = 'gold' and mode = 'in_person' limit 1 returning id into v_s;
  insert into orders(number, trainee_id, kind, subscription_id, title, total, due_now, approval, payment, paid_amount)
    values ('SAMA-2026-999931', v_t, 'plan', v_s, 'باقة', 1690, 0, 'approved', 'confirmed', 690) returning id into v_o;
  select * into s0 from subscriptions where id = v_s;
  insert into plan_reviews(subscription_id, kind, file_value, source, note) values (v_s, 'payment', 'المتبقي 1690', 'كشف', 'فرق') returning id into v_r;
  insert into plan_reviews(subscription_id, kind, file_value, source, note) values (v_s, 'payment', 'المتبقي 1690', 'كشف آخر', 'فرق') returning id into v_r2;
  select * into s1 from subscriptions where id = v_s;
  assert to_jsonb(s0) = to_jsonb(s1) and (select paid_amount = 690 from orders where id = v_o), 'الملاحظة لا تغيّر المبلغ ولا الاشتراك';
  assert (select remaining_at = 1000 from plan_reviews where id = v_r), 'المتبقي وقت الملاحظة محفوظ';
  insert into auth.users(id, email) values (v_fin, 'fin-prev@test');
  insert into admins(user_id, role, name) values (v_fin, 'finance', 'مسؤولة الفوترة');
  perform set_config('app.uid', v_fin::text, true);
  begin perform billing_op('admin_resolve_plan_review', jsonb_build_object('p_id', v_r, 'p_decision', 'changed', 'p_note', 'صُحّحت')); ok := false; exception when others then ok := sqlerrm like '%لم تتغير المدفوعات%'; end;
  assert ok, '«صُحّحت» مرفوض ما دام المتبقي لم يتغير';
  perform billing_op('admin_resolve_plan_review', jsonb_build_object('p_id', v_r2, 'p_decision', 'kept', 'p_note', 'راجعت الإيصال'));
  assert (select status = 'kept' and resolved_by = v_fin from plan_reviews where id = v_r2), 'الإغلاق بأن المدفوع صحيح';
  perform set_config('app.uid', '', true);
  update orders set paid_amount = 940 where id = v_o;
  perform set_config('app.uid', v_fin::text, true);
  perform billing_op('admin_resolve_plan_review', jsonb_build_object('p_id', v_r, 'p_decision', 'changed', 'p_note', 'سُجّلت الدفعة'));
  assert (select status = 'changed' from plan_reviews where id = v_r), '«صُحّحت» بعد تغيّر المدفوع';
  perform set_config('app.uid', '', true);
  assert not has_function_privilege('authenticated', 'sub_remaining(uuid)', 'execute'), 'الدالة الداخلية غير متاحة';
end $$;
