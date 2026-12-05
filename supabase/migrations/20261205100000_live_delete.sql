-- الخطوة CM (طلب المالك 5 ديسمبر): «حذف البث» للمدرب — بث بالخطأ أو بث تجريبي.
-- يحذف المدرب بثوثه هو فقط، وبعد انتهاء البث أو قبل بدئه (لا أثناءه).
--   • المحاضرة الإضافية (بلا جدول ثابت): تُحذف كلها (والأحداث والتسجيلات بالتتابع).
--   • محاضرة الجدول الثابت: يُحذف البث وحده (التسجيل والمحادثة والحضور) وتعود المحاضرة إلى الجدول،
--     لأن الجدول يعيد توليدها (ensure_lectures).
--   • إشعار «بدأ البث» يُحذف من صناديق المتدربين.
-- ملفات التسجيل في الحاوية الخاصة يحذفها المدرب عبر واجهة التخزين قبل استدعاء الدالة (سياسة lectures_delete).
-- الحذف مسجّل آليًا في أرشيف الحركات (مشغّل lectures_audit).

create or replace function lecture_delete_ok(p_name text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_name, '') ~ '^[0-9a-f-]{36}/[0-9]{1,2}\.webm$' and exists (select 1 from lectures l where l.id = split_part(p_name, '/', 1)::uuid
    and l.teacher_id = (me_teacher()).id and (l.live_started_at is null or l.live_ended_at is not null)) $$;

do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') and exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    drop policy if exists lectures_delete on storage.objects;
    create policy lectures_delete on storage.objects for delete to authenticated using (bucket_id = 'lectures' and public.lecture_delete_ok(name));
  end if;
end $$;

create or replace function teacher_delete_lecture(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare l lectures; v_me uuid := (me_teacher()).id;
begin
  if v_me is null then raise exception 'غير مصرح'; end if;
  select * into l from lectures where id = p_id for update;
  if l.id is null or l.teacher_id <> v_me then raise exception 'غير مصرح'; end if;
  if nullif(l.youtube_id, '') is not null then raise exception 'هذه محاضرة يوتيوب؛ تُلغى من «محاضراتي»'; end if;
  if l.live_started_at is not null and l.live_ended_at is null then raise exception 'البث جارٍ؛ أنهِ البث أولًا ثم احذفه'; end if;
  delete from notifications where dedupe_key like 'liveon:' || p_id::text || ':%';
  if l.slot_id is not null then
    delete from lecture_parts where lecture_id = p_id; delete from live_events where lecture_id = p_id;
    delete from live_presence where lecture_id = p_id; delete from live_mics where lecture_id = p_id;
    delete from live_media where lecture_id = p_id; delete from live_peers where lecture_id = p_id;
    update lectures set live_started_at = null, live_ended_at = null, mics_open = false,
      status = case when status = 'ended' then 'scheduled' else status end, updated_at = now() where id = p_id;
    return jsonb_build_object('ok', true, 'kept', true);
  end if;
  delete from lectures where id = p_id;
  return jsonb_build_object('ok', true, 'kept', false);
end $$;

revoke execute on function lecture_delete_ok(text), teacher_delete_lecture(uuid) from public, anon;
grant execute on function lecture_delete_ok(text), teacher_delete_lecture(uuid) to authenticated;
