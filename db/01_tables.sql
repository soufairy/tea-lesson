-- 01_tables.sql：表と、入れてよい値の決まり
-- Supabase で使う前提（auth.users がある）。新しい環境では 01 → 02 → 03 → 04 の順に実行する

-- 管理者
create table public.admins (
	user_id uuid not null
	, constraint admins_pkey primary key (user_id)
	, constraint admins_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade
);

-- テーマ
create table public.themes (
	id bigint generated always as identity not null
	, name text not null
	, description text not null default ''
	, photo text
	, created_at timestamptz not null default now()
	, details text not null default ''
	, fee integer
	, constraint themes_pkey primary key (id)
	, constraint themes_name_key unique (name)
	, constraint themes_description_check check ((length(description) <= 300))
	, constraint themes_details_check check ((length(details) <= 2000))
	, constraint themes_fee_check check ((fee >= 0))
	, constraint themes_name_check check (((length(trim(both from name)) >= 1) and (length(trim(both from name)) <= 60)))
);

-- テーマの写真
create table public.theme_photos (
	id bigint generated always as identity not null
	, theme_id bigint not null
	, url text not null
	, sort_order integer not null default 0
	, created_at timestamptz not null default now()
	, constraint theme_photos_pkey primary key (id)
	, constraint theme_photos_theme_id_fkey foreign key (theme_id) references public.themes(id) on delete cascade
	, constraint theme_photos_url_check check ((url ~~ 'https://%'))
);

-- 日程
create table public.lessons (
	id bigint generated always as identity not null
	, date date not null
	, capacity integer not null
	, booked integer not null default 0
	, start text not null default '10:00'
	, "end" text not null default '12:00'
	, fee integer not null default 5000
	, is_public boolean not null default true
	, theme_id bigint not null
	, extra boolean not null default false
	, constraint lessons_pkey primary key (id)
	, constraint lessons_theme_id_fkey foreign key (theme_id) references public.themes(id)
	, constraint lessons_capacity_check check ((capacity > 0))
	, constraint lessons_check check (((booked >= 0) and (booked <= capacity)))
);

-- お客様
create table public.customers (
	id bigint generated always as identity not null
	, name text not null
	, memo text not null default ''
	, created_at timestamptz not null default now()
	, line_name text not null default ''
	, phone4 text not null default ''
	, heard text[] not null default '{}'::text[]
	, referrer text not null default ''
	, constraint customers_pkey primary key (id)
	, constraint customers_heard_check check ((heard <@ array['参加したことがある', '友人・知人の紹介', '先生の知り合い', 'Instagram', 'その他']))
	, constraint customers_line_name_check check ((length(line_name) <= 40))
	, constraint customers_memo_check check ((length(memo) <= 500))
	, constraint customers_name_check check (((length(trim(both from name)) >= 1) and (length(trim(both from name)) <= 40)))
	, constraint customers_phone4_check check ((phone4 ~ '^([0-9]{4})?$'))
	, constraint customers_referrer_check check ((length(referrer) <= 60))
);

-- お客様のスマホの登録
create table public.my_devices (
	id bigint generated always as identity not null
	, token text not null
	, customer_id bigint
	, name text not null
	, phone4 text not null
	, line_name text not null default ''
	, wants_page boolean not null default false
	, created_at timestamptz not null default now()
	, heard text[] not null default '{}'::text[]
	, referrer text not null default ''
	, constraint my_devices_pkey primary key (id)
	, constraint my_devices_token_key unique (token)
	, constraint my_devices_customer_id_fkey foreign key (customer_id) references public.customers(id) on delete cascade
	, constraint my_devices_heard_check check ((heard <@ array['参加したことがある', '友人・知人の紹介', '先生の知り合い', 'Instagram', 'その他']))
	, constraint my_devices_line_name_check check ((length(line_name) <= 40))
	, constraint my_devices_name_check check (((length(trim(both from name)) >= 1) and (length(trim(both from name)) <= 40)))
	, constraint my_devices_phone4_check check ((phone4 ~ '^[0-9]{4}$'))
	, constraint my_devices_referrer_check check ((length(referrer) <= 60))
	, constraint my_devices_token_check check ((length(token) = 64))
);

-- お客様専用リンクの鍵（予備）
create table public.customer_links (
	customer_id bigint not null
	, token text not null
	, created_at timestamptz not null default now()
	, constraint customer_links_pkey primary key (customer_id)
	, constraint customer_links_token_key unique (token)
	, constraint customer_links_customer_id_fkey foreign key (customer_id) references public.customers(id) on delete cascade
	, constraint customer_links_token_check check ((length(token) = 64))
);

-- 参加者
create table public.participants (
	id bigint generated always as identity not null
	, lesson_id bigint not null
	, name text not null
	, note text not null default ''
	, created_at timestamptz not null default now()
	, customer_id bigint
	, status text not null default 'confirmed'
	, cancelled_at timestamptz
	, notified boolean not null default false
	, constraint participants_pkey primary key (id)
	, constraint participants_customer_id_fkey foreign key (customer_id) references public.customers(id) on delete set null
	, constraint participants_lesson_id_fkey foreign key (lesson_id) references public.lessons(id) on delete cascade
	, constraint participants_name_check check (((length(trim(both from name)) >= 1) and (length(trim(both from name)) <= 40)))
	, constraint participants_note_check check ((length(note) <= 100))
	, constraint participants_status_check check ((status = any (array['confirmed', 'cancelled'])))
);

-- お申し込み（返事待ち）
create table public.reservations (
	id bigint generated always as identity not null
	, lesson_id bigint not null
	, name text not null
	, note text not null default ''
	, created_at timestamptz not null default now()
	, request_id uuid
	, want_all boolean not null default false
	, line_name text not null default ''
	, customer_id bigint
	, phone4 text not null default ''
	, device_id bigint
	, heard text[] not null default '{}'::text[]
	, referrer text not null default ''
	, constraint reservations_pkey primary key (id)
	, constraint reservations_customer_id_fkey foreign key (customer_id) references public.customers(id) on delete set null
	, constraint reservations_device_id_fkey foreign key (device_id) references public.my_devices(id) on delete set null
	, constraint reservations_lesson_id_fkey foreign key (lesson_id) references public.lessons(id) on delete cascade
	, constraint reservations_heard_check check ((heard <@ array['参加したことがある', '友人・知人の紹介', '先生の知り合い', 'Instagram', 'その他']))
	, constraint reservations_line_name_check check ((length(line_name) <= 40))
	, constraint reservations_name_check check (((length(trim(both from name)) >= 1) and (length(trim(both from name)) <= 40)))
	, constraint reservations_note_check check ((length(note) <= 100))
	, constraint reservations_phone4_check check ((phone4 ~ '^([0-9]{4})?$'))
	, constraint reservations_referrer_check check ((length(referrer) <= 60))
);

-- キャンセルの連絡（返事待ち）
create table public.cancel_requests (
	id bigint generated always as identity not null
	, lesson_id bigint not null
	, name text not null
	, line_name text not null default ''
	, note text not null default ''
	, created_at timestamptz not null default now()
	, participant_id bigint
	, constraint cancel_requests_pkey primary key (id)
	, constraint cancel_requests_lesson_id_fkey foreign key (lesson_id) references public.lessons(id) on delete cascade
	, constraint cancel_requests_participant_id_fkey foreign key (participant_id) references public.participants(id) on delete cascade
	, constraint cancel_requests_line_name_check check ((length(line_name) <= 40))
	, constraint cancel_requests_name_check check (((length(trim(both from name)) >= 1) and (length(trim(both from name)) <= 40)))
	, constraint cancel_requests_note_check check ((length(note) <= 100))
);

-- ご案内
create table public.guide (
	id integer not null default 1
	, flow text not null default ''
	, items text not null default ''
	, access text not null default ''
	, updated_at timestamptz not null default now()
	, constraint guide_pkey primary key (id)
	, constraint guide_access_check check ((length(access) <= 2000))
	, constraint guide_flow_check check ((length(flow) <= 2000))
	, constraint guide_id_check check ((id = 1))
	, constraint guide_items_check check ((length(items) <= 1000))
);

-- やることの済んだ記録
create table public.todo_done (
	id bigint generated always as identity not null
	, kind text not null
	, target text not null
	, done_by uuid default auth.uid()
	, done_at timestamptz not null default now()
	, constraint todo_done_pkey primary key (id)
	, constraint todo_done_done_by_fkey foreign key (done_by) references auth.users(id) on delete set null
	, constraint todo_done_kind_check check ((kind = any (array['invite', 'remind', 'report'])))
	, constraint todo_done_target_check check (((length(target) >= 1) and (length(target) <= 40)))
);

-- 探すのを速くする索引
create unique index cancel_requests_participant_idx on public.cancel_requests (participant_id);
create index lessons_theme_id_idx on public.lessons (theme_id);
create index my_devices_customer_idx on public.my_devices (customer_id);
create index participants_customer_id_idx on public.participants (customer_id);
create index participants_lesson_id_idx on public.participants (lesson_id);
create index reservations_request_idx on public.reservations (request_id);
create index theme_photos_theme_idx on public.theme_photos (theme_id, sort_order);
create index todo_done_kind_target_idx on public.todo_done (kind, target, done_at desc);
