import { config } from "../config.js";

export interface GeminiStep {
  type: string;
  id?: string;
  name?: string;
  arguments?: unknown;
  content?: unknown;
  call_id?: string;
  result?: unknown;
  [key: string]: unknown;
}

export interface GeminiInteraction {
  id?: string;
  model?: string;
  output_text?: string;
  steps?: GeminiStep[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    total_input_tokens?: number;
    total_output_tokens?: number;
  };
}

/** Calls Google's Gemini Interactions API without exposing the API key to the browser. */
export async function createGeminiInteraction(
  apiKey: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<GeminiInteraction> {
  const primaryModel = typeof body.model === "string" ? body.model : config.GEMINI_MODEL;
  const request = (model: string) => fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey,
      "Api-Revision": "2026-05-20",
    },
    body: JSON.stringify({ ...body, model }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(15_000),
  });
  let response = await request(primaryModel);
  if (response.status === 503 && config.GEMINI_FALLBACK_MODEL !== primaryModel) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    response = await request(config.GEMINI_FALLBACK_MODEL);
  }
  const data = (await response.json().catch(() => ({}))) as GeminiInteraction & { error?: { message?: string } };
  if (!response.ok) throw new Error(data.error?.message?.slice(0, 240) || `Google Gemini API answered ${response.status}`);
  return data;
}

export function geminiInteractionText(interaction: GeminiInteraction): string {
  if (interaction.output_text?.trim()) return interaction.output_text.trim();
  return (interaction.steps ?? [])
    .filter((step) => step.type === "model_output" || step.type === "text")
    .flatMap((step) => {
      if (typeof step.content === "string") return [step.content];
      if (!Array.isArray(step.content)) return [];
      return step.content.flatMap((part) => {
        if (!part || typeof part !== "object") return [];
        const text = (part as { type?: unknown; text?: unknown }).text;
        return typeof text === "string" ? [text] : [];
      });
    })
    .join("")
    .trim();
}
