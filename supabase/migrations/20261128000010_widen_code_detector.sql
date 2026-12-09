-- Catch phrasings like "Lockbox code for supplies is 9876": allow up to 30
-- characters between the word "code" and the number. Mirrors
-- packages/core/src/access-codes.ts.
create or replace function app.contains_access_code(t text) returns boolean
language sql immutable set search_path = '' as $$
  select t is not null and (
    t ~* '\y(door|front\s*door|back\s*door|lock|keybox|key\s*box|lockbox|lock\s*box|keypad|key\s*pad|gate|entry|garage|smart\s*lock|access)\y[^\n0-9]{0,25}\y(code|pin|combo|combination|passcode)\y[^\n0-9]{0,30}#?[0-9]{3,8}\y'
    or t ~* '#?\y[0-9]{3,8}\y[^\n0-9]{0,20}\y(door|lock|keybox|lockbox|keypad|gate|entry|garage)\s*(code|pin|combo|combination)\y'
  )
$$;
