"use client";
import React, { useEffect, useRef } from "react";
import type { SessionState } from "@/lib/types";

const KIND: Record<string, string> = {
  policy: "bg-sky-100 text-sky-800",
  program: "bg-indigo-100 text-indigo-800",
  catalog: "bg-slate-100 text-slate-700",
  addendum: "bg-orange-100 text-orange-800",
  advising: "bg-emerald-100 text-emerald-800",
};

export default function SourcesView({ state, focus }: { state: SessionState; focus: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [focus]);
  return (
    <div className="space-y-4">
      {state.conflicts.length > 0 && (
        <div className="rounded-xl border border-orange-300 bg-orange-50 p-4">
          <div className="mb-2 font-semibold text-orange-900">⚖️ Conflicting information detected & resolved ({state.conflicts.length})</div>
          <div className="space-y-2">
            {state.conflicts.map((c) => (
              <div key={c.id} className="rounded-lg bg-white p-2 text-[12.5px]">
                <div className="font-semibold">{c.topic}</div>
                <div className="text-slate-600">A: {c.sourceA}</div>
                <div className="text-slate-600">B: {c.sourceB}</div>
                <div className="mt-0.5 text-emerald-700">→ {c.resolution}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-2 font-semibold">Retrieved evidence ({state.evidence.length})</div>
        <p className="mb-3 text-xs text-slate-500">Every passage an agent retrieved from the knowledge base (BM25 retrieval with query expansion). Citation ids such as [POL-2] in the chat point here.</p>
        <div className="space-y-2">
          {state.evidence.map((e) => (
            <div key={e.id} ref={focus === e.id ? ref : undefined} className={`rounded-lg border p-2.5 text-[12.5px] ${focus === e.id ? "border-emerald-400 ring-2 ring-emerald-200" : "border-slate-200"}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-emerald-50 px-1.5 font-mono text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">{e.id}</span>
                <span className={`rounded px-1.5 text-[10.5px] ${KIND[e.kind]}`}>{e.kind}</span>
                <span className="font-medium">{e.title}</span>
                <span className="ml-auto text-[11px] text-slate-400">score {e.score} · used by {e.usedBy.join(", ")}</span>
              </div>
              <div className="mt-1 text-slate-600">{e.snippet}</div>
            </div>
          ))}
          {!state.evidence.length && <div className="text-sm text-slate-500">Nothing retrieved yet.</div>}
        </div>
      </div>
    </div>
  );
}
