// LLM access layer (Anthropic Claude via the official SDK).
// Every LLM-backed decision in CoursePilot has a deterministic fallback, so the app
// still works (in "offline reasoning" mode) when no API key is configured or a call fails.
import Anthropic from "@anthropic-ai/sdk";
import { trace } from "./state";
import { TOOL_MAP, callTool } from "./tools";
import type { AgentName, SessionState } from "./types";

type BetaMessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type BetaToolResultBlockParam = Anthropic.Beta.Messages.BetaToolResultBlockParam;
type BetaTool = Anthropic.Beta.Messages.BetaTool;

export const MODEL = process.env.COURSEPILOT_MODEL || "claude-opus-5-5";
const EFFORT = (process.env.COURSEPILOT_EFFORT as "low" | "medium" | "high" | undefined) || "low";

let client: Anthropic | null = null;
function getClient() {
  if (!client) client = new Anthropic({ timeout: 45_000, maxRetries: 1 });
  return client;
}

export function llmConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export function llmEnabled(state: SessionState): boolean {
  return llmConfigured() && !state.settings.forceOffline;
}

function baseParams() {
  return {
    model: MODEL,
    // Server-side refusal fallback (routes a declined request to a suitable fallback model)
    betas: ["server-side-fallback-2026-07-01"] as Anthropic.Beta.AnthropicBeta[],
    fallbacks: "default" as const,
  };
}

function textOf(content: Anthropic.Beta.Messages.BetaContentBlock[]): string {
  return content.filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === "text").map((b) => b.text).join("\n").trim();
}

function parseJSONLoose(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error("Model did not return JSON");
  }
}

/** Single structured-output call. Throws on failure so callers can fall back. */
export async function llmJSON<T>(state: SessionState, agent: AgentName, opts: { system: string; prompt: string; schema: Record<string, unknown>; maxTokens?: number }): Promise<T> {
  state.llmCalls++;
  const res = await getClient().beta.messages.create({
    ...baseParams(),
    max_tokens: opts.maxTokens ?? 4000,
    output_config: { effort: EFFORT, format: { type: "json_schema", schema: opts.schema } },
    system: opts.system,
    messages: [{ role: "user", content: opts.prompt }],
  });
  if (res.stop_reason === "refusal") throw new Error("Model declined the request");
  const out = parseJSONLoose(textOf(res.content)) as T;
  trace(state, { agent, type: "thought", title: `${agent} reasoning (LLM)`, data: out });
  return out;
}

/** Free-text call (used for user-facing summaries). */
export async function llmText(state: SessionState, agent: AgentName, opts: { system: string; prompt: string; maxTokens?: number }): Promise<string> {
  state.llmCalls++;
  const res = await getClient().beta.messages.create({
    ...baseParams(),
    max_tokens: opts.maxTokens ?? 3000,
    output_config: { effort: EFFORT },
    system: opts.system,
    messages: [{ role: "user", content: opts.prompt }],
  });
  if (res.stop_reason === "refusal") throw new Error("Model declined the request");
  const t = textOf(res.content);
  if (!t) throw new Error("Empty model response");
  return t;
}

/**
 * Agentic tool-use loop: the model decides which tools to call (and when to stop).
 * Tool calls go through callTool, which enforces per-agent permissions and approval rules.
 * The loop ends when the model stops calling tools or calls the `finishTool`.
 */
export async function llmToolLoop(
  state: SessionState,
  agent: AgentName,
  opts: { system: string; prompt: string; tools: string[]; finishTool?: { name: string; description: string; input_schema: BetaTool["input_schema"] }; maxIters?: number; taskId?: string }
): Promise<{ text: string; finish?: any; toolCalls: number }> {
  const tools: BetaTool[] = opts.tools.map((n) => {
    const t = TOOL_MAP[n];
    return { name: t.name, description: t.description, input_schema: t.input_schema as BetaTool["input_schema"] };
  });
  if (opts.finishTool) tools.push({ name: opts.finishTool.name, description: opts.finishTool.description, input_schema: opts.finishTool.input_schema });

  const messages: BetaMessageParam[] = [{ role: "user", content: opts.prompt }];
  let toolCalls = 0;
  const maxIters = opts.maxIters ?? 5;
  for (let i = 0; i < maxIters; i++) {
    state.llmCalls++;
    const res = await getClient().beta.messages.create({
      ...baseParams(),
      max_tokens: 6000,
      output_config: { effort: EFFORT },
      system: opts.system,
      tools,
      tool_choice: { type: "auto" },
      messages,
    });
    if (res.stop_reason === "refusal") throw new Error("Model declined the request");
    const text = textOf(res.content);
    if (text) trace(state, { agent, type: "thought", title: `${agent} (LLM)`, detail: text.slice(0, 1200), taskId: opts.taskId });
    const uses = res.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use");
    if (res.stop_reason !== "tool_use" || !uses.length) return { text, toolCalls };
    messages.push({ role: "assistant", content: res.content });
    const results: BetaToolResultBlockParam[] = [];
    let finish: any;
    for (const u of uses) {
      if (opts.finishTool && u.name === opts.finishTool.name) {
        finish = u.input;
        results.push({ type: "tool_result", tool_use_id: u.id, content: "received" });
        continue;
      }
      toolCalls++;
      const r = callTool(state, agent, u.name, u.input, opts.taskId);
      results.push({
        type: "tool_result",
        tool_use_id: u.id,
        content: JSON.stringify(r.ok ? r.output : { error: r.error }).slice(0, 12000),
        is_error: !r.ok,
      });
    }
    if (finish !== undefined) return { text, finish, toolCalls };
    messages.push({ role: "user", content: results });
  }
  return { text: "", toolCalls };
}
