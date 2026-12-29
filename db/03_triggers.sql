-- 03_triggers.sql：表が変わったときに、自動で動かす部品

create trigger cancel_requests_limit
before insert on public.cancel_requests for each row
execute function public.limit_cancel_requests();

create trigger lessons_mark_extra
before insert or update on public.lessons for each row
execute function public.mark_extra();

create trigger lessons_theme_fee
before insert or update of theme_id on public.lessons for each row
execute function public.copy_theme_fee();

create trigger participants_sync_booked
after insert or delete or update of status, lesson_id on public.participants for each row
execute function public.sync_booked();

create trigger reservations_limit
before insert on public.reservations for each row
execute function public.limit_requests();

create trigger themes_fee
after update of fee on public.themes for each row
execute function public.spread_theme_fee();
