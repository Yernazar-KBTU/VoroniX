import { config } from "../config.js";
import { pool } from "../db/pool.js";
import type { Conversation } from "../domain/types.js";
import { currentTenant } from "../tenancy/context.js";
import { toTurns } from "./claude-agent.js";
import { loadSnapshot, systemPrompt } from "./context.js";
import type { AgentContext, AgentEngine, AgentReply } from "./engine.js";
import { TOOL_SPECS, runTool, type ToolCallLog } from "./tools.js";
import { createGeminiInteraction, geminiInteractionText, type GeminiStep } from "../lib/gemini-api.js";

function geminiSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(geminiSchema);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([key]) => key !== "additionalProperties")
      .map(([key, item]) => [key, geminiSchema(item)]),
  );
}

const tools = TOOL_SPECS.map((tool) => ({
  type: "function",
  name: tool.name,
  description: tool.description,
  parameters: geminiSchema(tool.input_schema),
}));

/** Gemini AI administrator using the same CRM prompt and validated booking tools as Claude. */
export class GeminiAgent implements AgentEngine {
  readonly name = `gemini:${config.GEMINI_MODEL}`;

  constructor(private readonly apiKey: string) {}

  async reply(conv: Conversation, ctx: AgentContext): Promise<AgentReply> {
    const snapshot = await loadSnapshot(pool);
    const system = await systemPrompt(pool, snapshot, conv);
    const turns = await toTurns(conv);
    const transcript = turns
      .map((turn) => `${turn.role === "user" ? "Client" : "Assistant"}: ${String(turn.content)}`)
      .join("\n\n");
    const history: unknown[] = [{ type: "user_input", content: transcript }];
    const toolCalls: ToolCallLog[] = [];
    const usage = { input_tokens: 0, output_tokens: 0 };

    for (let round = 0; round < config.AI_MAX_TOOL_ROUNDS; round++) {
      ctx.progress(round === 0 ? "Thinking…" : "Writing…");
      const interaction = await createGeminiInteraction(
        this.apiKey,
        { input: history, system_instruction: system, tools, store: false },
        ctx.signal,
      );
      usage.input_tokens += interaction.usage?.input_tokens ?? interaction.usage?.total_input_tokens ?? 0;
      usage.output_tokens += interaction.usage?.output_tokens ?? interaction.usage?.total_output_tokens ?? 0;
      const steps = interaction.steps ?? [];
      const calls = steps.filter((step) => step.type === "function_call");
      if (!calls.length) {
        const text = geminiInteractionText(interaction);
        if (!text) throw new Error("Gemini returned no text for the reply");
        return { text, toolCalls, usage };
      }

      history.push(...steps);
      for (const call of calls) {
        if (!call.name || !call.id) continue;
        const { result, log } = await runTool(call.name, call.arguments, {
          conversationId: conv.id,
          progress: ctx.progress,
        });
        toolCalls.push(log);
        history.push({
          type: "function_result",
          name: call.name,
          call_id: call.id,
          result: [{ type: "text", text: JSON.stringify(result) }],
        } satisfies GeminiStep);
      }
    }
    throw new Error(`Gemini did not finish within ${config.AI_MAX_TOOL_ROUNDS} tool rounds for ${currentTenant()?.id ?? "this business"}`);
  }
}
