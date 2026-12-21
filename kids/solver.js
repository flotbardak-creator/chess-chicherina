// Решатель для задач: мат в 1, мат в 2, лучший ход по материалу
import { applyMove, legalMoves, status, sqName } from './chess.js';
export const mvName = (m) => sqName(m.from) + sqName(m.to) + (m.promo ? m.promo.toLowerCase() : '');
const VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };
export function mateIn1(st) { return legalMoves(st).filter((m) => status(applyMove(st, m)).result === 'mate'); }
export function mateIn2First(st) {
  const out = [];
  for (const m of legalMoves(st)) {
    const ns = applyMove(st, m), s = status(ns);
    if (s.over) continue;
    const reps = legalMoves(ns);
    if (reps.length && reps.every((r) => mateIn1(applyMove(ns, r)).length > 0)) out.push(m);
  }
  return out;
}
const mat = (st) => { let s = 0; for (const p of st.b) if (p) s += (p[0] === 'w' ? 1 : -1) * VAL[p[1]]; return s; };
function nega(st, d, a, b) {
  const sgn = st.turn === 'w' ? 1 : -1;
  const ms = legalMoves(st);
  if (!ms.length) { const s = status(st); return s.result === 'mate' ? -1000 - d : 0; }
  if (d === 0) return sgn * mat(st);
  ms.sort((x, y) => (y.cap ? 1 : 0) - (x.cap ? 1 : 0));
  let best = -1e9;
  for (const m of ms) { const v = -nega(applyMove(st, m), d - 1, -b, -a); if (v > best) best = v; if (best > a) a = best; if (a >= b) break; }
  return best;
}
// лучшие ходы по материалу на глубину 4 (наш, их, наш, их); возвращает {best, moves, second}
export function tacticBest(st, depth = 4) {
  const res = legalMoves(st).map((m) => ({ m, v: -nega(applyMove(st, m), depth - 1, -1e9, 1e9) }));
  res.sort((x, y) => y.v - x.v);
  const best = res[0].v;
  return { best, moves: res.filter((r) => r.v === best).map((r) => r.m), second: (res.find((r) => r.v < best) || { v: best }).v, base: (st.turn === 'w' ? 1 : -1) * mat(st) };
}

// решения задач: общий код для игры и проверки
export function tacticSolutions(st, capOnly) {
  const r = tacticBest(st);
  const all = legalMoves(st).map((m) => ({ m, v: -nega(applyMove(st, m), 3, -1e9, 1e9) }));
  return all.filter((x) => x.v >= r.best - 1 && x.v >= r.base + 2 && (!capOnly || x.m.cap)).map((x) => mvName(x.m));
}
export function solutionsFor(task, st, stage = 1) {
  if (task.kind === 'mate1' || (task.kind === 'mate2' && stage === 2)) return mateIn1(st).map(mvName);
  if (task.kind === 'mate2') return mateIn2First(st).map(mvName);
  if (task.kind === 'tactic') return tacticSolutions(st, task.capOnly);
  return null;
}
