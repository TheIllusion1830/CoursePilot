import { NextResponse } from "next/server";
import { handleEvent } from "@/lib/engine";
import { newSession } from "@/lib/state";
import { llmConfigured, MODEL } from "@/lib/llm";
import type { AgentEvent, SessionState } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  return NextResponse.json({ llm: llmConfigured(), model: llmConfigured() ? MODEL : null });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { state?: SessionState; event: AgentEvent; settings?: Partial<SessionState["settings"]> };
    const state = body.state ?? newSession(body.settings);
    if (body.settings) state.settings = { ...state.settings, ...body.settings };
    const next = await handleEvent(state, body.event);
    return NextResponse.json({ state: next });
  } catch (e: any) {
    console.error(e);
    return NextResponse.json({ error: String(e?.message ?? e) }, { status: 500 });
  }
}
