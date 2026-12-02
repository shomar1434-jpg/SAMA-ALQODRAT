-- الخطوة CE (حادثة 2 ديسمبر 19:50 الرياض): ضغط على قاعدة البيانات أثناء دخول جماعي واختبار موقوت.
-- 1) رقم الإصدار المشترك لا يرتفع مع حفظ إجابات الاختبار أولًا بأول (التسليم المسودة) ولا مع الإشعارات
--    (لصندوق الوارد استطلاعه الخاص) ولا مع جلسات الأجهزة؛ كانت كل إجابة تعيد تحميل كل البوابات المفتوحة.
-- 2) قفل المحاولات الخاطئة يبدأ من جديد عند فتح الإدارة مهلة تفعيل للحساب، ورسالته تذكر الدقائق المتبقية.
--    ومثله حد طلبات الرمز (5/ساعة) الذي كان يُسقط الرمز بصمت بعد ضغطات متكررة.

create or replace function sama_internal.signal_data_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new is not distinct from old then return null; end if;
  -- مسودة الاختبار الموقوت: حفظ الإجابات أولًا بأول لا يغيّر ما تعرضه الصفحات الأخرى
  if tg_table_name = 'submissions' and tg_op in ('INSERT', 'UPDATE') then   -- متداخلة: new.status لا يُقيَّم لجداول أخرى
    if to_jsonb(new)->>'status' = 'draft' then return null; end if;
  end if;
  if current_setting('sama.revision_bumped', true) = '1' then return null; end if;
  perform set_config('sama.revision_bumped', '1', true);
  update public.app_data_revision set version = version + 1 where id = 1;
  return null;
end $$;

drop trigger if exists signal_data_change on public.notifications;
drop trigger if exists signal_data_change on public.device_sessions;

-- بداية عدّ المحاولات: آخر ساعة، أو منذ آخر مهلة تفعيل فتحتها الإدارة لهذا الحساب إن كانت أحدث
create or replace function act_lock_since(p_phone text, p_role text) returns timestamptz
language sql stable security definer set search_path = public as $$
  select greatest(now() - interval '60 minutes',
    coalesce((select max(created_at) from activation_windows where phone = p_phone and role = p_role), '-infinity'::timestamptz));
$$;

-- رسالة القفل بالدقائق المتبقية، أو null إن لم يكن مقفلًا
create or replace function act_lock_msg(p_key text, p_uid uuid, p_since timestamptz, p_tail text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_at timestamptz; v_min int;
begin
  select at into v_at from activation_attempts where not ok and at >= p_since and (phone = p_key or uid = p_uid)
   order by at desc offset 4 limit 1;
  if v_at is null then return null; end if;
  v_min := greatest(1, ceil(extract(epoch from (v_at + interval '60 minutes' - now())) / 60)::int);
  return format('محاولات كثيرة خاطئة. حاول بعد %s دقيقة، %s', v_min, p_tail);
end $$;

create or replace function activate_device(p_phone text, p_code text, p_role text, p_label text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); r login_requests; ph text := resolve_ident(p_phone, p_role);
        v_key text := left(coalesce(ph, regexp_replace(coalesce(p_phone,''), '[^0-9]', '', 'g')), 15); v_msg text;
begin
  if v_uid is null then raise exception 'ابدأ الدخول من جديد'; end if;
  v_msg := act_lock_msg(v_key, v_uid, act_lock_since(ph, p_role), 'أو اطلب من إدارة المركز تفعيلًا جديدًا.');
  if v_msg is not null then raise exception '%', v_msg; end if;
  if ph is not null then
    select * into r from login_requests where uid = v_uid and phone = ph and role = p_role and used_at is null and expires_at > now()
      and code_hash is not null and code_hash = act_hash(ph, coalesce(p_code,'')) for update;
  end if;
  if r.id is not null and r.window_id is not null and not exists (select 1 from activation_windows where id = r.window_id and used_at is null and not revoked) then r.id := null; end if;
  if r.id is null then
    insert into activation_attempts(phone, uid, ok) values (v_key, v_uid, false);
    return jsonb_build_object('ok', false, 'error', 'رمز التحقق غير صحيح أو منتهٍ. اطلب رمزًا جديدًا.');
  end if;
  update login_requests set used_at = now() where id = r.id;
  update login_requests set used_at = now() where phone = ph and role = p_role and used_at is null;
  update activation_windows set used_at = now() where id = r.window_id;
  insert into device_sessions(uid, phone, role, label) values (v_uid, ph, p_role, '')
    on conflict (uid) do update set phone = excluded.phone, role = excluded.role, label = '', created_at = now(), revoked_at = null;
  insert into activation_attempts(phone, uid, ok) values (ph, v_uid, true);
  return jsonb_build_object('ok', true);
end $$;

create or replace function portal_password_login(p_ident text, p_role text, p_pass text) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare v_uid uuid := auth.uid(); ph text := resolve_ident(p_ident, p_role); pw portal_passwords;
        v_key text := left(coalesce(ph, regexp_replace(coalesce(p_ident,''), '[^0-9]', '', 'g')), 15); v_msg text;
begin
  if v_uid is null or p_role not in ('student','guardian','teacher') then raise exception 'ابدأ الدخول من جديد'; end if;
  v_msg := act_lock_msg(v_key, v_uid, act_lock_since(ph, p_role), 'أو اضغط «نسيت كلمة المرور».');
  if v_msg is not null then raise exception '%', v_msg; end if;
  if ph is not null and phone_has_role(ph, p_role) then select * into pw from portal_passwords where phone = ph and role = p_role; end if;
  if pw.phone is null or pw.pass_hash <> crypt(coalesce(p_pass, ''), pw.pass_hash) then
    insert into activation_attempts(phone, uid, ok) values (v_key, v_uid, false);
    return jsonb_build_object('ok', false, 'error', 'رقم الهوية أو كلمة المرور غير صحيحة. إن كانت أول مرة فاختر «أول دخول برمز التحقق».');
  end if;
  insert into device_sessions(uid, phone, role, label) values (v_uid, ph, p_role, '')
    on conflict (uid) do update set phone = excluded.phone, role = excluded.role, label = '', created_at = now(), revoked_at = null;
  insert into activation_attempts(phone, uid, ok) values (ph, v_uid, true);
  update activation_windows set revoked = true
   where phone = ph and role = p_role and used_at is null and not revoked and expires_at > now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function request_login(p_ident text, p_role text, p_label text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); ph text; v_code text; t trainees; v_name text; w activation_windows;
begin
  if v_uid is null or p_role not in ('student','guardian','teacher') then return jsonb_build_object('ok', true, 'open', false); end if;
  ph := resolve_ident(p_ident, p_role);
  if ph is null or not phone_has_role(ph, p_role) then return jsonb_build_object('ok', true, 'open', false); end if;
  if (select count(*) from login_requests where created_at > act_lock_since(ph, p_role) and (phone = ph or uid = v_uid)) >= 5 then return jsonb_build_object('ok', true, 'open', false); end if;
  update login_requests set used_at = now() where phone = ph and role = p_role and uid = v_uid and used_at is null;
  if p_role = 'teacher' then select full_name into v_name from teachers where active and phone = ph limit 1;
  else select * into t from trainees where (case when p_role = 'guardian' then guardian_phone else phone end) = ph order by created_at limit 1;
    v_name := case when p_role = 'guardian' then 'ولي أمر ' else '' end || coalesce(t.full_name, ''); end if;
  select * into w from activation_windows where phone = ph and role = p_role and used_at is null and not revoked and expires_at > now() order by created_at desc limit 1;
  if w.id is null then
    insert into login_requests(uid, phone, role, code, code_hash, name, expires_at) values (v_uid, ph, p_role, '', null, coalesce(v_name,''), now() + interval '30 minutes');
    return jsonb_build_object('ok', true, 'open', false);
  end if;
  v_code := lpad((100000 + floor(random() * 900000))::int::text, 6, '0');
  insert into login_requests(uid, phone, role, code, code_hash, window_id, name, expires_at)
  values (v_uid, ph, p_role, '', act_hash(ph, v_code), w.id, coalesce(v_name,''), least(w.expires_at, now() + interval '15 minutes'));
  return jsonb_build_object('ok', true, 'open', true, 'code', v_code);
end $$;

revoke execute on function act_lock_since(text, text), act_lock_msg(text, uuid, timestamptz, text) from public, anon, authenticated;
revoke execute on function activate_device(text, text, text, text), portal_password_login(text, text, text), request_login(text, text, text) from public, anon;
grant execute on function activate_device(text, text, text, text), portal_password_login(text, text, text), request_login(text, text, text) to authenticated;
