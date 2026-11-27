import type { PgBoss } from "pg-boss";

/**
 * The worker talks to the database through pg-boss's connection pool (the
 * same DATABASE_URL), so no extra database library is needed. This
 * connection is server-side only and bypasses row-level security, so every
 * function here must check permissions itself.
 */
export type Sql = <T = Record<string, unknown>>(text: string, values?: unknown[]) => Promise<T[]>;

export function makeSql(boss: PgBoss): Sql {
  return async <T,>(text: string, values: unknown[] = []) => {
    const res = await boss.getDb().executeSql(text, values);
    return res.rows as T[];
  };
}

export async function isOwner(sql: Sql, personId: string): Promise<boolean> {
  const rows = await sql<{ ok: boolean }>(
    `select exists (select 1 from public.memberships where person_id = $1 and role = 'owner' and all_properties and archived_at is null) as ok`,
    [personId],
  );
  return Boolean(rows[0]?.ok);
}

export async function getSetting<T>(sql: Sql, key: string, fallback: T): Promise<T> {
  const rows = await sql<{ value: T }>(`select value from public.settings where key = $1`, [key]);
  return rows[0]?.value ?? fallback;
}
