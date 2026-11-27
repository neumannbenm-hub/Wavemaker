-- Text-alert consent (Phase 1f). Staff opt in with their own number and a
-- confirmation code texted to them; they can opt out any time, in the app or
-- by replying STOP. Consent history is kept in sms_consent_events.

-- Step 1 (person, in the app): set the number. The worker then texts a code.
create function public.set_sms_phone(p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare pid uuid := app.current_person_id();
begin
  if pid is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'Enter a valid phone number.' using errcode = '22023'; end if;
  insert into public.sms_consents (person_id, phone_e164, status, confirm_code_hash, confirm_expires_at)
    values (pid, p_phone, 'pending', null, null)
  on conflict (person_id) do update set phone_e164 = excluded.phone_e164, status = 'pending',
    confirm_code_hash = null, confirm_expires_at = null;
  insert into public.sms_consent_events (person_id, phone_e164, event, source) values (pid, p_phone, 'requested', 'app');
end $$;

-- Step 2 (person): enter the code they received.
create function public.confirm_sms_opt_in(p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare pid uuid := app.current_person_id(); c public.sms_consents;
begin
  select * into c from public.sms_consents where person_id = pid;
  if not found or c.confirm_code_hash is null or c.confirm_expires_at < now() then return false; end if;
  if c.confirm_code_hash <> encode(extensions.digest(btrim(p_code), 'sha256'), 'hex') then return false; end if;
  update public.sms_consents set status = 'opted_in', opted_in_at = now(), opted_out_at = null, confirm_code_hash = null where id = c.id;
  insert into public.sms_consent_events (person_id, phone_e164, event, source) values (pid, c.phone_e164, 'confirmed', 'app');
  return true;
end $$;

create function public.sms_opt_out() returns void
language plpgsql security definer set search_path = '' as $$
declare pid uuid := app.current_person_id(); c public.sms_consents;
begin
  select * into c from public.sms_consents where person_id = pid;
  if not found then return; end if;
  update public.sms_consents set status = 'opted_out', opted_out_at = now() where id = c.id;
  insert into public.sms_consent_events (person_id, phone_e164, event, source) values (pid, c.phone_e164, 'opted_out', 'app');
end $$;

-- Links in texts: /l/<code>. Only the person the link was made for can follow it.
create function public.resolve_short_link(p_code text) returns text
language sql stable security definer set search_path = '' as $$
  select target_path from public.short_links
  where code = p_code and expires_at > now() and (person_id is null or person_id = app.current_person_id())
$$;

revoke all on function public.set_sms_phone(text), public.confirm_sms_opt_in(text), public.sms_opt_out(), public.resolve_short_link(text) from public, anon;
grant execute on function public.set_sms_phone(text), public.confirm_sms_opt_in(text), public.sms_opt_out(), public.resolve_short_link(text) to authenticated;

-- Quiet-hours preferences already live on user_preferences; people may set
-- their own alert channels (notification_preferences).
