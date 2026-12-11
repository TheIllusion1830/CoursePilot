"use client";
import React, { useEffect, useMemo, useState } from "react";

interface Chunk { id: string; docTitle: string; section: string; text: string; kind: string; effective: string; source: string }

export default function KnowledgeView({ focus }: { focus: string | null }) {
  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [q, setQ] = useState("");
  useEffect(() => { fetch("/api/kb").then((r) => r.json()).then((j) => setChunks(j.chunks)).catch(() => {}); }, []);
  const groups = useMemo(() => {
    const f = chunks.filter((c) => !q || `${c.id} ${c.docTitle} ${c.section} ${c.text}`.toLowerCase().includes(q.toLowerCase()));
    const m = new Map<string, Chunk[]>();
    for (const c of f) m.set(c.docTitle, [...(m.get(c.docTitle) ?? []), c]);
    return [...m.entries()];
  }, [chunks, q]);
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter the knowledge base…" className="w-72 rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
        <span className="text-xs text-slate-500">{chunks.length} indexed chunks from {new Set(chunks.map((c) => c.docTitle)).size} documents (synthetic data for a fictional university)</span>
      </div>
      {groups.map(([title, cs]) => (
        <details key={title} open={cs.some((c) => c.id === focus) || !!q} className="rounded-xl border border-slate-200 bg-white p-3">
          <summary className="cursor-pointer font-semibold">{title} <span className="text-xs font-normal text-slate-500">· {cs.length} chunks · effective {cs[0].effective} · {cs[0].source}</span></summary>
          <div className="mt-2 space-y-1.5">
            {cs.map((c) => (
              <div key={c.id} className={`rounded-lg border p-2 text-[12.5px] ${c.id === focus ? "border-emerald-400 bg-emerald-50" : "border-slate-100"}`}>
                <span className="mr-2 font-mono text-[11px] font-bold text-emerald-700">{c.id}</span>
                <b>{c.section}.</b> <span className="text-slate-600">{c.text}</span>
              </div>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}
