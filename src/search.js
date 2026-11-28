import { applyMove, legalMoves, terminal, positionKey, forward } from './engine.js';

export const MATE = 1_000_000;
const INF = 2_000_000;
const VALUES = { K: 0, W: 300, D: 350, T: 100, G: 450 };
const TIMEOUT = Symbol('timeout');
const mateScore = score => Math.abs(score) > MATE - 1000;
const encode = (score, ply) => mateScore(score) ? score + Math.sign(score) * ply : score;
const decode = (score, ply) => mateScore(score) ? score - Math.sign(score) * ply : score;

export function evaluate(s, rules) {
  let value = 0;
  s.board.forEach((p, i) => {
    if (!p) return;
    const x = i % 4, y = Math.floor(i / 4);
    const progress = forward(p.side, rules) === 1 ? x : 3 - x;
    const bonus = p.type === 'T' ? progress * 18 : p.type === 'K' ? 0 : (1.5 - Math.abs(x - 1.5)) * 7 + (s.height / 2 - Math.abs(y - (s.height - 1) / 2)) * 4;
    value += (p.side === s.turn ? 1 : -1) * (VALUES[p.type] + bonus);
  });
  if (rules.drops) {
    s.hands.forEach((hand, side) => {
      for (const [type, count] of Object.entries(hand)) {
        value += (side === s.turn ? 1 : -1) * VALUES[type] * count * 0.85;
      }
    });
  }
  // Heuristic values never overlap the mate score range, even in custom setups.
  return Math.max(-50000, Math.min(50000, Math.round(value)));
}
export function search(s, rules, { maxDepth = 7, timeMs = 2000, onProgress, now = () => performance.now(), useTT = true } = {}) {
  const start = now(), deadline = start + timeMs, tt = new Map();
  let nodes = 0, hits = 0, aborted = false;
  const repetitions = new Map();
  for (const key of s.history || []) repetitions.set(key, (repetitions.get(key) || 0) + 1);
  const rootKey = positionKey(s);
  if (!repetitions.has(rootKey)) repetitions.set(rootKey, 1);
  // Repetition counts are part of the table key: the same board with a
  // different path is not interchangeable when threefold repetition is on.
  const cacheKey = p => positionKey(p) + (rules.repetition ? '|' + [...repetitions].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}:${v}`).join(';') : '');
  function visit(p, depth, alpha, beta, ply) {
    nodes++;
    if ((nodes & 63) === 0 && now() >= deadline) throw TIMEOUT;
    const end = terminal(p, rules);
    if (end) return { score: end.winner === null ? 0 : (end.winner === p.turn ? 1 : -1) * (MATE - ply), solved: true, pv: [], reason: end.reason };
    const moves = legalMoves(p, rules);
    if (!moves.length) return { score: rules.stalemate === 'draw' ? 0 : -MATE + ply, solved: true, pv: [], reason: '합법 수 없음' };
    if (depth === 0) return { score: evaluate(p, rules), solved: false, pv: [] };
    const key = useTT ? cacheKey(p) : '', cached = useTT ? tt.get(key) : null;
    const originalAlpha = alpha, originalBeta = beta;
    if (cached && cached.depth >= depth) {
      hits++;
      const score = decode(cached.score, ply);
      if (cached.flag === 'exact') return { ...cached, score };
      // Reuse bounds only for an immediate cutoff. Narrowing this window
      // would require tracking the tightened bound when storing the result.
      if ((cached.flag === 'lower' && score >= beta) || (cached.flag === 'upper' && score <= alpha)) return { ...cached, score, solved: false };
    }
    const signature = m => `${m.from ?? m.drop}:${m.to}:${!!m.promote}`;
    const preferred = cached?.pv[0] && signature(cached.pv[0]);
    const priority = m => (signature(m) === preferred ? 10_000_000 : 0) + (p.board[m.to] ? (p.board[m.to].type === 'K' ? MATE : VALUES[p.board[m.to].type] * 10) : 0) + (m.promote ? 500 : 0);
    moves.sort((a, b) => priority(b) - priority(a));
    let best = -INF, pv = [], allSolved = true, pruned = false, reason;
    for (const move of moves) {
      const next = applyMove(p, move, rules), nextKey = positionKey(next);
      repetitions.set(nextKey, (repetitions.get(nextKey) || 0) + 1);
      let child;
      try { child = visit(next, depth - 1, -beta, -alpha, ply + 1); }
      finally {
        const count = repetitions.get(nextKey) - 1;
        if (count) repetitions.set(nextKey, count); else repetitions.delete(nextKey);
      }
      const score = -child.score;
      if (!child.solved) allSolved = false;
      if (score > best) { best = score; pv = [move, ...child.pv]; reason = child.reason; }
      alpha = Math.max(alpha, score);
      if (alpha >= beta) { pruned = true; break; }
    }
    const flag = best <= originalAlpha ? 'upper' : best >= originalBeta ? 'lower' : 'exact';
    const result = { score: best, pv, solved: flag === 'exact' && (mateScore(best) || (allSolved && !pruned)), reason };
    if (useTT) {
      if (tt.size >= 50000) tt.clear();
      tt.set(key, { ...result, score: encode(best, ply), depth, flag });
    }
    return result;
  }
  let completed = { score: evaluate(s, rules), solved: false, pv: [], depth: 0 };
  for (let depth = 1; depth <= maxDepth; depth++) {
    if (now() >= deadline) { aborted = true; break; }
    try {
      const result = visit(s, depth, -INF, INF, 0);
      completed = { ...result, depth };
      onProgress?.({ ...completed, nodes, hits, elapsedMs: now() - start });
      if (result.solved) break;
    } catch (error) { if (error !== TIMEOUT) throw error; aborted = true; break; }
  }
  return { ...completed, nodes, hits, elapsedMs: now() - start, timedOut: aborted, outcome: completed.solved ? (completed.score > 0 ? 'win' : completed.score < 0 ? 'loss' : 'draw') : 'unknown' };
}
