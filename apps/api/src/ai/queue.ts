// Pure rule for the AI runner's queued second run, kept apart so it is easy to test.

type Msg = { from: string };

/**
 * A run that was queued while another run was answering only goes ahead when
 * something arrived after the AI's last reply (a client message, a CRM note
 * such as a payment). When the chat already ends with the AI's own reply or
 * payment button, the first run has answered everything: a second run would
 * only see "[CRM note]: continue..." and could write an internal note to the client.
 */
export function hasNewInput(messages: readonly Msg[]): boolean {
  const last = messages[messages.length - 1];
  return !!last && last.from !== "ai" && last.from !== "pay";
}
