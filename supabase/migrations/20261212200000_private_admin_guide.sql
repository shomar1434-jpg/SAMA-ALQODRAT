-- الخطوة CU (طلب المالك 12 ديسمبر): «دليل المالك ومدير النظام» لم يعد صفحة عامة.
-- يُحفظ ملفًا واحدًا (admin.html بصور مضمّنة) في حاوية خاصة guides:
--   القراءة للمالك ومدير النظام الكامل فقط (لا المسؤول العادي ولا غيره)، والرفع والاستبدال والحذف للمالك وحده.
-- لا جداول ولا بيانات تتغير؛ حاوية جديدة وسياساتها فقط.

create or replace function guide_object_ok(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_name = 'admin.html' and is_full_admin();
$$;
create or replace function guide_upload_ok(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_name = 'admin.html' and is_owner();
$$;
revoke execute on function guide_object_ok(text), guide_upload_ok(text) from public, anon;
grant execute on function guide_object_ok(text), guide_upload_ok(text) to authenticated;   -- تُستعمل في سياسات الحاوية

do $$ begin
  if to_regclass('storage.objects') is not null then
    insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
      values ('guides', 'guides', false, 10485760, array['text/html'])
      on conflict (id) do update set public = false, file_size_limit = 10485760, allowed_mime_types = array['text/html'];
    drop policy if exists guides_read on storage.objects;
    create policy guides_read on storage.objects for select to authenticated
      using (bucket_id = 'guides' and public.guide_object_ok(name));
    drop policy if exists guides_upload on storage.objects;
    create policy guides_upload on storage.objects for insert to authenticated
      with check (bucket_id = 'guides' and public.guide_upload_ok(name));
    drop policy if exists guides_update on storage.objects;
    create policy guides_update on storage.objects for update to authenticated
      using (bucket_id = 'guides' and public.guide_upload_ok(name)) with check (bucket_id = 'guides' and public.guide_upload_ok(name));
    drop policy if exists guides_delete on storage.objects;
    create policy guides_delete on storage.objects for delete to authenticated
      using (bucket_id = 'guides' and public.guide_upload_ok(name));
  end if;
end $$;
