-- الخطوة CF (قرار المالك 3 ديسمبر): مسار الدخول الأول و«نسيت كلمة المرور»
-- 1) القفل بعد 5 محاولات خاطئة صار 10 دقائق (كان ساعة)، وكل رد خاطئ يذكر المحاولات المتبقية.
-- 2) طلب الدخول بلا مهلة يبقى للإدارة 24 ساعة (كان 30 دقيقة) ومعه نوعه: أول دخول أو نسي كلمة المرور.
-- 3) جلسات الأجهزة ترفع رقم الإصدار من جديد: صفحة «تفعيل الأجهزة» تتحدث فور دخول صاحب الحساب (الدخول قليل التكرار).
-- 4) login_wait_status: الجلسة التي طلبت الدخول تعرف وحدها أن الإدارة فتحت التفعيل، فيظهر الرمز عندها تلقائيًا.

create or replace function act_lock_since(p_phone text, p_role text) returns timestamptz
language sql stable security definer set search_path = public as $$
  select greatest(now() - interval '10 minutes',
    coalesce((select max(created_at) from activation_windows where phone = p_phone and role = p_role), '-infinity'::timestamptz));
$$;

create or replace function act_lock_msg(p_key text, p_uid uuid, p_since timestamptz, p_tail text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_at timestamptz; v_min int;
begin
  select at into v_at from activation_attempts where not ok and at >= p_since and (phone = p_key or uid = p_uid)
   order by at desc offset 4 limit 1;
  if v_at is null then return null; end if;
  v_min := greatest(1, ceil(extract(epoch from (v_at + interval '10 minutes' - now())) / 60)::int);
  return format('محاولات كثيرة خاطئة. حاول بعد %s دقيقة، %s', v_min, p_tail);
end $$;

-- المتبقي قبل القفل (بعد تسجيل المحاولة الخاطئة)
create or replace function act_left(p_key text, p_uid uuid, p_since timestamptz) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, 5 - (select count(*) from activation_attempts where not ok and at >= p_since and (phone = p_key or uid = p_uid)))::int;
$$;

create or replace function act_left_txt(p_left int) returns text
language sql immutable set search_path = public as $$
  select case when p_left <= 0 then ' أُوقفت المحاولات 10 دقائق.'
              when p_left = 1 then ' بقيت لك محاولة واحدة قبل إيقاف المحاولات 10 دقائق.'
              when p_left = 2 then ' بقيت لك محاولتان.'
              else format(' بقيت لك %s محاولات.', p_left) end;
$$;

create or replace function activate_device(p_phone text, p_code text, p_role text, p_label text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); r login_requests; ph text := resolve_ident(p_phone, p_role);
        v_key text := left(coalesce(ph, regexp_replace(coalesce(p_phone,''), '[^0-9]', '', 'g')), 15); v_msg text; v_since timestamptz;
begin
  if v_uid is null then raise exception 'ابدأ الدخول من جديد'; end if;
  v_since := act_lock_since(ph, p_role);
  v_msg := act_lock_msg(v_key, v_uid, v_since, 'أو اطلب من إدارة المركز تفعيلًا جديدًا.');
  if v_msg is not null then raise exception '%', v_msg; end if;
  if ph is not null then
    select * into r from login_requests where uid = v_uid and phone = ph and role = p_role and used_at is null and expires_at > now()
      and code_hash is not null and code_hash = act_hash(ph, coalesce(p_code,'')) for update;
  end if;
  if r.id is not null and r.window_id is not null and not exists (select 1 from activation_windows where id = r.window_id and used_at is null and not revoked) then r.id := null; end if;
  if r.id is null then
    insert into activation_attempts(phone, uid, ok) values (v_key, v_uid, false);
    return jsonb_build_object('ok', false, 'error', 'رمز التحقق غير صحيح أو منتهٍ.' || act_left_txt(act_left(v_key, v_uid, v_since)));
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
        v_key text := left(coalesce(ph, regexp_replace(coalesce(p_ident,''), '[^0-9]', '', 'g')), 15); v_msg text; v_since timestamptz;
begin
  if v_uid is null or p_role not in ('student','guardian','teacher') then raise exception 'ابدأ الدخول من جديد'; end if;
  v_since := act_lock_since(ph, p_role);
  v_msg := act_lock_msg(v_key, v_uid, v_since, 'أو اضغط «نسيت كلمة المرور».');
  if v_msg is not null then raise exception '%', v_msg; end if;
  if ph is not null and phone_has_role(ph, p_role) then select * into pw from portal_passwords where phone = ph and role = p_role; end if;
  if pw.phone is null or pw.pass_hash <> crypt(coalesce(p_pass, ''), pw.pass_hash) then
    insert into activation_attempts(phone, uid, ok) values (v_key, v_uid, false);
    return jsonb_build_object('ok', false, 'error', 'رقم الهوية أو كلمة المرور غير صحيحة.' || act_left_txt(act_left(v_key, v_uid, v_since)) || ' إن كانت أول مرة فاختر «أول دخول برمز التحقق».');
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
    insert into login_requests(uid, phone, role, code, code_hash, name, expires_at) values (v_uid, ph, p_role, '', null, coalesce(v_name,''), now() + interval '24 hours');
    return jsonb_build_object('ok', true, 'open', false);
  end if;
  v_code := lpad((100000 + floor(random() * 900000))::int::text, 6, '0');
  insert into login_requests(uid, phone, role, code, code_hash, window_id, name, expires_at)
  values (v_uid, ph, p_role, '', act_hash(ph, v_code), w.id, coalesce(v_name,''), least(w.expires_at, now() + interval '15 minutes'));
  return jsonb_build_object('ok', true, 'open', true, 'code', v_code);
end $$;

-- الجلسة الطالبة وحدها: هل فُتح التفعيل لطلبها؟ (لا تكشف جوالًا ولا اسمًا)
create or replace function login_wait_status(p_role text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); r login_requests;
begin
  if v_uid is null then return jsonb_build_object('waiting', false, 'open', false); end if;
  select * into r from login_requests where uid = v_uid and role = p_role and window_id is null and used_at is null and expires_at > now()
   order by created_at desc limit 1;
  if r.id is null then return jsonb_build_object('waiting', false, 'open', false); end if;
  return jsonb_build_object('waiting', true, 'open', exists (select 1 from activation_windows w where w.phone = r.phone and w.role = r.role
    and w.used_at is null and not w.revoked and w.expires_at > now()));
end $$;

create or replace function admin_login_requests() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'role', role, 'phone', phone, 'created_at', (created_at at time zone 'Asia/Riyadh'),
      'kind', case when exists (select 1 from portal_passwords p where p.phone = q.phone and p.role = q.role) then 'forgot' else 'first' end) order by created_at desc)
    from (select distinct on (phone, role) * from login_requests where used_at is null and expires_at > now() and window_id is null
           and not exists (select 1 from device_sessions d where d.phone = login_requests.phone and d.role = login_requests.role and d.revoked_at is null and d.created_at > login_requests.created_at)
          order by phone, role, created_at desc) q), '[]');
end $$;

revoke execute on function act_lock_since(text, text), act_lock_msg(text, uuid, timestamptz, text), act_left(text, uuid, timestamptz), act_left_txt(int) from public, anon, authenticated;
revoke execute on function admin_login_requests() from public, anon;
grant execute on function admin_login_requests() to authenticated;
revoke execute on function activate_device(text, text, text, text), portal_password_login(text, text, text), request_login(text, text, text), login_wait_status(text) from public, anon;
grant execute on function activate_device(text, text, text, text), portal_password_login(text, text, text), request_login(text, text, text), login_wait_status(text) to authenticated;

drop trigger if exists signal_data_change on public.device_sessions;
create trigger signal_data_change after insert or update or delete on public.device_sessions for each row execute function sama_internal.signal_data_change();

-- الخطوة CG (طلب المالك: دخول جماعي للاختبار دون تأثر القاعدة): فهارس لمفاتيح يبحث بها portal_data لكل متدرب ومدرب
-- (توصية مستشار الأداء في Supabase؛ الجداول صغيرة فالإنشاء لحظي)
create index if not exists submissions_trainee on public.submissions(trainee_id);
create index if not exists sub_attendance_trainee on public.sub_attendance(trainee_id);
create index if not exists enrollments_trainee on public.enrollments(trainee_id);
create index if not exists attendance_trainee on public.attendance(trainee_id);
create index if not exists assignments_teacher on public.assignments(teacher_id);
create index if not exists messages_teacher on public.messages(teacher_id);
create index if not exists attempts_teacher on public.attempts(teacher_id);
create index if not exists ratings_teacher on public.ratings(teacher_id);
create index if not exists certificates_trainee on public.certificates(trainee_id);
create index if not exists invoices_trainee on public.invoices(trainee_id);
create index if not exists guardian_links_trainee on public.guardian_links(trainee_id);
