"use client";
import React, { useState } from "react";
import type { SessionState, TraceEvent } from "@/lib/types";
import { AGENT_MAP, AGENTS } from "./meta";

const TYPE_STYLE: Record<TraceEvent["type"], string> = {
  thought: "bg-slate-100 text-slate-700",
  tool_call: "bg-violet-100 text-violet-800",
  tool_result: "bg-violet-50 text-violet-700",
  message: "bg-slate-100 text-slate-700",
  plan: "bg-indigo-100 text-indigo-800",
  replan: "bg-orange-100 text-orange-800",
  decision: "bg-sky-100 text-sky-800",
  error: "bg-rose-100 text-rose-800",
  approval: "bg-amber-100 text-amber-800",
  handoff: "bg-emerald-100 text-emerald-800",
};

export default function TraceView({ state }: { state: SessionState }) {
  const [agent, setAgent] = useState<string>("all");
  const [kinds, setKinds] = useState<string>("all");
  const events = state.trace.filter((e) => (agent === "all" || e.agent === agent) && (kinds === "all" || (kinds === "tools" ? e.type.startsWith("tool") : kinds === "adapt" ? ["replan", "decision", "error", "approval"].includes(e.type) : e.type === kinds)));
  const toolCount = state.trace.filter((e) => e.type === "tool_call").length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select value={agent} onChange={(e) => setAgent(e.target.value)} className="rounded border border-slate-300 px-2 py-1">
          <option value="all">All agents</option>
          {AGENTS.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
          <option value="User">User</option>
        </select>
        <select value={kinds} onChange={(e) => setKinds(e.target.value)} className="rounded border border-slate-300 px-2 py-1">
          <option value="all">All events</option>
          <option value="tools">Tool calls</option>
          <option value="adapt">Decisions, re-plans, errors, approvals</option>
          <option value="handoff">Agent hand-offs</option>
        </select>
        <span className="text-xs text-slate-500">{state.trace.length} events · {toolCount} tool calls · {state.llmCalls} LLM calls · {state.agentMessages.length} hand-offs</span>
      </div>
      <div className="space-y-1">
        {events.map((e) => <Event key={e.id} e={e} />)}
      </div>
    </div>
  );
}

function Event({ e }: { e: TraceEvent }) {
  const [open, setOpen] = useState(false);
  const a = AGENT_MAP[e.agent as keyof typeof AGENT_MAP];
  const hasMore = !!e.data || (e.detail && e.detail.length > 140);
  return (
    <div className="fade-in rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12.5px]">
      <div className="flex items-center gap-2">
        <span className="w-14 shrink-0 text-[10.5px] tabular-nums text-slate-400">{new Date(e.at).toLocaleTimeString([], { hour12: false })}</span>
        <span className={`shrink-0 rounded-full border px-1.5 text-[10.5px] ${a ? `${a.bg} ${a.color}` : "border-slate-300 bg-slate-50"}`}>{a?.icon ?? (e.agent === "User" ? "🙋" : "⚙︎")} {e.agent}</span>
        <span className={`shrink-0 rounded px-1.5 text-[10px] font-semibold uppercase ${TYPE_STYLE[e.type]}`}>{e.type.replace("_", " ")}</span>
        <span className="min-w-0 flex-1 truncate font-medium">{e.title}</span>
        {hasMore && <button onClick={() => setOpen((v) => !v)} className="text-[11px] text-indigo-600">{open ? "hide" : "details"}</button>}
      </div>
      {e.detail && !open && <div className="ml-16 truncate text-slate-500">{e.detail}</div>}
      {open && (
        <div className="ml-16 mt-1 space-y-1">
          {e.detail && <div className="whitespace-pre-wrap text-slate-600">{e.detail}</div>}
          {e.data !== undefined && <pre className="scroll-thin max-h-72 overflow-auto rounded bg-slate-900 p-2 text-[11px] text-slate-100">{JSON.stringify(e.data, null, 2)}</pre>}
        </div>
      )}
    </div>
  );
}
