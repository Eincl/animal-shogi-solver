import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, initialState, DEFAULT_RULES, clone, resetHistory, positionKey, reachesPromotionRank, vectors, attacks, applyMove, legalMoves, terminal, validatePosition, validateSave, describeMove } from '../src/engine.js';
import { search, evaluate, MATE } from '../src/search.js';

const rules = overrides => ({ ...DEFAULT_RULES, tryMode: 'off', ...overrides });
function position(pieces, { height = 3, turn = 0, hands } = {}) {
  const s = emptyState(height); s.turn = turn;
  for (const [i, side, type] of pieces) s.board[i] = { side, type };
  if (hands) s.hands = hands;
  return resetHistory(s);
}
const kings = [[4, 0, 'K'], [7, 1, 'K']];

test('boards have exactly four columns and three or four rows', () => {
  for (const height of [3, 4]) {
    const s = initialState(height); assert.equal(s.board.length, 4 * height);
    assert.equal(s.board.filter(Boolean).length, 8); assert.deepEqual(validatePosition(s), []);
  }
});
test('starting positions swap the opponent whale and dolphin on both board sizes and home sides', () => {
  for (const height of [3, 4]) {
    for (const aHome of ['left', 'right']) {
      const s = initialState(height, rules({ aHome }));
      const ownColumn = aHome === 'left' ? 0 : 3;
      const opponentColumn = 3 - ownColumn;
      assert.deepEqual([0, 1, 2].map(row => s.board[row * 4 + ownColumn]?.type), ['W', 'K', 'D']);
      assert.deepEqual([0, 1, 2].map(row => s.board[row * 4 + opponentColumn]?.type), ['D', 'K', 'W']);
    }
  }
});
test('a turtle enters the far column based on its side and home direction', () => {
  for (const [side, aHome] of [[0, 'left'], [1, 'right'], [0, 'right'], [1, 'left']]) {
    const rightward = (side === 0) === (aHome === 'left');
    const target = rightward ? 3 : 0;
    const from = rightward ? 2 : 1;
    const turtle = { side, type: 'T' };
    const r = rules({ aHome });
    assert.ok(reachesPromotionRank(turtle, from, target, r));
    assert.ok(!reachesPromotionRank(turtle, target, target + 4, r));
    assert.ok(!reachesPromotionRank({ side, type: 'W' }, from, target, r));
  }
});
test('all piece vectors, including six-direction gold turtle, rotate horizontally', () => {
  const r = rules();
  assert.equal(vectors('K', 0, r).length, 8); assert.equal(vectors('W', 0, r).length, 4);
  assert.equal(vectors('D', 0, r).length, 4); assert.deepEqual(vectors('T', 0, r), [[1, 0]]);
  assert.deepEqual(vectors('T', 1, r), [[-1, 0]]);
  assert.deepEqual(vectors('T', 0, { ...r, aHome: 'right' }), [[-1, 0]]);
  assert.deepEqual(vectors('G', 0, r), [[1, 0], [1, 1], [1, -1], [0, 1], [0, -1], [-1, 0]]);
});
test('whale at a corner attacks only its in-bounds diagonal', () => {
  assert.deepEqual([...attacks(position([[0, 0, 'W']]), 0, rules())], [5]);
});
test('friendly pieces block movement; enemy pieces can be captured', () => {
  const s = position([...kings, [1, 0, 'D'], [2, 0, 'T'], [5, 1, 'W']]);
  const m = legalMoves(s, rules({ royalSafety: false })).filter(m => m.from === 1);
  assert.ok(!m.some(m => m.to === 2)); assert.ok(m.some(m => m.to === 5));
});
test('captured gold demotes and changes side when dropped', () => {
  const r = rules({ royalSafety: false }), s = position([...kings, [1, 0, 'D'], [2, 1, 'G']]);
  const n = applyMove(s, { from: 1, to: 2 }, r); assert.equal(n.hands[0].T, 1); assert.equal(n.turn, 1);
  n.turn = 0; resetHistory(n);
  const dropped = applyMove(n, { drop: 'T', to: 5 }, r);
  assert.deepEqual(dropped.board[5], { side: 0, type: 'T' }); assert.equal(dropped.hands[0].T, 0);
  assert.equal(s.board[2].type, 'G'); assert.equal(s.hands[0].T, 0);
});
test('leader capture wins and never puts a leader in hand', () => {
  const r = rules(), s = position([...kings, [6, 0, 'D']]);
  const n = applyMove(s, { from: 6, to: 7 }, r);
  assert.deepEqual(terminal(n, r), { winner: 0, reason: '리더 포획' });
  assert.deepEqual(n.hands[0], { W: 0, D: 0, T: 0 }); assert.deepEqual(legalMoves(n, r), []);
});
test('promotion supports forced, optional, and off modes', () => {
  const s = position([[0, 0, 'K'], [8, 1, 'K'], [6, 0, 'T']]);
  const moves = mode => legalMoves(s, rules({ promotion: mode })).filter(m => m.from === 6);
  assert.equal(moves('forced').length, 1); assert.equal(moves('forced')[0].promote, true);
  assert.equal(moves('optional').length, 2); assert.equal(moves('off')[0].promote, undefined);
  assert.equal(applyMove(s, moves('forced')[0], rules()).board[7].type, 'G');
});
test('opponent and reversed-home turtles promote at the correct end', () => {
  for (const [side, aHome] of [[1, 'left'], [0, 'right']]) {
    const s = position([[4, 0, 'K'], [7, 1, 'K'], [9, side, 'T']], { turn: side });
    assert.ok(legalMoves(s, rules({ aHome, royalSafety: false })).some(m => m.from === 9 && m.to === 8 && m.promote));
  }
});
test('drop restrictions independently control end rank and duplicate file', () => {
  const s = position([...kings, [5, 0, 'T']]); s.hands[0].T = 1; resetHistory(s);
  const drop = opts => legalMoves(s, rules({ royalSafety: false, ...opts })).filter(m => m.drop === 'T');
  assert.ok(!drop({}).some(m => m.to % 4 === 3));
  assert.ok(drop({ deadDrop: false }).some(m => m.to % 4 === 3));
  assert.ok(!drop({ doubleTurtle: true }).some(m => Math.floor(m.to / 4) === 1));
  assert.ok(drop({ doubleTurtle: false }).some(m => m.to === 6));
  assert.equal(drop({ drops: false }).length, 0);
  assert.ok(drop({}).every(m => !s.board[m.to]));
});
test('dropping on a promotion rank does not promote', () => {
  const s = position(kings); s.hands[0].T = 1;
  assert.deepEqual(applyMove(s, { drop: 'T', to: 3 }, rules({ deadDrop: false })).board[3], { side: 0, type: 'T' });
});
test('royal safety is configurable and rejects moving into attack', () => {
  const s = position([[4, 0, 'K'], [3, 1, 'K'], [6, 1, 'D']]);
  assert.ok(!legalMoves(s, rules()).some(m => m.from === 4 && m.to === 5));
  assert.ok(legalMoves(s, rules({ royalSafety: false })).some(m => m.from === 4 && m.to === 5));
});
test('TRY modes: safe, unsafe immediate, survive, and off', () => {
  const s = position([[7, 0, 'K'], [1, 1, 'K']], { turn: 1 });
  assert.equal(terminal(s, rules({ tryMode: 'safe' })).winner, 0);
  s.board[11] = { side: 1, type: 'D' };
  assert.equal(terminal(s, rules({ tryMode: 'safe' })), null);
  assert.equal(terminal(s, rules({ tryMode: 'immediate' })).winner, 0);
  assert.equal(terminal(s, rules({ tryMode: 'survive' })), null);
  const n = applyMove(s, { from: 1, to: 2 }, rules());
  assert.equal(terminal(n, rules({ tryMode: 'survive' })).winner, 0);
  assert.equal(terminal(n, rules({ tryMode: 'off' })), null);
});
test('capturing the leader takes precedence over survive TRY', () => {
  const s = position([[7, 0, 'K'], [0, 1, 'K'], [11, 1, 'D']], { turn: 1 });
  const n = applyMove(s, { from: 11, to: 7 }, rules());
  assert.equal(terminal(n, rules({ tryMode: 'survive' })).winner, 1);
});
test('threefold is history-dependent and can be disabled', () => {
  const s = position(kings), key = positionKey(s);
  s.history = [key, 'other', key, 'other', key];
  assert.equal(terminal(s, rules()).winner, null);
  assert.equal(terminal(s, rules({ repetition: false })), null);
  resetHistory(s); assert.equal(terminal(s, rules()), null);
});
test('turtle drop mate restriction rejects a direct forced checkmate', () => {
  // Enemy K d1: c1 is covered by D b1, c2 by D c3, d2 by D d3.
  const s = position([[8, 0, 'K'], [3, 1, 'K'], [1, 0, 'D'], [10, 0, 'D'], [11, 0, 'D']]);
  s.hands[0].T = 1; resetHistory(s);
  const r = rules();
  assert.ok(legalMoves(s, r).some(m => m.drop === 'T' && m.to === 2));
  const n = applyMove(s, { drop: 'T', to: 2 }, r);
  assert.equal(legalMoves(n, r).length, 0);
  assert.ok(!legalMoves(s, { ...r, turtleMate: true }).some(m => m.drop === 'T' && m.to === 2));
});
test('no legal moves follows the chosen loss/draw policy', () => {
  const s = position([[0, 0, 'K'], [2, 1, 'K'], [4, 1, 'D'], [5, 1, 'D']]);
  assert.equal(legalMoves(s, rules()).length, 0);
  assert.equal(search(s, rules(), { maxDepth: 2, timeMs: 500 }).outcome, 'loss');
  assert.equal(search(s, rules({ stalemate: 'draw' }), { maxDepth: 2, timeMs: 500 }).outcome, 'draw');
});
test('one-ply capture is a proof, not a material estimate', () => {
  const s = position([...kings, [6, 0, 'D']]);
  const r = search(s, rules(), { maxDepth: 5, timeMs: 500 });
  assert.equal(r.outcome, 'win'); assert.equal(r.solved, true); assert.equal(r.score, MATE - 1);
  assert.deepEqual(r.pv[0], { from: 6, to: 7 });
});
test('a favorable horizon evaluation remains explicitly unproven', () => {
  const s = position([[0, 0, 'K'], [11, 1, 'K'], [1, 0, 'D']]);
  const r = search(s, rules(), { maxDepth: 1, timeMs: 500 });
  assert.equal(r.solved, false); assert.equal(r.outcome, 'unknown'); assert.ok(r.score > 0);
});
test('terminal draw and terminal leader capture are exact at root', () => {
  const s = position(kings); s.history = [positionKey(s), positionKey(s), positionKey(s)];
  assert.equal(search(s, rules()).outcome, 'draw');
  s.board[7] = null; assert.equal(search(s, rules()).outcome, 'win');
});
test('timeout only returns the last fully completed depth', () => {
  let clock = 0;
  const r = search(initialState(), rules(), { maxDepth: 12, timeMs: 20, now: () => clock++ });
  assert.equal(r.timedOut, true); assert.ok(r.depth < 12);
  for (let i = 0, s = initialState(); i < r.pv.length; i++) {
    assert.ok(legalMoves(s, rules()).some(m => JSON.stringify(m) === JSON.stringify(r.pv[i])));
    s = applyMove(s, r.pv[i], rules());
  }
});
test('zero budget has no fabricated recommendation or proof', () => {
  const r = search(initialState(), rules(), { timeMs: 0, now: () => 0 });
  assert.equal(r.depth, 0); assert.equal(r.solved, false); assert.deepEqual(r.pv, []);
});
test('input states remain unchanged during search', () => {
  const s = initialState(), original = clone(s);
  search(s, rules(), { maxDepth: 3, timeMs: 1000 }); assert.deepEqual(s, original);
});
// An exhaustive reference search has neither alpha-beta nor a table.
function exhaustive(s, r, depth, ply = 0) {
  const end = terminal(s, r);
  if (end) return end.winner === null ? 0 : (end.winner === s.turn ? 1 : -1) * (MATE - ply);
  const moves = legalMoves(s, r);
  if (!moves.length) return r.stalemate === 'draw' ? 0 : -MATE + ply;
  if (!depth) return evaluate(s, r);
  return Math.max(...moves.map(m => -exhaustive(applyMove(s, m, r), r, depth - 1, ply + 1)));
}
test('alpha-beta and TT agree with exhaustive minimax on seeded positions', () => {
  let seed = 58391;
  const random = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
  for (let sample = 0; sample < 24; sample++) {
    const s = emptyState(sample % 2 ? 4 : 3), used = new Set();
    for (const [side, type] of [[0, 'K'], [1, 'K'], [0, 'D'], [1, 'W']]) {
      let i; do { i = random(s.board.length); } while (used.has(i));
      used.add(i); s.board[i] = { side, type };
    }
    s.turn = sample % 2; resetHistory(s);
    const r = rules({ repetition: sample % 2 === 0, drops: false, royalSafety: sample % 3 !== 0 });
    const exact = exhaustive(s, r, 3);
    const withTable = search(s, r, { maxDepth: 3, timeMs: 3000 });
    const withoutTable = search(s, r, { maxDepth: 3, timeMs: 3000, useTT: false });
    // Early proven wins can choose a different mate distance at a deeper depth,
    // so compare sign/proof for mates and exact numeric scores for horizons.
    if (Math.abs(withTable.score) > MATE - 1000) assert.equal(Math.sign(withTable.score), Math.sign(exact));
    else assert.equal(withTable.score, exact, `sample ${sample}`);
    assert.equal(withTable.score, withoutTable.score, `TT sample ${sample}`);
    let p = s;
    for (const m of withTable.pv) {
      assert.ok(legalMoves(p, r).some(legal => JSON.stringify(legal) === JSON.stringify(m)));
      p = applyMove(p, m, r);
    }
  }
});
test('valid saved positions round trip; malformed imports are rejected', () => {
  const original = { version: 1, state: initialState(), rules: { ...DEFAULT_RULES } };
  assert.deepEqual(validateSave(JSON.parse(JSON.stringify(original))), { state: original.state, rules: original.rules });
  for (const mutate of [p => p.version = 2, p => p.state.board.pop(), p => p.state.board[0].type = '<script>', p => p.state.hands[0].W = -1, p => p.state.hands[0].T = 33, p => p.rules.tryMode = 'magic', p => p.rules.drops = 'true', p => p.state.history = ['x'.repeat(181)]]) {
    const bad = clone(original); mutate(bad); assert.throws(() => validateSave(bad));
  }
});
test('unknown saved fields cannot poison the evaluator', () => {
  const saved = { version: 1, state: initialState(), rules: { ...DEFAULT_RULES, extra: 'ignore' } };
  saved.state.hands[0].unknown = 999;
  saved.state.board[0].extra = 'ignore';
  const clean = validateSave(saved);
  assert.equal(clean.state.hands[0].unknown, undefined);
  assert.equal(clean.state.board[0].extra, undefined);
  assert.equal(clean.rules.extra, undefined);
  assert.ok(Number.isFinite(evaluate(clean.state, clean.rules)));
});
test('TT produces real transposition hits and a zero horizon is not a draw proof', () => {
  const s = position([[0, 0, 'K'], [15, 1, 'K']], { height: 4 });
  const r = rules({ drops: false, repetition: false });
  const cached = search(s, r, { maxDepth: 6, timeMs: 2000 });
  const uncached = search(s, r, { maxDepth: 6, timeMs: 2000, useTT: false });
  assert.ok(cached.hits > 0); assert.ok(cached.nodes < uncached.nodes);
  assert.equal(cached.score, uncached.score); assert.equal(cached.score, 0);
  assert.equal(cached.outcome, 'unknown'); assert.equal(cached.solved, false);
});
test('identical boards with different repetition counts do not share a draw result', () => {
  const s = position([[0, 0, 'K'], [15, 1, 'K']], { height: 4 });
  const key = positionKey(s), r = rules({ drops: false });
  const one = search(s, r, { maxDepth: 4, timeMs: 1000 });
  const repeated = clone(s); repeated.history = [key, key, key];
  const three = search(repeated, r, { maxDepth: 4, timeMs: 1000 });
  assert.equal(one.outcome, 'unknown'); assert.equal(three.outcome, 'draw');
});
test('validation requires a single leader per side; move labels use Korean coordinates', () => {
  const s = emptyState(); assert.equal(validatePosition(s).length, 2);
  s.board[0] = { side: 0, type: 'K' }; s.board[1] = { side: 0, type: 'K' }; s.board[11] = { side: 1, type: 'K' };
  assert.equal(validatePosition(s).length, 1);
  assert.equal(describeMove({ from: 0, to: 4 }, s), '리더 A1 → A2');
  assert.equal(describeMove({ drop: 'T', to: 5 }, s), '거북이 투입 · B2');
});

test('a saved captured dolphin can change the result to a forced win by drop', () => {
  const state = position([[0, 0, 'K'], [2, 1, 'K'], [7, 0, 'D']]);
  state.hands[0].D = 1;
  resetHistory(state);
  const loaded = validateSave(JSON.parse(JSON.stringify({ version: 1, state, rules: rules() })));
  const result = search(loaded.state, loaded.rules, { maxDepth: 1 });
  assert.equal(result.outcome, 'win');
  assert.deepEqual(result.pv[0], { drop: 'D', to: 3 });
  const next = applyMove(loaded.state, result.pv[0], loaded.rules);
  assert.equal(next.hands[0].D, 0);
  assert.deepEqual(next.board[3], { side: 0, type: 'D' });
  assert.notEqual(search(loaded.state, { ...loaded.rules, drops: false }, { maxDepth: 1 }).outcome, 'win');
});

test('captured material has evaluation value only when it can be reused', () => {
  const state = position(kings);
  const withDolphin = clone(state);
  withDolphin.hands[0].D = 1;
  const withoutDrops = rules({ drops: false });
  assert.ok(evaluate(withDolphin, rules()) > evaluate(state, rules()));
  assert.equal(evaluate(withDolphin, withoutDrops), evaluate(state, withoutDrops));
});
