-- Links in alerts point at a decision on its home page (e.g. /jobs/<id>#decision-<id>).
alter table public.short_links drop constraint short_links_target_path_check;
alter table public.short_links add constraint short_links_target_path_check
  check (target_path ~ '^/[A-Za-z0-9/_?=&%.#-]*$' and target_path !~ '^//');
