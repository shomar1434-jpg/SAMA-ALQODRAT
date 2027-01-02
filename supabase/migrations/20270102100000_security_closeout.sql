-- الخطوة DS: إغلاق ثغرتين في حد المحاولات
-- (1) تغيير كلمة مرور البوابة: كانت المحاولة الخاطئة تُسجَّل ثم يرمي السطر التالي خطأً فيتراجع التسجيل، فلا يعمل القفل أبدًا.
--     صارت تعيد {ok:false, error} فيبقى السجل ويُقفل بعد 5 محاولات في الساعة. يُطبَّق بعد نشر الواجهة التي تقرأ ok:false.
create or replace function portal_set_password(p_role text, p_new text, p_current text default null) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare d device_sessions := my_device(p_role); pw portal_passwords; n int;
begin
  if d.uid is null or not phone_has_role(d.phone, p_role) then raise exception 'سجّل الدخول أولًا'; end if;
  if not pw_ok(p_new) then raise exception 'كلمة المرور 8 أحرف على الأقل، وفيها حرف ورقم'; end if;
  select * into pw from portal_passwords where phone = d.phone and role = p_role for update;   -- المتزامنة تنتظر، فلا تتجاوز الحد
  if pw.phone is not null and not pw_fresh_activation(d.phone, p_role, pw.set_at) then
    if (select count(*) from activation_attempts where not ok and at > now() - interval '60 minutes' and (phone = d.phone or uid = d.uid)) >= 5 then
      raise exception 'محاولات كثيرة خاطئة. حاول بعد ساعة.'; end if;
    if coalesce(p_current, '') = '' then raise exception 'كلمة المرور الحالية غير صحيحة'; end if;
    if pw.pass_hash <> crypt(p_current, pw.pass_hash) then
      insert into activation_attempts(phone, uid, ok) values (d.phone, d.uid, false);
      return jsonb_build_object('ok', false, 'error', 'كلمة المرور الحالية غير صحيحة'); end if;
  end if;
  insert into portal_passwords(phone, role, pass_hash, set_at) values (d.phone, p_role, crypt(p_new, gen_salt('bf', 10)), clock_timestamp())
    on conflict (phone, role) do update set pass_hash = excluded.pass_hash, set_at = clock_timestamp();
  update device_sessions set revoked_at = now() where phone = d.phone and role = p_role and revoked_at is null and uid <> d.uid;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'revoked', n);
end $$;
revoke execute on function portal_set_password(text, text, text) from public, anon;
grant execute on function portal_set_password(text, text, text) to authenticated;

-- (2) المراسلة بين المتدرب والمدرب: 10 رسائل في الدقيقة لكل مرسِل، فلا يُغرَق الطرف الآخر ولا القاعدة
create or replace function messages_rate() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_admin() then return new; end if;
  perform pg_advisory_xact_lock(hashtext('msg_rate:' || new."from" || ':' || case when new."from" = 'teacher' then new.teacher_id else new.trainee_id end));
  if (select count(*) from messages m where m.at > now() - interval '1 minute' and m."from" = new."from"
        and case when new."from" = 'teacher' then m.teacher_id = new.teacher_id else m.trainee_id = new.trainee_id end) >= 10 then
    raise exception 'رسائل كثيرة في وقت قصير. انتظر دقيقة ثم أعد الإرسال.'; end if;
  return new;
end $$;
revoke execute on function messages_rate() from public, anon, authenticated;
drop trigger if exists messages_rate on messages;
create trigger messages_rate before insert on messages for each row execute function messages_rate();
