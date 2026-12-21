// Шахматный движок: полные правила + простой ИИ.
// Клетка: sq = file + 8*rank, file 0..7 = a..h, rank 0..7 = 1..8. Белые начинают снизу (rank 0).
// Фигуры: строка вида 'wP','bN' (цвет + тип: P N B R Q K).

export const FILES = 'abcdefgh';
export const sqName = (s) => FILES[s & 7] + ((s >> 3) + 1);

export function initialState() {
  const b = new Array(64).fill(null);
  const back = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
  for (let f = 0; f < 8; f++) {
    b[f] = 'w' + back[f];
    b[8 + f] = 'wP';
    b[48 + f] = 'bP';
    b[56 + f] = 'b' + back[f];
  }
  return { b, turn: 'w', castle: { wK: true, wQ: true, bK: true, bQ: true }, ep: -1, half: 0, full: 1 };
}

const PROMOS = ['Q', 'R', 'B', 'N'];
const KN = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KG = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function isAttacked(b, sq, by) {
  const f = sq & 7, r = sq >> 3;
  // пешки
  const pr = by === 'w' ? r - 1 : r + 1;
  if (pr >= 0 && pr < 8) {
    for (const df of [-1, 1]) {
      const pf = f + df;
      if (pf >= 0 && pf < 8 && b[pf + 8 * pr] === by + 'P') return true;
    }
  }
  for (const [df, dr] of KN) {
    const nf = f + df, nr = r + dr;
    if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8 && b[nf + 8 * nr] === by + 'N') return true;
  }
  for (const [df, dr] of KG) {
    const nf = f + df, nr = r + dr;
    if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8 && b[nf + 8 * nr] === by + 'K') return true;
  }
  for (const [df, dr] of DIAG) {
    let nf = f + df, nr = r + dr;
    while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
      const p = b[nf + 8 * nr];
      if (p) { if (p === by + 'B' || p === by + 'Q') return true; break; }
      nf += df; nr += dr;
    }
  }
  for (const [df, dr] of ORTH) {
    let nf = f + df, nr = r + dr;
    while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
      const p = b[nf + 8 * nr];
      if (p) { if (p === by + 'R' || p === by + 'Q') return true; break; }
      nf += df; nr += dr;
    }
  }
  return false;
}

export function kingSq(b, color) {
  const k = color + 'K';
  for (let i = 0; i < 64; i++) if (b[i] === k) return i;
  return -1;
}

export function inCheck(state, color = state.turn) {
  return isAttacked(state.b, kingSq(state.b, color), color === 'w' ? 'b' : 'w');
}

function pseudoMoves(st) {
  const { b, turn, castle, ep } = st;
  const opp = turn === 'w' ? 'b' : 'w';
  const out = [];
  const add = (from, to, piece, extra) => {
    out.push(Object.assign({ from, to, piece, cap: b[to] || null, capSq: b[to] ? to : -1, promo: null, castle: null, ep: false }, extra));
  };
  for (let s = 0; s < 64; s++) {
    const p = b[s];
    if (!p || p[0] !== turn) continue;
    const t = p[1], f = s & 7, r = s >> 3;
    if (t === 'P') {
      const dir = turn === 'w' ? 1 : -1;
      const start = turn === 'w' ? 1 : 6;
      const last = turn === 'w' ? 7 : 0;
      const r1 = r + dir;
      if (r1 >= 0 && r1 < 8) {
        const to = f + 8 * r1;
        if (!b[to]) {
          if (r1 === last) for (const pr of PROMOS) add(s, to, p, { promo: pr });
          else {
            add(s, to, p);
            if (r === start && !b[f + 8 * (r + 2 * dir)]) add(s, f + 8 * (r + 2 * dir), p, { double: true });
          }
        }
        for (const df of [-1, 1]) {
          const nf = f + df;
          if (nf < 0 || nf > 7) continue;
          const tt = nf + 8 * r1;
          if (b[tt] && b[tt][0] === opp) {
            if (r1 === last) for (const pr of PROMOS) add(s, tt, p, { promo: pr });
            else add(s, tt, p);
          } else if (tt === ep) {
            out.push({ from: s, to: tt, piece: p, cap: opp + 'P', capSq: nf + 8 * r, promo: null, castle: null, ep: true });
          }
        }
      }
    } else if (t === 'N' || t === 'K') {
      for (const [df, dr] of (t === 'N' ? KN : KG)) {
        const nf = f + df, nr = r + dr;
        if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
        const to = nf + 8 * nr;
        if (!b[to] || b[to][0] === opp) add(s, to, p);
      }
      if (t === 'K') {
        const home = turn === 'w' ? 0 : 56;
        if (s === home + 4 && !isAttacked(b, s, opp)) {
          if (castle[turn + 'K'] && b[home + 7] === turn + 'R' && !b[home + 5] && !b[home + 6] &&
              !isAttacked(b, home + 5, opp) && !isAttacked(b, home + 6, opp)) {
            add(s, home + 6, p, { castle: 'K' });
          }
          if (castle[turn + 'Q'] && b[home] === turn + 'R' && !b[home + 1] && !b[home + 2] && !b[home + 3] &&
              !isAttacked(b, home + 3, opp) && !isAttacked(b, home + 2, opp)) {
            add(s, home + 2, p, { castle: 'Q' });
          }
        }
      }
    } else {
      const dirs = t === 'B' ? DIAG : t === 'R' ? ORTH : DIAG.concat(ORTH);
      for (const [df, dr] of dirs) {
        let nf = f + df, nr = r + dr;
        while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
          const to = nf + 8 * nr;
          if (!b[to]) add(s, to, p);
          else { if (b[to][0] === opp) add(s, to, p); break; }
          nf += df; nr += dr;
        }
      }
    }
  }
  return out;
}

export function applyMove(st, m) {
  const b = st.b.slice();
  const turn = st.turn;
  const castle = Object.assign({}, st.castle);
  b[m.from] = null;
  if (m.ep) b[m.capSq] = null;
  b[m.to] = m.promo ? turn + m.promo : m.piece;
  if (m.castle) {
    const home = turn === 'w' ? 0 : 56;
    if (m.castle === 'K') { b[home + 5] = b[home + 7]; b[home + 7] = null; }
    else { b[home + 3] = b[home]; b[home] = null; }
  }
  if (m.piece[1] === 'K') { castle[turn + 'K'] = false; castle[turn + 'Q'] = false; }
  for (const [sq, key] of [[0, 'wQ'], [7, 'wK'], [56, 'bQ'], [63, 'bK']]) {
    if (m.from === sq || m.to === sq) castle[key] = false;
  }
  const ep = m.double ? (m.from + m.to) / 2 : -1;
  const reset = m.piece[1] === 'P' || m.cap;
  return {
    b, turn: turn === 'w' ? 'b' : 'w', castle, ep,
    half: reset ? 0 : st.half + 1,
    full: st.full + (turn === 'b' ? 1 : 0),
  };
}

export function legalMoves(st) {
  const res = [];
  const me = st.turn, opp = me === 'w' ? 'b' : 'w';
  for (const m of pseudoMoves(st)) {
    const ns = applyMove(st, m);
    if (!isAttacked(ns.b, kingSq(ns.b, me), opp)) res.push(m);
  }
  return res;
}

export function insufficientMaterial(b) {
  const minors = [];
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p || p[1] === 'K') continue;
    if (p[1] === 'P' || p[1] === 'R' || p[1] === 'Q') return false;
    minors.push({ t: p[1], c: (i & 7) + (i >> 3) & 1 });
  }
  if (minors.length <= 1) return true;
  if (minors.every((m) => m.t === 'B') && minors.every((m) => m.c === minors[0].c)) return true;
  return false;
}

export function posKey(st) {
  return st.b.map((p) => p || '.').join('') + st.turn + (st.castle.wK ? 'K' : '') + (st.castle.wQ ? 'Q' : '') +
    (st.castle.bK ? 'k' : '') + (st.castle.bQ ? 'q' : '') + st.ep;
}

// статус: {over, result:'mate'|'stalemate'|'draw', winner, reason, check}
export function status(st, history = []) {
  const moves = legalMoves(st);
  const check = inCheck(st);
  if (!moves.length) {
    if (check) return { over: true, result: 'mate', winner: st.turn === 'w' ? 'b' : 'w', check: true, moves };
    return { over: true, result: 'stalemate', winner: null, check: false, moves };
  }
  if (insufficientMaterial(st.b)) return { over: true, result: 'draw', reason: 'material', winner: null, check, moves };
  if (st.half >= 100) return { over: true, result: 'draw', reason: '50', winner: null, check, moves };
  const key = posKey(st);
  if (history.filter((k) => k === key).length >= 3) return { over: true, result: 'draw', reason: 'repeat', winner: null, check, moves };
  return { over: false, check, moves };
}

// ---------- ИИ ----------
const VAL = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };
const PST_P = [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, -20, -20, 10, 10, 5, 5, -5, -10, 0, 0, -10, -5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, 5, 10, 25, 25, 10, 5, 5, 10, 10, 20, 30, 30, 20, 10, 10, 50, 50, 50, 50, 50, 50, 50, 50, 0, 0, 0, 0, 0, 0, 0, 0];
const PST_N = [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 5, 5, 0, -20, -40, -30, 5, 10, 15, 15, 10, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 10, 15, 15, 10, 0, -30, -40, -20, 0, 0, 0, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50];
const PST_B = [-20, -10, -10, -10, -10, -10, -10, -20, -10, 5, 0, 0, 0, 0, 5, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 0, 0, 0, 0, 0, 0, -10, -20, -10, -10, -10, -10, -10, -10, -20];
const PST = { P: PST_P, N: PST_N, B: PST_B };

function evaluate(st) {
  let s = 0;
  for (let i = 0; i < 64; i++) {
    const p = st.b[i];
    if (!p) continue;
    const t = p[1];
    const idx = p[0] === 'w' ? i : (7 - (i >> 3)) * 8 + (i & 7);
    let v = VAL[t] + (PST[t] ? PST[t][idx] : 0);
    s += p[0] === 'w' ? v : -v;
  }
  return st.turn === 'w' ? s : -s; // с точки зрения того, кто ходит
}

function order(moves) {
  return moves.sort((a, b) => {
    const sa = (a.cap ? 10 * VAL[a.cap[1]] - VAL[a.piece[1]] : 0) + (a.promo ? 800 : 0);
    const sb = (b.cap ? 10 * VAL[b.cap[1]] - VAL[b.piece[1]] : 0) + (b.promo ? 800 : 0);
    return sb - sa;
  });
}

function search(st, depth, alpha, beta, ply) {
  const moves = legalMoves(st);
  if (!moves.length) return inCheck(st) ? -100000 + ply : 0;
  if (depth === 0) return quiesce(st, alpha, beta, 0);
  order(moves);
  for (const m of moves) {
    const sc = -search(applyMove(st, m), depth - 1, -beta, -alpha, ply + 1);
    if (sc >= beta) return beta;
    if (sc > alpha) alpha = sc;
  }
  return alpha;
}

function quiesce(st, alpha, beta, q) {
  const stand = evaluate(st);
  if (stand >= beta) return beta;
  if (stand > alpha) alpha = stand;
  if (q >= 4) return alpha;
  const caps = order(legalMoves(st).filter((m) => m.cap));
  for (const m of caps) {
    const sc = -quiesce(applyMove(st, m), -beta, -alpha, q + 1);
    if (sc >= beta) return beta;
    if (sc > alpha) alpha = sc;
  }
  return alpha;
}

// level: 1 малыш (часто ошибается), 2 ученик, 3 мастер
export function chooseMove(st, level = 2) {
  const moves = legalMoves(st).filter((m) => !m.promo || m.promo === 'Q');
  if (!moves.length) return null;
  if (level === 1) {
    // малыш: берёт «в подарок» фигуру почти всегда, но иногда ходит просто так
    const scored = moves.map((m) => {
      const ns = applyMove(st, m);
      let sc = -search(ns, 0, -1e6, 1e6, 1) + Math.random() * 220;
      if (m.cap) sc += VAL[m.cap[1]] * 0.4;
      return { m, sc };
    }).sort((a, b) => b.sc - a.sc);
    const top = scored.slice(0, Math.min(4, scored.length));
    return top[Math.floor(Math.random() * Math.min(2, top.length))].m;
  }
  const depth = level === 2 ? 2 : 3;
  const margin = level === 2 ? 25 : 5;
  order(moves);
  let best = [], bestSc = -Infinity;
  for (const m of moves) {
    const low = bestSc === -Infinity ? -1e6 : bestSc - margin;
    const sc = -search(applyMove(st, m), depth - 1, -1e6, -low, 1);
    if (sc > bestSc) { bestSc = sc; best = best.filter((x) => x.sc > bestSc - margin); best.push({ m, sc }); }
    else if (sc > low) best.push({ m, sc });
  }
  best = best.filter((x) => x.sc > bestSc - margin);
  return best[Math.floor(Math.random() * best.length)].m;
}

export function perft(st, depth) {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of legalMoves(st)) n += perft(applyMove(st, m), depth - 1);
  return n;
}

export function fromFen(fen) {
  const [pos, turn, cas, ep] = fen.split(' ');
  const b = new Array(64).fill(null);
  const rows = pos.split('/');
  for (let r = 0; r < 8; r++) {
    let f = 0;
    for (const ch of rows[r]) {
      if (/\d/.test(ch)) f += +ch;
      else { b[f + 8 * (7 - r)] = (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase(); f++; }
    }
  }
  return {
    b, turn, castle: { wK: cas.includes('K'), wQ: cas.includes('Q'), bK: cas.includes('k'), bQ: cas.includes('q') },
    ep: ep && ep !== '-' ? FILES.indexOf(ep[0]) + 8 * (+ep[1] - 1) : -1, half: 0, full: 1,
  };
}
