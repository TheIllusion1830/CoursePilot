"use client";
import React from "react";

// Tiny, dependency-free Markdown renderer (headings, lists, bold/italic, citations).
function inline(text: string, onCite?: (id: string) => void, keyBase = ""): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|_[^_\s][^_]*_|\[[A-Z]+-[A-Z0-9]+\]|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const k = `${keyBase}-${i++}`;
    if (tok.startsWith("**")) out.push(<strong key={k}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith("[")) {
      const id = tok.slice(1, -1);
      out.push(
        <button key={k} onClick={() => onCite?.(id)} className="mx-0.5 inline-flex items-center rounded bg-emerald-50 px-1.5 py-0 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100" title="Open source">
          {id}
        </button>
      );
    } else if (tok.startsWith("`")) out.push(<code key={k} className="rounded bg-slate-100 px-1 text-[12px]">{tok.slice(1, -1)}</code>);
    else out.push(<em key={k}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export default function Markdown({ text, onCite }: { text: string; onCite?: (id: string) => void }) {
  const lines = text.split("\n");
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = (k: string) => {
    if (!list) return;
    const L = list;
    blocks.push(
      L.ordered ? (
        <ol key={k} className="ml-5 list-decimal space-y-0.5">{L.items.map((it, i) => <li key={i}>{inline(it, onCite, `${k}${i}`)}</li>)}</ol>
      ) : (
        <ul key={k} className="ml-5 list-disc space-y-0.5">{L.items.map((it, i) => <li key={i}>{inline(it, onCite, `${k}${i}`)}</li>)}</ul>
      )
    );
    list = null;
  };
  lines.forEach((ln, idx) => {
    const k = `b${idx}`;
    const ul = ln.match(/^\s*[-•]\s+(.*)/);
    const ol = ln.match(/^\s*\d+\.\s+(.*)/);
    if (ul || ol) {
      const ordered = !!ol;
      if (!list || list.ordered !== ordered) { flush(k + "f"); list = { ordered, items: [] }; }
      list.items.push((ul ?? ol)![1]);
      return;
    }
    flush(k + "f");
    if (!ln.trim()) return;
    const h = ln.match(/^(#{1,4})\s+(.*)/);
    if (h) { blocks.push(<div key={k} className="mt-1 text-[15px] font-semibold">{inline(h[2], onCite, k)}</div>); return; }
    blocks.push(<p key={k}>{inline(ln, onCite, k)}</p>);
  });
  flush("end");
  return <div className="space-y-2 leading-relaxed">{blocks}</div>;
}
