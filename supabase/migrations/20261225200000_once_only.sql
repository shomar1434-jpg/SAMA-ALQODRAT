-- الخطوة DI (طلب المالك 25 ديسمبر): كل عملية تُنشئ سجلًا أو مبلغًا تتم مرة واحدة ولو تكرر الضغط أو انقطع الاتصال ثم أُعيدت المحاولة.
-- المتصفح يرسل مفتاحًا ثابتًا للمحاولة نفسها (src/once.js)؛ أول وصول ينفَّذ وتُحفظ نتيجته في المعاملة نفسها، والمكرر يأخذ النتيجة المحفوظة دون تنفيذ.
-- لا تتغير أي دالة قائمة: once_op تستدعيها كما هي بحراسها، ولا تمنح المتصل صلاحية لا يملكها.
create table if not exists op_log (
  actor uuid not null, key uuid not null, op text not null, input_hash text not null,
  result jsonb, created_at timestamptz not null default now(), primary key (actor, key));
create index if not exists op_log_created on op_log(created_at);
alter table op_log enable row level security;   -- بلا سياسات: لا قراءة ولا كتابة إلا من once_op
revoke all on op_log from public, anon, authenticated;

create or replace function once_ops() returns text[] language sql immutable set search_path = public as $$
  select array[
    'billing_op','admin_receive_payment','admin_add_payment','admin_confirm_payment','admin_refund','admin_void_refund','admin_cancel_order','admin_change_plan',
    'admin_cert_fee','admin_fix_order','admin_set_discount','admin_set_schedule','admin_save_expense','admin_void_expense','admin_review_order','admin_order_provisional','admin_save_order_meta',
    'admin_extend_subscription','admin_save_subscription','admin_import_legacy','admin_place_requests','admin_create_test_trainee','admin_cancel_sessions','admin_revoke_session_break',
    'admin_notify','admin_assistant_campaign','admin_save_question','admin_import_questions','admin_import_shared_bank','admin_save_slot','open_cohort','generate_daily_report',
    'register_trainee','register_subscription','request_custom_plan','order_report_transfer',
    'teacher_save_assignment','teacher_save_group','teacher_save_item','teacher_save_unit','teacher_save_lecture','teacher_save_question','teacher_copy_course','teacher_notify',
    'send_message','forum_post','student_start_attempt'];
$$;

create or replace function once_op(p_key uuid, p_op text, p_args jsonb default '{}') returns jsonb
  language plpgsql volatile security definer set search_path = public as $$
declare v_actor uuid := coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'); v_role text := coalesce(nullif(current_setting('role', true), 'none'), session_user);
  v_args jsonb := coalesce(p_args, '{}'); v_hash text; v_oid oid; v_void boolean; l op_log; parts text[] := '{}'; a record; r jsonb;
begin
  if p_key is null then raise exception 'مفتاح العملية ناقص'; end if;
  if p_op is null or not (p_op = any(once_ops())) then raise exception 'عملية غير متاحة'; end if;
  if jsonb_typeof(v_args) <> 'object' then raise exception 'مدخلات غير صالحة'; end if;
  select p.oid, p.prorettype = 'void'::regtype into v_oid, v_void from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_op and p.prosecdef;
  if v_oid is null or not has_function_privilege(v_role, v_oid, 'execute') then raise exception 'غير مصرح بهذه العملية'; end if;
  v_hash := encode(sha256(convert_to(p_key::text || p_op || v_args::text, 'UTF8')), 'hex');
  -- النسخة المتزامنة تنتظر هنا حتى تنتهي الأولى؛ إن نجحت أخذت نتيجتها، وإن فشلت (تراجعت) نُفّذت هي
  insert into op_log(actor, key, op, input_hash) values (v_actor, p_key, p_op, v_hash) on conflict do nothing;
  if not found then
    select * into l from op_log where actor = v_actor and key = p_key;
    if l.input_hash is distinct from v_hash then raise exception 'مفتاح العملية مستعمل لعملية أخرى؛ أعد المحاولة'; end if;
    return jsonb_build_object('r', l.result, 'replayed', true);
  end if;
  for a in select n.nm, format_type(t.ty, null) ty from unnest((select proargnames from pg_proc where oid = v_oid)) with ordinality n(nm, i)
             join unnest((select proargtypes::oid[] from pg_proc where oid = v_oid)) with ordinality t(ty, j) on t.j = n.i loop
    if v_args ? a.nm then
      parts := parts || case when a.ty = 'jsonb' then format('%I => $1->%L', a.nm, a.nm)
        when a.ty like '%[]' then format('%I => (case when jsonb_typeof($1->%L) = ''array'' then array(select jsonb_array_elements_text($1->%L)) end)::%s', a.nm, a.nm, a.nm, a.ty)
        else format('%I => ($1->>%L)::%s', a.nm, a.nm, a.ty) end;
    end if;
  end loop;
  if v_void then execute format('select public.%I(%s)', p_op, array_to_string(parts, ', ')) using v_args;
  else execute format('select to_jsonb(public.%I(%s))', p_op, array_to_string(parts, ', ')) into r using v_args; end if;
  update op_log set result = r where actor = v_actor and key = p_key;
  return jsonb_build_object('r', r, 'replayed', false);
end $$;

create or replace function op_log_purge() returns integer language plpgsql volatile security definer set search_path = public as $$
declare n integer; begin delete from op_log where created_at < now() - interval '24 hours'; get diagnostics n = row_count; return n; end $$;

revoke all on function once_op(uuid, text, jsonb), once_ops(), op_log_purge() from public, anon, authenticated;
grant execute on function once_op(uuid, text, jsonb) to anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sama-op-log-purge', '20 * * * *', 'select public.op_log_purge()');
  end if;
end $$;
