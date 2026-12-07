-- الخطوة CQ (تأخير القاعدة 5 ديسمبر 16:15 و16:45 و17:45 الرياض): لوحة الإدارة وشاشة الباركود كانتا تعيدان قراءة
-- 29 جدولًا كاملًا عند كل تغيّر (والباركود كل 8 ثوانٍ)، فانشغلت الاتصالات وانتهت مهلة portal_data وتأخرت مهام pg_cron.
-- مع رقم الإصدار الواحد تُحفظ خريطة {الجدول: آخر رقم غيّره} فتعيد الصفحات قراءة ما تغيّر فقط.
-- أسماء الجداول فقط: لا معرّفات ولا صفوف. ويبقى رفع الرقم مرة واحدة لكل معاملة كما في الخطوة CE.

alter table public.app_data_revision add column if not exists tables jsonb not null default '{}'::jsonb;

create or replace function sama_internal.signal_data_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  seen text := coalesce(current_setting('sama.revision_tables', true), '');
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
    update public.app_data_revision set tables = tables || jsonb_build_object(tg_table_name, version) where id = 1;
  else
    perform set_config('sama.revision_bumped', '1', true);
    update public.app_data_revision
       set version = version + 1, tables = tables || jsonb_build_object(tg_table_name, version + 1)
     where id = 1;
  end if;
  return null;
end $$;
revoke all on function sama_internal.signal_data_change() from public, anon, authenticated;
