-- الخطوة BY (قرار المالك 30 نوفمبر): لا تراجع عن إلغاء جلسات (إجازة) بدأ قبل أكثر من 7 أيام.
--   السبب: الإلغاء نفسه لا يُنشأ لما مضى عليه أكثر من 7 أيام، فالتراجع عنه بالخطأ لا يمكن إصلاحه من الشاشة
--   (حدث صباح 30 نوفمبر مع إجازة 21–28 نوفمبر). مطابق لـ canRevokeBreak في src/break_logic.js.
create or replace function admin_revoke_session_break(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare b session_breaks; r record; restored int := 0; conflicts int := 0;
begin
  if not is_full_admin() then raise exception 'إلغاء الجلسات للمالك ومدير النظام'; end if;
  select * into b from session_breaks where id = p_id for update;
  if not found then raise exception 'الإلغاء غير موجود'; end if;
  if b.revoked_at is not null then raise exception 'سبق التراجع عن هذا الإلغاء'; end if;
  if b.from_date < riyadh_now()::date - 7 then raise exception 'لا يمكن التراجع عن إجازة مضى عليها أكثر من 7 أيام'; end if;
  if exists (select 1 from break_compensations c join session_breaks o on o.id = c.break_id
             where o.revoked_at is null and o.seq > b.seq
               and c.subscription_id in (select subscription_id from break_compensations where break_id = p_id)) then
    raise exception 'تراجع أولًا عن الإلغاء الأحدث الذي مدّد الاشتراكات نفسها';
  end if;
  for r in select c.id, c.subscription_id, c.old_end, c.new_end from break_compensations c where c.break_id = p_id and c.restored_at is null loop
    update subscriptions set end_date = r.old_end where id = r.subscription_id and end_date = r.new_end;
    if found then restored := restored + 1; update break_compensations set restored_at = now() where id = r.id; else conflicts := conflicts + 1; end if;
  end loop;
  perform set_config('app.break_revoke', 'on', true);
  delete from schedule_exceptions where break_id = p_id;
  perform set_config('app.break_revoke', '', true);
  update session_breaks set revoked_at = now(), revoked_by = auth.uid() where id = p_id;
  return jsonb_build_object('restored', restored, 'conflicts', conflicts);
end $$;
revoke execute on function admin_revoke_session_break(uuid) from public, anon;
grant execute on function admin_revoke_session_break(uuid) to authenticated;
