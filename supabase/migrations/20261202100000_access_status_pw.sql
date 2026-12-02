-- الخطوة CC (طلب المالك 2 ديسمبر): وضوح حالة التفعيل في #admin-access
-- 1) الدخول بكلمة المرور يُغلق أي مهلة تفعيل مفتوحة لحسابه (لم يعد يحتاجها؛ لا تبقى نافذة متروكة).
-- 2) admin_access_status يضيف قائمة من عيّن كلمة مرور (الجوال والدور فقط، بلا أي بصمة)،
--    لتمييز «مفعّل · غير داخل الآن» عن «لم يُفعَّل».
create or replace function portal_password_login(p_ident text, p_role text, p_pass text) returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare v_uid uuid := auth.uid(); ph text := resolve_ident(p_ident, p_role); pw portal_passwords;
        v_key text := left(coalesce(ph, regexp_replace(coalesce(p_ident,''), '[^0-9]', '', 'g')), 15);
begin
  if v_uid is null or p_role not in ('student','guardian','teacher') then raise exception 'ابدأ الدخول من جديد'; end if;
  if (select count(*) from activation_attempts where not ok and at > now() - interval '60 minutes' and (phone = v_key or uid = v_uid)) >= 5 then
    raise exception 'محاولات كثيرة خاطئة. حاول بعد ساعة، أو اضغط «نسيت كلمة المرور».'; end if;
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

create or replace function admin_access_status() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  return jsonb_build_object(
    'devices', coalesce((select jsonb_agg(jsonb_build_object('id', uid, 'phone', phone, 'role', role, 'created_at', created_at, 'revoked_at', revoked_at)) from device_sessions), '[]'),
    'windows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'phone', phone, 'role', role, 'created_at', created_at, 'expires_at', expires_at, 'used_at', used_at, 'revoked', revoked))
                         from (select distinct on (phone, role) * from activation_windows order by phone, role, created_at desc) w), '[]'),
    'passwords', coalesce((select jsonb_agg(jsonb_build_object('phone', phone, 'role', role)) from portal_passwords), '[]'),
    'requests', admin_login_requests());
end $$;

revoke execute on function portal_password_login(text, text, text), admin_access_status() from public, anon;
grant execute on function portal_password_login(text, text, text), admin_access_status() to authenticated;
