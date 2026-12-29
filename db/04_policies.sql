-- 04_policies.sql：誰に、何を見せてよいか
-- anon＝ログインしていない人（お客様）、authenticated＝ログインした人（管理者だけ。is_admin() でも確かめる）
-- admins には決まりを1つも作らない＝画面からは誰も読めない

alter table public.admins enable row level security;
alter table public.themes enable row level security;
alter table public.theme_photos enable row level security;
alter table public.lessons enable row level security;
alter table public.customers enable row level security;
alter table public.my_devices enable row level security;
alter table public.customer_links enable row level security;
alter table public.participants enable row level security;
alter table public.reservations enable row level security;
alter table public.cancel_requests enable row level security;
alter table public.guide enable row level security;
alter table public.todo_done enable row level security;

create policy "admins delete cancel requests" on public.cancel_requests
for delete to authenticated
using (public.is_admin());

create policy "admins read cancel requests" on public.cancel_requests
for select to authenticated
using (public.is_admin());

create policy "admins manage customer links" on public.customer_links
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "admins manage customers" on public.customers
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "admins read guide" on public.guide
for select to authenticated
using (public.is_admin());

create policy "admins update guide" on public.guide
for update to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "read guide" on public.guide
for select to anon
using (true);

create policy "admin delete" on public.lessons
for delete to authenticated
using (public.is_admin());

create policy "admin insert" on public.lessons
for insert to authenticated
with check (public.is_admin());

create policy "admin read" on public.lessons
for select to authenticated
using (public.is_admin());

create policy "admin update" on public.lessons
for update to authenticated
using (public.is_admin());

create policy "read lessons" on public.lessons
for select to anon
using (is_public);

create policy "admins manage my_devices" on public.my_devices
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "admins manage participants" on public.participants
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "admins delete requests" on public.reservations
for delete to authenticated
using (public.is_admin());

create policy "admins read requests" on public.reservations
for select to authenticated
using (public.is_admin());

create policy "admins update requests" on public.reservations
for update to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "admins manage theme photos" on public.theme_photos
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "read public theme photos" on public.theme_photos
for select to anon
using (exists (
	select
		1
	from
		public.lessons l
	where
		l.theme_id = theme_photos.theme_id
	and l.is_public
));

create policy "admins manage themes" on public.themes
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "read public themes" on public.themes
for select to anon
using (exists (
	select
		1
	from
		public.lessons l
	where
		l.theme_id = themes.id
	and l.is_public
));

create policy "admins manage todo_done" on public.todo_done
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

-- 写真の保管場所（バケット lesson-photos。見るのは誰でも、足すのは管理者だけ）
create policy "admins add lesson photos" on storage.objects
for insert to authenticated
with check (bucket_id = 'lesson-photos' and public.is_admin());

-- ========== 触ってよい範囲（まず全部外してから、必要な分だけ渡す） ==========
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

grant select, delete on public.cancel_requests to authenticated;
grant select, insert, delete, update on public.customer_links to authenticated;
grant select, insert, delete, update on public.customers to authenticated;
grant select on public.guide to authenticated;
grant select on public.lessons to anon;
grant select, insert, delete on public.lessons to authenticated;
grant delete on public.my_devices to authenticated;
grant select, insert, delete on public.participants to authenticated;
grant select, delete on public.reservations to authenticated;
grant select on public.theme_photos to anon;
grant select, insert, delete, update on public.theme_photos to authenticated;
grant select on public.themes to anon;
grant select, insert, delete, update on public.themes to authenticated;
grant select, insert, delete on public.todo_done to authenticated;
grant select (id, flow, items) on public.guide to anon;
grant update (flow, items, access, updated_at) on public.guide to authenticated;
grant update (date, capacity, booked, start, "end", fee, is_public, theme_id, extra) on public.lessons to authenticated;
grant select (id, customer_id, name, phone4, line_name, wants_page, created_at, heard, referrer) on public.my_devices to authenticated;
grant update (customer_id, wants_page) on public.my_devices to authenticated;
grant update (name, note, customer_id, status, cancelled_at, notified) on public.participants to authenticated;
grant update (customer_id) on public.reservations to authenticated;

grant execute on function public.apply_lessons(text, text, text, bigint[], boolean, text, text[], text) to anon, authenticated;
grant execute on function public.approve_cancel(bigint, bigint) to authenticated;
grant execute on function public.approve_device(bigint, bigint) to authenticated;
grant execute on function public.approve_reservation(bigint, bigint) to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.issue_customer_link(bigint) to authenticated;
grant execute on function public.my_cancel(text, bigint[], text) to anon, authenticated;
grant execute on function public.my_page(text) to anon, authenticated;
grant execute on function public.my_request(text, bigint[], boolean, text) to anon, authenticated;
grant execute on function public.plain_name(text) to authenticated;
grant execute on function public.register_my_page(text, text, text) to anon, authenticated;
grant execute on function public.register_names(bigint, text[]) to authenticated;
