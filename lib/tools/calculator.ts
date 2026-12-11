// Safe arithmetic evaluator (no eval): supports + - * / ^ ( ) decimals, unary minus,
// and the helper functions sum(), avg(), min(), max(), round(x, digits).
type Tok = { t: "num"; v: number } | { t: "op"; v: string } | { t: "id"; v: string } | { t: "(" } | { t: ")" } | { t: "," };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      const v = Number(src.slice(i, j));
      if (Number.isNaN(v)) throw new Error(`Bad number near "${src.slice(i, j)}"`);
      out.push({ t: "num", v });
      i = j; continue;
    }
    if (/[a-z]/i.test(ch)) {
      let j = i;
      while (j < src.length && /[a-z]/i.test(src[j])) j++;
      out.push({ t: "id", v: src.slice(i, j).toLowerCase() });
      i = j; continue;
    }
    if ("+-*/^".includes(ch)) { out.push({ t: "op", v: ch }); i++; continue; }
    if (ch === "(") { out.push({ t: "(" }); i++; continue; }
    if (ch === ")") { out.push({ t: ")" }); i++; continue; }
    if (ch === ",") { out.push({ t: "," }); i++; continue; }
    throw new Error(`Unexpected character "${ch}"`);
  }
  return out;
}

const FUNCS: Record<string, (a: number[]) => number> = {
  sum: (a) => a.reduce((x, y) => x + y, 0),
  avg: (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length),
  min: (a) => Math.min(...a),
  max: (a) => Math.max(...a),
  round: (a) => { const d = a[1] ?? 0; const f = 10 ** d; return Math.round(a[0] * f) / f; },
};

export function calculate(expr: string): number {
  const toks = lex(expr);
  let p = 0;
  const peek = () => toks[p];
  const take = () => toks[p++];
  function primary(): number {
    const tk = take();
    if (!tk) throw new Error("Unexpected end of expression");
    if (tk.t === "num") return tk.v;
    if (tk.t === "op" && tk.v === "-") return -factor();
    if (tk.t === "(") { const v = expr0(); if (take()?.t !== ")") throw new Error("Missing )"); return v; }
    if (tk.t === "id") {
      const fn = FUNCS[tk.v];
      if (!fn) throw new Error(`Unknown function ${tk.v}`);
      if (take()?.t !== "(") throw new Error(`Expected ( after ${tk.v}`);
      const args: number[] = [];
      if (peek()?.t !== ")") { args.push(expr0()); while (peek()?.t === ",") { take(); args.push(expr0()); } }
      if (take()?.t !== ")") throw new Error("Missing )");
      return fn(args);
    }
    throw new Error("Unexpected token");
  }
  function factor(): number {
    const base = primary();
    const nx = peek();
    if (nx && nx.t === "op" && nx.v === "^") { take(); return base ** factor(); }
    return base;
  }
  function term(): number {
    let v = factor();
    for (let nx = peek(); nx && nx.t === "op" && (nx.v === "*" || nx.v === "/"); nx = peek()) {
      take();
      const r = factor();
      if (nx.v === "/" && r === 0) throw new Error("Division by zero");
      v = nx.v === "*" ? v * r : v / r;
    }
    return v;
  }
  function expr0(): number {
    let v = term();
    for (let nx = peek(); nx && nx.t === "op" && (nx.v === "+" || nx.v === "-"); nx = peek()) {
      take();
      const r = term();
      v = nx.v === "+" ? v + r : v - r;
    }
    return v;
  }
  const v = expr0();
  if (p !== toks.length) throw new Error("Unexpected trailing input");
  return Math.round(v * 1e6) / 1e6;
}
