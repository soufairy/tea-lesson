-- 02_functions.sql：業務の決まり（画面から呼ぶ部品と、内側で使う部品）
-- 書き方：フューチャーのSQLコーディング規約（PostgreSQL）に寄せる。予約語は小文字、字下げはタブ、カンマと and は行の頭

-- ========== 内側で使う部品 ==========

-- 管理者かどうか
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
	select exists (
		select
			1
		from
			public.admins
		where
			user_id = (select auth.uid())
	);
$$;

-- お名前の照らし合わせ用（空白と大文字小文字の違いをなくす）
create or replace function public.plain_name(t text) returns text
language sql immutable set search_path = '' as $$
	select lower(regexp_replace(coalesce(t, ''), '[[:space:]　]', '', 'g'))
$$;

-- 鍵から、お客様を探す
create or replace function public.customer_of(p_token text) returns bigint
language sql stable set search_path = '' as $$
	select
		coalesce(
			(select customer_id from public.customer_links where token = p_token)
			, (select customer_id from public.my_devices where token = p_token)
		)
$$;

-- スマホを確認待ちとして登録し、鍵を返す
create or replace function public.new_device(
	p_name text
	, p_phone4 text
	, p_line text
	, p_wants boolean
) returns text
language plpgsql set search_path = '' as $$
declare
	k text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
	if length(public.plain_name(p_name)) not between 2 and 40
		or length(trim(p_name)) > 40
	then
		raise exception 'お名前をフルネームで入れてください';
	end if;
	if coalesce(p_phone4, '') !~ '^[0-9]{4}$' then
		raise exception '電話番号の下4桁を、数字4つで入れてください';
	end if;
	-- いたずら対策：確認待ちがたまりすぎたら止める
	if (select count(*) from public.my_devices where customer_id is null) >= 200 then
		raise exception '受付が混み合っています。LINEでご連絡ください';
	end if;
	insert into public.my_devices (
		token
		, name
		, phone4
		, line_name
		, wants_page
	) values (
		k
		, trim(p_name)
		, p_phone4
		, left(trim(coalesce(p_line, '')), 40)
		, p_wants
	);
	return k;
end $$;

-- ========== お客様の画面から呼ぶ部品 ==========

-- マイページ（鍵の持ち主の分だけを返す）
create or replace function public.my_page(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
	c public.customers;
	d public.my_devices;
begin
	select * into c from public.customers where id = public.customer_of(p_token);
	if c.id is null then
		-- 確認待ち：自分がこのスマホから送った申し込みだけを返す（予約や会場は返さない）
		select * into d from public.my_devices where token = p_token;
		if d.id is null then
			return null;
		end if;
		return jsonb_build_object(
			'pending', true
			, 'name', d.name
			, 'wants_page', d.wants_page
			, 'bookings', '[]'::jsonb
			, 'requests', coalesce((
				select
					jsonb_agg(jsonb_build_object(
						'date', l.date
						, 'theme', t.name
						, 'want_all', r.want_all
						, 'request_id', r.request_id
					) order by l.date)
				from
					public.reservations r
				join public.lessons l on l.id = r.lesson_id
				join public.themes t on t.id = l.theme_id
				where
					r.device_id = d.id
			), '[]'::jsonb)
		);
	end if;
	return jsonb_build_object(
		'pending', false
		, 'name', c.name
		, 'access', case
			when exists (
				select
					1
				from
					public.participants p
				join public.lessons l on l.id = p.lesson_id
				where
					p.customer_id = c.id
				and p.status = 'confirmed'
				and l.date >= (now() at time zone 'Asia/Tokyo')::date
			)
			then (select g.access from public.guide g where g.id = 1)
		end
		, 'bookings', coalesce((
			select
				jsonb_agg(jsonb_build_object(
					'id', p.id
					, 'date', l.date
					, 'start', l.start
					, 'end', l."end"
					, 'fee', l.fee
					, 'theme', t.name
					, 'status', p.status
					, 'cancel_pending', exists (
						select
							1
						from
							public.cancel_requests q
						where
							q.participant_id = p.id
					)
				) order by l.date)
			from
				public.participants p
			join public.lessons l on l.id = p.lesson_id
			join public.themes t on t.id = l.theme_id
			where
				p.customer_id = c.id
		), '[]'::jsonb)
		, 'requests', coalesce((
			select
				jsonb_agg(jsonb_build_object(
					'date', l.date
					, 'theme', t.name
					, 'want_all', r.want_all
					, 'request_id', r.request_id
				) order by l.date)
			from
				public.reservations r
			join public.lessons l on l.id = r.lesson_id
			join public.themes t on t.id = l.theme_id
			where
				r.customer_id = c.id
		), '[]'::jsonb)
	);
end $$;

-- 申し込み（登録済み、または確認待ちのスマホから）
create or replace function public.my_request(
	p_token text
	, p_lessons bigint[]
	, p_want_all boolean
	, p_note text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
	c public.customers;
	d public.my_devices;
	lid bigint;
	rq uuid := gen_random_uuid();
	day text;
begin
	select * into c from public.customers where id = public.customer_of(p_token);
	if c.id is null then
		select * into d from public.my_devices where token = p_token;
		if d.id is null then
			raise exception 'お名前と電話番号の下4桁を入れて、もう一度お申し込みください';
		end if;
	end if;
	if coalesce(cardinality(p_lessons), 0) not between 1 and 20 then
		raise exception '日にちを選んでください';
	end if;
	for lid in select distinct unnest(p_lessons) loop
		select
			to_char(l.date, 'FMMM"月"FMDD"日"')
		into day
		from
			public.lessons l
		where
			l.id = lid
		and l.is_public
		and l.booked < l.capacity
		and l.date >= (now() at time zone 'Asia/Tokyo')::date;
		if day is null then
			raise exception '受付が終わった日が含まれています。選び直してください';
		end if;
		if c.id is not null
			and exists (
				select
					1
				from
					public.participants p
				where
					p.lesson_id = lid
				and p.customer_id = c.id
				and p.status = 'confirmed'
			)
		then
			raise exception '%は、すでにご予約済みです', day;
		end if;
		if exists (
			select
				1
			from
				public.reservations r
			where
				r.lesson_id = lid
			and (r.customer_id = c.id or r.device_id = d.id)
		)
		then
			raise exception '%は、すでにお申し込み済みです。お返事をお待ちください', day;
		end if;
		insert into public.reservations (
			lesson_id
			, name
			, line_name
			, phone4
			, note
			, request_id
			, want_all
			, customer_id
			, device_id
			, heard
			, referrer
		)
		values (
			lid
			, coalesce(c.name, d.name)
			, coalesce(c.line_name, d.line_name)
			, coalesce(c.phone4, d.phone4)
			, left(coalesce(p_note, ''), 100)
			, rq
			, coalesce(p_want_all, false)
			, c.id
			, d.id
			, coalesce(d.heard, '{}')
			, coalesce(d.referrer, '')
		);
	end loop;
end $$;

-- はじめての申し込み（その場でマイページの鍵もできる）
create or replace function public.apply_lessons(
	p_name text
	, p_phone4 text
	, p_line text
	, p_lessons bigint[]
	, p_want_all boolean
	, p_note text
	, p_heard text[]
	, p_referrer text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
	k text;
	who text := trim(coalesce(p_referrer, ''));
begin
	if coalesce(cardinality(p_heard), 0) not between 1 and 5
		or not p_heard <@ array['参加したことがある', '友人・知人の紹介', '先生の知り合い', 'Instagram', 'その他']
	then
		raise exception 'どこでお知りになったかを選んでください';
	end if;
	if '参加したことがある' = any (p_heard) then
		who := '';
	elsif length(who) not between 1 and 60 then
		raise exception 'ご紹介者のお名前、または先生とのつながりを、60文字までで入れてください';
	end if;
	k := public.new_device(p_name, p_phone4, p_line, false);
	update public.my_devices
	set
		heard = p_heard
		, referrer = who
	where
		token = k;
	perform public.my_request(k, p_lessons, p_want_all, p_note);
	return k;
end $$;

-- マイページの登録（すでに予約のある方）
create or replace function public.register_my_page(
	p_name text
	, p_phone4 text
	, p_line text
) returns text
language plpgsql security definer set search_path = '' as $$
begin
	return public.new_device(p_name, p_phone4, p_line, true);
end $$;

-- キャンセルの連絡（開催の2週間前まで）
create or replace function public.my_cancel(
	p_token text
	, p_bookings bigint[]
	, p_note text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
	c public.customers;
	n integer;
begin
	select * into c from public.customers where id = public.customer_of(p_token);
	if c.id is null then
		raise exception 'マイページの登録が見つかりません。LINEでご連絡ください';
	end if;
	if coalesce(cardinality(p_bookings), 0) not between 1 and 20 then
		raise exception 'レッスンを選んでください';
	end if;
	insert into public.cancel_requests (
		lesson_id
		, name
		, line_name
		, note
		, participant_id
	)
	select
		p.lesson_id
		, c.name
		, c.line_name
		, left(coalesce(p_note, ''), 100)
		, p.id
	from
		public.participants p
	join public.lessons l on l.id = p.lesson_id
	where
		p.id = any (p_bookings)
	and p.customer_id = c.id
	and p.status = 'confirmed'
	and l.date >= (now() at time zone 'Asia/Tokyo')::date + 14
	on conflict (participant_id) do nothing;
	get diagnostics n = row_count;
	if n = 0 then
		raise exception 'このページからは受け付けられませんでした。LINEで直接ご連絡ください';
	end if;
end $$;

-- ========== 管理画面から呼ぶ部品 ==========

-- スマホの登録を、本人と確かめてお客様と結びつける（cid が空なら新しいお客様）
create or replace function public.approve_device(
	did bigint
	, cid bigint default null
) returns bigint
language plpgsql set search_path = '' as $$
declare
	d record;
	c bigint := cid;
begin
	if not public.is_admin() then
		raise exception '管理者だけが使えます';
	end if;
	select
		id
		, customer_id
		, name
		, phone4
		, line_name
		, heard
		, referrer
	into d
	from
		public.my_devices
	where
		id = did;
	if d.id is null then
		raise exception 'この登録は見つかりません';
	end if;
	if d.customer_id is not null then
		return d.customer_id;
	end if;
	if c is null then
		insert into public.customers (
			name
			, line_name
			, phone4
			, heard
			, referrer
		) values (
			d.name
			, d.line_name
			, d.phone4
			, d.heard
			, d.referrer
		)
		returning id into c;
	else
		-- 未登録の項目だけを補う（登録済みの内容は書き換えない）
		update public.customers
		set
			line_name = case when line_name = '' then d.line_name else line_name end
			, phone4 = case when phone4 = '' then d.phone4 else phone4 end
			, heard = case when heard = '{}' then d.heard else heard end
			, referrer = case when referrer = '' then d.referrer else referrer end
		where
			id = c;
		if not found then
			raise exception 'お客様が見つかりません';
		end if;
	end if;
	update public.my_devices
	set
		customer_id = c
		, wants_page = false
	where
		id = did;
	update public.reservations
	set
		customer_id = c
	where
		device_id = did;
	return c;
end $$;

-- 申し込みを確定する
create or replace function public.approve_reservation(
	rid bigint
	, cid bigint default null
) returns void
language plpgsql set search_path = '' as $$
declare
	r public.reservations;
	c bigint;
begin
	select * into r from public.reservations where id = rid;
	if r.id is null then
		raise exception 'この申し込みは処理済みです';
	end if;
	c := coalesce(r.customer_id, cid);
	if r.customer_id is null and r.device_id is not null then
		c := public.approve_device(r.device_id, cid);
	elsif c is null then
		insert into public.customers (
			name
			, line_name
			, phone4
		) values (
			r.name
			, r.line_name
			, r.phone4
		)
		returning id into c;
	end if;
	delete from public.reservations where id = rid;
	if not found then
		raise exception 'この申し込みは処理済みです';
	end if;
	insert into public.participants (
		lesson_id
		, name
		, note
		, customer_id
		, notified
	) values (
		r.lesson_id
		, r.name
		, r.note
		, c
		, false
	);
	if not r.want_all and r.request_id is not null then
		delete from public.reservations where request_id = r.request_id;
	end if;
end $$;

-- キャンセルの連絡を受けて、参加を取り消す
create or replace function public.approve_cancel(
	rid bigint
	, pid bigint
) returns void
language plpgsql set search_path = '' as $$
declare
	r public.cancel_requests;
begin
	delete from public.cancel_requests where id = rid returning * into r;
	if r.id is null then
		raise exception 'この連絡は処理済みです';
	end if;
	update public.participants
	set
		status = 'cancelled'
		, cancelled_at = now()
	where
		id = pid
	and lesson_id = r.lesson_id
	and status = 'confirmed';
	if not found then
		raise exception 'キャンセルにする参加者が見つかりません';
	end if;
end $$;

-- お客様専用リンクの鍵を作る（作り直すと、前の鍵は使えなくなる）
create or replace function public.issue_customer_link(cid bigint) returns text
language sql set search_path = '' as $$
	insert into public.customer_links (
		customer_id
		, token
	)
	values (
		cid
		, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
	)
	on conflict (customer_id) do update
	set
		token = excluded.token
		, created_at = now()
	returning token
$$;

-- 参加者のお名前を、1日分まとめて入れる
create or replace function public.register_names(
	lid bigint
	, names text[]
) returns integer
language plpgsql set search_path = '' as $$
declare
	nm text;
	c bigint;
	hits integer;
	pid bigint;
	n integer := 0;
begin
	if not public.is_admin() then
		raise exception '管理者だけが使えます';
	end if;
	foreach nm in array names loop
		nm := trim(nm);
		if public.plain_name(nm) = '' then
			continue;
		end if;
		if length(nm) > 40 then
			raise exception 'お名前は40文字までです：%', left(nm, 20);
		end if;
		select
			count(*)
			, min(id)
		into hits, c
		from
			public.customers
		where
			public.plain_name(name) = public.plain_name(nm);
		if hits > 1 then
			raise exception '「%」さんはお客様一覧に%人います。この方だけ1人ずつ登録してください', nm, hits;
		end if;
		if hits = 0 then
			insert into public.customers (name) values (nm) returning id into c;
		end if;
		if exists (
			select
				1
			from
				public.participants
			where
				lesson_id = lid
			and customer_id = c
			and status = 'confirmed'
		)
		then
			raise exception '「%」さんは、この日にすでに入っています', nm;
		end if;
		select
			min(id)
		into pid
		from
			public.participants
		where
			lesson_id = lid
		and customer_id is null
		and name = '（名前未登録）'
		and status = 'confirmed';
		if pid is not null then
			update public.participants
			set
				name = nm
				, customer_id = c
				, notified = true
			where
				id = pid;
		else
			insert into public.participants (
				lesson_id
				, name
				, customer_id
				, notified
			) values (
				lid
				, nm
				, c
				, true
			);
		end if;
		n := n + 1;
	end loop;
	return n;
end $$;

-- ========== 自動で動く部品（03_triggers.sql から呼ばれる） ==========

-- 申込数を数え直す。定員を超えるなら断る
create or replace function public.sync_booked() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
	lid bigint := case when tg_op = 'DELETE' then old.lesson_id else new.lesson_id end;
	seats integer;
	people integer;
begin
	-- 数え終わるまで、この予定の行をほかの追加に触らせない（同時に最後の1席を取り合っても片方だけ通る）
	select capacity into seats from public.lessons where id = lid for no key update;
	select count(*) into people from public.participants where lesson_id = lid and status = 'confirmed';
	if tg_op <> 'DELETE' and new.status = 'confirmed' and people > seats then
		raise exception '満席のため追加できません';
	end if;
	update public.lessons set booked = people where id = lid;
	if tg_op = 'UPDATE' and old.lesson_id <> new.lesson_id then
		update public.lessons
		set
			booked = (
				select
					count(*)
				from
					public.participants
				where
					lesson_id = old.lesson_id
				and status = 'confirmed'
			)
		where
			id = old.lesson_id;
	end if;
	return coalesce(new, old);
end $$;

-- 満席になったら印を付ける（そのあと空きが出ると「追加募集」になる）
create or replace function public.mark_extra() returns trigger
language plpgsql set search_path = '' as $$
begin
	if new.booked >= new.capacity then
		new.extra := true;
	end if;
	return new;
end $$;

-- 予定を足したとき、テーマの料金を写す
create or replace function public.copy_theme_fee() returns trigger
language plpgsql set search_path = '' as $$
begin
	if tg_op = 'INSERT'
		or (new.theme_id <> old.theme_id and new.date >= (now() at time zone 'Asia/Tokyo')::date)
	then
		new.fee := coalesce((select fee from public.themes where id = new.theme_id), new.fee);
	end if;
	return new;
end $$;

-- テーマの料金を変えたとき、今日からの予定だけ書き換える
create or replace function public.spread_theme_fee() returns trigger
language plpgsql set search_path = '' as $$
begin
	if new.fee is not null and new.fee is distinct from old.fee then
		update public.lessons
		set
			fee = new.fee
		where
			theme_id = new.id
		and date >= (now() at time zone 'Asia/Tokyo')::date;
	end if;
	return new;
end $$;

-- いたずら対策：1つの日程への申し込みは20件まで
create or replace function public.limit_requests() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if (select count(*) from public.reservations where lesson_id = new.lesson_id) >= 20 then
		raise exception '受付が混み合っています。LINEでご連絡ください';
	end if;
	return new;
end $$;

-- いたずら対策：1つの日程へのキャンセルの連絡は20件まで
create or replace function public.limit_cancel_requests() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
	if (select count(*) from public.cancel_requests where lesson_id = new.lesson_id) >= 20 then
		raise exception '受付が混み合っています。LINEでご連絡ください';
	end if;
	return new;
end $$;
