import { pool, type Db } from "../db/pool.js";
import { detectLang } from "../ai/offline-nlu.js";
import { logger } from "../lib/logger.js";
import { pushMessage } from "./conversation.service.js";
import { requestMarker, reviewRequestText, type ReviewLang } from "./review.js";

interface Row {
  status: string;
  service: string;
  client_name: string;
  conversation_id: string | null;
  last_client_text: string | null;
}

/**
 * Asks the client of a completed visit to rate it, in the chat and in the language the client writes in.
 * Sent once per visit: a marker line in the chat remembers it. A client with no chat is skipped.
 */
export async function requestReview(appointmentId: string, db: Db = pool): Promise<"sent" | "skipped"> {
  const { rows } = await db.query<Row>(
    `SELECT a.status, s.name AS service, c.display_name AS client_name, cv.conversation_id,
            (SELECT body FROM messages WHERE conversation_id = cv.conversation_id AND sender = 'client'
              ORDER BY message_id DESC LIMIT 1) AS last_client_text
       FROM appointments a
       JOIN services s ON s.service_code = a.service_code
       JOIN clients c ON c.client_id = a.client_id
       LEFT JOIN LATERAL (
         SELECT conversation_id FROM conversations WHERE client_id = a.client_id ORDER BY updated_at DESC LIMIT 1
       ) cv ON TRUE
      WHERE a.appointment_id = $1`,
    [appointmentId],
  );
  const r = rows[0];
  if (!r || r.status !== "Completed" || !r.conversation_id) return "skipped";
  const seen = await db.query(`SELECT 1 FROM messages WHERE conversation_id = $1 AND sender = 'system' AND body LIKE $2 LIMIT 1`, [
    r.conversation_id,
    `Review requested for ${appointmentId} (%`,
  ]);
  if (seen.rowCount) return "skipped";
  const detected = detectLang(r.last_client_text ?? "");
  const lang: ReviewLang = detected === "kk" ? "kk" : detected === "ru" ? "ru" : "en";
  await pushMessage(r.conversation_id, { from: "ai", text: reviewRequestText(lang, r.client_name.split(" ")[0], r.service) }, db);
  await pushMessage(r.conversation_id, { from: "system", text: requestMarker(appointmentId, lang) }, db);
  return "sent";
}

/** Used after a visit is marked Completed: a failed request must never block the status change. */
export async function askForReview(appointmentId: string): Promise<void> {
  try {
    await requestReview(appointmentId);
  } catch (err) {
    logger.warn({ err, appointment: appointmentId }, "review request failed");
  }
}
