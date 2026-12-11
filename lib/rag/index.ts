// RAG retrieval layer: chunking + Okapi BM25 index with query expansion and
// exact course-code boosting. Runs fully in-process (no external vector DB) so it
// works on Vercel serverless and offline.
import { buildDocChunks } from "../kb/documents";
import { COURSES, courseToText } from "../kb/courses";
import type { DocChunk } from "../types";

const STOP = new Set(
  "a an the and or of to in on for with is are be was were by as at from that this it its can i my me we you your our do does did have has had what which who how when where will would should could about into than then there their them they not no if but so any all also may must per each".split(" ")
);

const SYNONYMS: Record<string, string[]> = {
  ai: ["artificial", "intelligence"],
  ml: ["machine", "learning"],
  nlp: ["natural", "language", "processing"],
  overload: ["overload", "maximum", "credits"],
  drop: ["drop", "withdraw", "deadline"],
  prereq: ["prerequisite"],
  prereqs: ["prerequisite"],
  security: ["security", "cybersecurity"],
  cyber: ["security"],
  stats: ["statistics", "probability"],
  db: ["database"],
  waitlist: ["waitlist", "full"],
  gpa: ["gpa", "grade"],
};

function stem(w: string): string {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && w.endsWith("es") && !w.endsWith("ses")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  if (w.length > 5 && w.endsWith("ed")) return w.slice(0, -2);
  return w;
}

export function tokenize(text: string, expand = false): string[] {
  // Glue course codes ("CS 340" -> "cs340") so they become single high-IDF tokens
  const glued = text.replace(/\b(CS|MATH|DS|ENG|PHIL|ECON|PSYC|HIST|BUS)\s*-?\s*(\d{3})\b/gi, (_, a, b) => ` ${a}${b} `.toLowerCase());
  const raw = glued.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (const w of raw) {
    if (STOP.has(w)) continue;
    out.push(stem(w));
    if (expand && SYNONYMS[w]) for (const s of SYNONYMS[w]) out.push(stem(s));
  }
  return out;
}

interface Indexed { chunk: DocChunk; tf: Map<string, number>; len: number }

class BM25Index {
  docs: Indexed[] = [];
  df = new Map<string, number>();
  avgLen = 0;
  constructor(chunks: DocChunk[], private k1 = 1.4, private b = 0.7) {
    for (const c of chunks) {
      const toks = tokenize(`${c.docTitle} ${c.section} ${c.text}`);
      const tf = new Map<string, number>();
      for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      this.docs.push({ chunk: c, tf, len: toks.length });
    }
    this.avgLen = this.docs.reduce((a, d) => a + d.len, 0) / Math.max(1, this.docs.length);
  }
  idf(t: string) {
    const n = this.docs.length;
    const df = this.df.get(t) ?? 0;
    return Math.log(1 + (n - df + 0.5) / (df + 0.5));
  }
  search(query: string, k = 5, filter?: (c: DocChunk) => boolean) {
    const qt = tokenize(query, true);
    const codes = qt.filter((t) => /^[a-z]+\d{3}$/.test(t));
    const results: { chunk: DocChunk; score: number }[] = [];
    for (const d of this.docs) {
      if (filter && !filter(d.chunk)) continue;
      let score = 0;
      for (const t of new Set(qt)) {
        const f = d.tf.get(t);
        if (!f) continue;
        const idf = this.idf(t);
        score += idf * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * d.len) / this.avgLen)));
      }
      // exact course-code boost: chunks that are *about* the course rank first
      for (const c of codes) if (d.chunk.id === `CAT-${c.toUpperCase()}`) score += 4;
      if (score > 0) results.push({ chunk: d.chunk, score });
    }
    return results.sort((a, b) => b.score - a.score).slice(0, k);
  }
}

let INDEX: BM25Index | null = null;
let CHUNKS: DocChunk[] = [];

export function allChunks(): DocChunk[] {
  if (!CHUNKS.length) {
    const courseChunks: DocChunk[] = COURSES.map((c) => ({
      id: `CAT-${c.code.replace(" ", "")}`,
      docId: "CAT",
      docTitle: "Course Catalog 2026-27",
      section: `${c.code} ${c.title}`,
      text: courseToText(c),
      source: "NIT Course Catalog 2026-27 (Spring 2027 schedule snapshot)",
      effective: "2026-08-15",
      kind: "catalog",
    }));
    CHUNKS = [...buildDocChunks(), ...courseChunks];
  }
  return CHUNKS;
}

export function getIndex(): BM25Index {
  if (!INDEX) INDEX = new BM25Index(allChunks());
  return INDEX;
}

export function getChunk(id: string): DocChunk | undefined {
  return allChunks().find((c) => c.id === id);
}

/** Minimum BM25 score for a hit to count as supporting evidence. */
export const RELEVANCE_THRESHOLD = 2.0;

export function retrieve(query: string, k = 5, kinds?: DocChunk["kind"][]) {
  const filter = kinds && kinds.length ? (c: DocChunk) => kinds.includes(c.kind) : undefined;
  return getIndex().search(query, k, filter).map((r) => ({ ...r, relevant: r.score >= RELEVANCE_THRESHOLD }));
}
