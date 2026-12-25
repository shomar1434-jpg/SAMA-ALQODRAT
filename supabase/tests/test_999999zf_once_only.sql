-- الخطوة DI: كل عملية تُنشئ سجلًا أو مبلغًا تتم مرة واحدة
\set ON_ERROR_STOP on
do $$
declare v_a uuid := gen_random_uuid(); v_b uuid := gen_random_uuid(); k uuid := gen_random_uuid(); k2 uuid := gen_random_uuid(); v_t uuid; v_s uuid; v_o uuid; r1 jsonb; r2 jsonb; ok boolean; n int; bad text; pay jsonb;
begin
  insert into auth.users(id, email) values (v_a, 'once-full@test'), (v_b, 'once-none@test');
  insert into admins(user_id, role, name) values (v_a, 'full', 'مدير');
  insert into trainees(national_id, full_name, phone, gender) values ('1999999947', 'هند علي محمد القحطاني', '0557779947', 'أنثى') returning id into v_t;
  insert into subscriptions(ref, trainee_id, plan_id, section, subjects, status, start_date, end_date, start_manual)
    select 'SQ-ONCE947', v_t, id, 'girls', subjects, 'active', '2026-10-06', '2027-03-01', true from plans where tier = 'gold' and mode = 'in_person' limit 1 returning id into v_s;
  insert into orders(number, trainee_id, kind, subscription_id, title, total, due_now, approval, payment, paid_amount)
    values ('SAMA-2026-999947', v_t, 'plan', v_s, 'باقة', 1690, 0, 'approved', 'unpaid', 0) returning id into v_o;
  perform set_config('app.uid', v_a::text, true);
  pay := jsonb_build_object('p_id', v_o, 'p', jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('method', 'cash', 'amount', 500))));

  -- المكرر بالمفتاح نفسه: دفعة واحدة وفاتورة واحدة والنتيجة نفسها
  r1 := once_op(k, 'admin_receive_payment', pay); r2 := once_op(k, 'admin_receive_payment', pay);
  assert (r1->>'replayed')::boolean = false and (r2->>'replayed')::boolean and r1->'r' = r2->'r' and r1->'r'->>'invoice' is not null, 'المكرر يأخذ نتيجة الأولى';
  assert (select paid_amount = 500 from orders where id = v_o) and (select count(*) = 1 from invoices where order_id = v_o), 'دفعة واحدة وفاتورة واحدة';
  -- دفعة ثانية مقصودة بالقيمة نفسها (مفتاح جديد) تُسجَّل
  perform once_op(k2, 'admin_receive_payment', pay);
  assert (select paid_amount = 1000 from orders where id = v_o) and (select count(*) = 2 from invoices where order_id = v_o), 'العملية الجديدة المقصودة تُنفَّذ';
  -- عبر حساب الفوترة (billing_op)
  k := gen_random_uuid(); perform once_op(k, 'billing_op', jsonb_build_object('p_op', 'admin_receive_payment', 'p_args', pay)); perform once_op(k, 'billing_op', jsonb_build_object('p_op', 'admin_receive_payment', 'p_args', pay));
  assert (select paid_amount = 1500 from orders where id = v_o), 'billing_op مرة واحدة';
  -- المفتاح نفسه لمدخلات مختلفة مرفوض
  begin perform once_op(k2, 'admin_receive_payment', jsonb_set(pay, '{p,lines,0,amount}', '50')); ok := false; exception when others then ok := sqlerrm like '%لعملية أخرى%'; end;
  assert ok, 'مفتاح لعملية أخرى مرفوض';
  -- الفشل لا يحجز المفتاح: بعد إزالة السبب تنجح المحاولة نفسها
  k := gen_random_uuid();
  begin perform once_op(k, 'admin_receive_payment', pay); ok := false; exception when others then ok := sqlerrm like '%أكبر من المتبقي%'; end; assert ok, 'رسالة الدالة الأصلية تصل كما هي';
  assert not exists (select 1 from op_log where key = k), 'الفاشل لا يُحفظ';
  update orders set paid_amount = 690 where id = v_o; perform once_op(k, 'admin_receive_payment', pay);
  assert (select paid_amount = 1190 from orders where id = v_o), 'تنجح بعد زوال السبب';
  -- مصفوفة معرّفات (نقل الطلبات المبدئية) تمر بنوعها
  r1 := once_op(gen_random_uuid(), 'admin_place_requests', jsonb_build_object('p_ids', '[]'::jsonb)); assert r1 ? 'r', 'المصفوفات تعمل';
  -- الرد لا يخص غير صاحبه، والصلاحية لا تتغير
  perform set_config('app.uid', v_b::text, true);
  begin perform once_op(k, 'admin_receive_payment', pay); ok := false; exception when others then ok := true; end; assert ok, 'غير المسؤول لا ينفّذ ولا يرى نتيجة غيره';
  begin perform once_op(gen_random_uuid(), 'admin_delete_trainee', '{}'); ok := false; exception when others then ok := sqlerrm like '%غير متاحة%'; end; assert ok, 'خارج القائمة مرفوض';
  begin perform once_op(null, 'send_message', '{}'); ok := false; exception when others then ok := true; end; assert ok, 'المفتاح إلزامي';
  perform set_config('app.uid', '', true);

  -- القائمة سليمة: كل عملية موجودة مرة واحدة وبصلاحية المالك (حراسها داخلها)
  select string_agg(o, ' ') into bad from unnest(once_ops()) o where (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = o and p.prosecdef and not p.proretset) <> 1;
  assert bad is null, 'قائمة once_ops تحتاج مراجعة: ' || bad;
  -- وقائي: أي دالة جديدة تضيف سجلًا بلا on conflict تُدرج في once_ops أو تُستثنى هنا بسبب
  select string_agg(p.proname, ' ') into bad from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
    and has_function_privilege('authenticated', p.oid, 'execute') and p.prosrc ~* 'insert into' and p.prosrc !~* 'on conflict' and p.proname <> all(once_ops())
    and p.proname <> all(array['admin_audit','admin_password_reset_target',            -- سجل اطلاع
      'checkin','guardian_self_link','request_login','placement_start',                -- تُعدّ محاولاتها عمدًا، والحضور فريد لكل يوم
      'admin_open_activation','portal_device_link','save_templates','yt_unlink',        -- الجديد يلغي السابق أو يستبدله
      'student_start_quiz','student_start_sim']);                                      -- تستأنف المفتوح
  assert bad is null, 'دوال جديدة تضيف سجلًا بلا حماية من التكرار: ' || bad;
  -- السجل مغلق والتنظيف يومي
  assert not has_table_privilege('authenticated', 'op_log', 'select') and not has_table_privilege('anon', 'op_log', 'insert')
     and not has_function_privilege('authenticated', 'op_log_purge()', 'execute'), 'op_log مغلق';
  update op_log set created_at = now() - interval '25 hours'; select op_log_purge() into n; assert n >= 4 and not exists (select 1 from op_log), 'يُحذف بعد 24 ساعة';
end $$;
-- صلاحية المتصل تُفحص بدوره: الزائر لا يصل إلى دالة إدارية عبر once_op
begin; set local role anon;
do $$ declare ok boolean; begin
  begin perform once_op(gen_random_uuid(), 'admin_receive_payment', '{}'); ok := false; exception when others then ok := sqlerrm like '%غير مصرح%'; end; assert ok, 'الزائر مرفوض';
end $$; rollback;
\echo 'PASS once only'
