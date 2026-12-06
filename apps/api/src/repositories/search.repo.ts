import type { Db } from "../db/pool.js";

// Global search in the top bar: clients, services and visits of the current
// business. Every query runs in the business's own schema (search_path) and
// takes the text only as a parameter, never glued into the SQL.

export interface ClientHit { id: string; display_name: string; phone: string }
export interface ServiceHit { id: string; name: string; category: string | null; price_kzt: number; duration_min: number }
export interface VisitHit { id: string; start_datetime: string; status: string; master_id: string; client: string; service: string; master: string }

const LIMIT = 6;

/** "50%_off" must match those characters, not act as LIKE wildcards. */
const escapeLike = (q: string) => q.replace(/[\\%_]/g, (ch) => `\\${ch}`);
export const likePattern = (q: string) => `%${escapeLike(q)}%`;

/** Digits of the query, so "8 701 555" finds "+7 701 555 1234". Null if too few to mean a phone. */
export function phoneDigits(q: string): string | null {
  const d = q.replace(/\D/g, "");
  if (d.length < 3) return null;
  // A Kazakh number typed with a leading 8 is stored with +7.
  return d.length >= 4 && d.startsWith("8") ? d.slice(1) : d;
}

export async function searchClients(db: Db, q: string): Promise<ClientHit[]> {
  const { rows } = await db.query<ClientHit>(
    `SELECT client_id AS id, display_name, COALESCE(phone, '') AS phone
       FROM clients
      WHERE display_name ILIKE $1 OR client_id ILIKE $1
         OR ($2::text IS NOT NULL AND regexp_replace(COALESCE(phone, ''), '\\D', '', 'g') LIKE '%' || $2 || '%')
      ORDER BY (display_name ILIKE $3) DESC, display_name
      LIMIT ${LIMIT}`,
    [likePattern(q), phoneDigits(q), `${escapeLike(q)}%`],
  );
  return rows;
}

export async function searchServices(db: Db, q: string): Promise<ServiceHit[]> {
  const { rows } = await db.query<ServiceHit>(
    `SELECT service_code AS id, name, category, price_kzt, duration_min
       FROM services
      WHERE name ILIKE $1 OR service_code ILIKE $1 OR COALESCE(category, '') ILIKE $1
      ORDER BY is_active DESC, name
      LIMIT ${LIMIT}`,
    [likePattern(q)],
  );
  return rows;
}

/** Visits by client, service, master or visit id; newest first. A master sees only his own. */
export async function searchVisits(db: Db, q: string, onlyMaster: string | null): Promise<VisitHit[]> {
  const { rows } = await db.query<VisitHit>(
    `SELECT a.appointment_id AS id, a.start_at AS start_datetime, a.status, a.master_id,
            c.display_name AS client, s.name AS service, m.full_name AS master
       FROM appointments a
       JOIN clients  c ON c.client_id = a.client_id
       JOIN services s ON s.service_code = a.service_code
       JOIN masters  m ON m.master_id = a.master_id
      WHERE (c.display_name ILIKE $1 OR s.name ILIKE $1 OR m.full_name ILIKE $1 OR a.appointment_id ILIKE $1)
        AND ($2::text IS NULL OR a.master_id = $2)
      ORDER BY a.start_at DESC
      LIMIT ${LIMIT}`,
    [likePattern(q), onlyMaster],
  );
  return rows;
}
