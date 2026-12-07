-- الخطوة CS (حادثة 7 ديسمبر 18:45–18:58 الرياض): التحديث الحي ببث من القاعدة بدل postgres_changes.
-- كانت خدمة Realtime تقرأ كل ما يُكتب في القاعدة (WAL) لتعرف ما تبلّغ به المتصفحات؛ وهو أكبر مستهلك لوقت المعالج
-- منذ إنشاء المشروع (أكثر من بوابات المتدربين مجتمعة)، ويزداد مع كل إجابة تُحفظ في الاختبار.
-- الآن يرسل المشغّل نفسه رسالة صغيرة (realtime.send) على قناة خاصة عند التغيير فقط:
--   • app-data-revision: {version, tables} — رقم الإصدار وأسماء الجداول فقط (كما كانت تُقرأ من app_data_revision).
--   • live:<محاضرة>: صف حدث قاعة البث نفسه، للمشاركين فيها وحدهم (live_role) وللمسؤول.
-- القنوات خاصة: القراءة بسياسة على realtime.messages، ولا سياسة كتابة، فلا يستطيع أحد إرسال رسالة مزيفة.
-- والجدولان يخرجان من منشور supabase_realtime فيتوقف قراءة WAL كليًا. الاستطلاع الاحتياطي في الواجهة باقٍ.

create schema if not exists sama_internal;

-- إرسال آمن: لا يُفشل أي كتابة في القاعدة إن تعذّر البث (أو لم تكن خدمة Realtime موجودة، كما في اختبارات SQL المحلية)
create or replace function sama_internal.rt_send(p_payload jsonb, p_event text, p_topic text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then return; end if;
  execute 'select realtime.send($1, $2, $3, true)' using p_payload, p_event, p_topic;
exception when others then
  null;
end $$;
revoke all on function sama_internal.rt_send(jsonb, text, text) from public, anon, authenticated;

-- مشغّل الإصدار (الخطوة CQ) + البث
create or replace function sama_internal.signal_data_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  seen text := coalesce(current_setting('sama.revision_tables', true), '');
  r public.app_data_revision;
begin
  if tg_op = 'UPDATE' and new is not distinct from old then return null; end if;
  -- مسودة الاختبار الموقوت: حفظ الإجابات أولًا بأول لا يغيّر ما تعرضه الصفحات الأخرى
  if tg_table_name = 'submissions' and tg_op in ('INSERT', 'UPDATE') then   -- متداخلة: new.status لا يُقيَّم لجداول أخرى
    if to_jsonb(new)->>'status' = 'draft' then return null; end if;
  end if;
  -- كل جدول يُسجَّل مرة واحدة في المعاملة
  if position(',' || tg_table_name || ',' in seen) > 0 then return null; end if;
  perform set_config('sama.revision_tables', seen || ',' || tg_table_name || ',', true);
  if current_setting('sama.revision_bumped', true) = '1' then
    update public.app_data_revision set tables = tables || jsonb_build_object(tg_table_name, version) where id = 1 returning * into r;
  else
    perform set_config('sama.revision_bumped', '1', true);
    update public.app_data_revision
       set version = version + 1, tables = tables || jsonb_build_object(tg_table_name, version + 1)
     where id = 1 returning * into r;
  end if;
  -- تُسلَّم بعد اكتمال المعاملة فقط (رسالة في realtime.messages)، والمعاملة الملغاة لا ترسل شيئًا
  if r.id is not null then
    perform sama_internal.rt_send(jsonb_build_object('version', r.version, 'tables', r.tables), 'rev', 'app-data-revision');
  end if;
  return null;
end $$;
revoke all on function sama_internal.signal_data_change() from public, anon, authenticated;

-- أحداث قاعة البث: الصف نفسه الذي كانت تحمله postgres_changes
create or replace function sama_internal.live_event_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform sama_internal.rt_send(to_jsonb(new), 'ev', 'live:' || new.lecture_id::text);
  return null;
end $$;
revoke all on function sama_internal.live_event_broadcast() from public, anon, authenticated;
drop trigger if exists live_event_broadcast on public.live_events;
create trigger live_event_broadcast after insert on public.live_events
  for each row execute function sama_internal.live_event_broadcast();

-- من يحق له الاستماع للقناة: الإصدار للجميع (رقم وأسماء جداول، مقروء أصلًا من app_data_revision)،
-- وقناة المحاضرة للمسؤول وللمشارك فيها (الشرط نفسه في live_events_read)
create or replace function public.rt_topic_ok(p_topic text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_topic = 'app-data-revision' then return true; end if;
  if p_topic like 'live:%' then
    begin v_id := substr(p_topic, 6)::uuid; exception when others then return false; end;
    return coalesce(is_admin(), false) or live_role(v_id) is not null;
  end if;
  return false;
end $$;
revoke all on function public.rt_topic_ok(text) from public;
grant execute on function public.rt_topic_ok(text) to anon, authenticated;

do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists sama_rt_read on realtime.messages';
    execute $p$create policy sama_rt_read on realtime.messages for select to anon, authenticated
      using (extension = 'broadcast' and public.rt_topic_ok((select realtime.topic())))$p$;
  end if;
  -- لا قراءة WAL بعد الآن لهذين الجدولين
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'app_data_revision') then
    execute 'alter publication supabase_realtime drop table public.app_data_revision';
  end if;
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'live_events') then
    execute 'alter publication supabase_realtime drop table public.live_events';
  end if;
end $$;
