import type { AgentMessage, AgentName, Evidence, SessionState, Settings, TraceEvent } from "./types";
import { getChunk } from "./rag";

let counter = 0;
export function uid(prefix: string): string {
  counter = (counter + 1) % 1e9;
  return `${prefix}-${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export const now = () => new Date().toISOString();

export const DEFAULT_SETTINGS: Settings = { forceOffline: false, seatApiFailure: "none", registrationConflict: false };

export function newSession(settings?: Partial<Settings>): SessionState {
  return {
    id: uid("sess"),
    createdAt: now(),
    status: "idle",
    profile: { interests: [], mustInclude: [], exclude: [], constraints: { daysOff: [] }, term: "Spring 2027", assumptions: [] },
    missing: [],
    tasks: [],
    planVersion: 0,
    revisions: [],
    blackboard: { candidates: [], prereqOverrides: {}, cancelledSections: [], liveSeats: {}, policyNotes: [], scheduleOptions: [], emails: [], avoidPairs: [], criticRounds: 0 },
    evidence: [],
    conflicts: [],
    messages: [],
    trace: [],
    agentMessages: [],
    settings: { ...DEFAULT_SETTINGS, ...settings },
    stepCount: 0,
    llmCalls: 0,
  };
}

export function trace(state: SessionState, ev: Omit<TraceEvent, "id" | "at">): TraceEvent {
  const e: TraceEvent = { id: uid("ev"), at: now(), ...ev };
  // keep payloads bounded so the serialised session stays small
  if (e.data !== undefined) {
    const s = JSON.stringify(e.data);
    if (s && s.length > 4000) e.data = JSON.parse(JSON.stringify({ truncated: true, preview: s.slice(0, 3800) }));
  }
  state.trace.push(e);
  return e;
}

export function sendAgentMessage(state: SessionState, from: AgentName, to: AgentName, content: string) {
  const m: AgentMessage = { from, to, content, at: now() };
  state.agentMessages.push(m);
  trace(state, { agent: from, type: "handoff", title: `${from} → ${to}`, detail: content });
}

export function addEvidence(state: SessionState, chunkId: string, score: number, agent: AgentName): Evidence | undefined {
  const ch = getChunk(chunkId);
  if (!ch) return undefined;
  let ev = state.evidence.find((e) => e.id === chunkId);
  if (!ev) {
    ev = { id: chunkId, title: `${ch.docTitle} — ${ch.section}`, snippet: ch.text.slice(0, 400), score: Math.round(score * 100) / 100, kind: ch.kind, usedBy: [] };
    state.evidence.push(ev);
  }
  if (!ev.usedBy.includes(agent)) ev.usedBy.push(agent);
  return ev;
}

export function say(state: SessionState, content: string, extra?: { citations?: string[]; quickReplies?: string[] }) {
  state.messages.push({ id: uid("msg"), role: "assistant", content, at: now(), ...extra });
}
