-- الخطوة CQ: رقم الإصدار يحمل خريطة الجداول المتغيّرة لتعيد الصفحات قراءة ما تغيّر فقط
\set ON_ERROR_STOP on
create temp table _rv as select version as v0 from public.app_data_revision where id = 1;

-- معاملة واحدة تمس جدولين: رقم واحد جديد، والجدولان يحملانه
begin;
update public.plans set sort = sort + 1 where id = (select id from public.plans order by id limit 1);
update public.programs set name = name || ' ' where id = (select id from public.programs order by id limit 1);
update public.plans set sort = sort + 1 where id = (select id from public.plans order by id limit 1);
commit;
do $$ declare v0 bigint := (select v0 from _rv); r record; begin
  select version, tables into r from public.app_data_revision where id = 1;
  assert r.version = v0 + 1, 'رفع واحد لكل معاملة';
  assert (r.tables->>'plans')::bigint = v0 + 1 and (r.tables->>'programs')::bigint = v0 + 1, 'الجدولان المتغيّران يحملان الرقم الجديد';
end $$;

-- معاملة ثانية لجدول واحد: لا يتغيّر رقم الجدول الآخر
update public.plans set sort = sort - 2 where id = (select id from public.plans order by id limit 1);
do $$ declare v0 bigint := (select v0 from _rv); r record; begin
  select version, tables into r from public.app_data_revision where id = 1;
  assert r.version = v0 + 2, 'معاملة جديدة ترفع الرقم';
  assert (r.tables->>'plans')::bigint = v0 + 2, 'الجدول المتغيّر يحمل الرقم الأحدث';
  assert (r.tables->>'programs')::bigint = v0 + 1, 'الجدول الذي لم يتغيّر يبقى على رقمه';
end $$;

-- تحديث بلا تغيير فعلي لا يرفع شيئًا
update public.plans set sort = sort where id = (select id from public.plans order by id limit 1);
do $$ begin
  assert (select version from public.app_data_revision where id = 1) = (select v0 from _rv) + 2, 'لا رفع بلا تغيير';
  assert has_column_privilege('anon', 'public.app_data_revision', 'tables', 'SELECT'), 'العمود مقروء كالرقم';
  assert not has_table_privilege('anon', 'public.app_data_revision', 'UPDATE'), 'لا كتابة للعامة';
end $$;
update public.programs set name = rtrim(name) where id = (select id from public.programs order by id limit 1);
