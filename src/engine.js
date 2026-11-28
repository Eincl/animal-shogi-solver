// Pure game rules. Coordinates are screen coordinates; forward is horizontal.
export const TYPES = ['K', 'W', 'D', 'T', 'G'];
export const HAND_TYPES = ['W', 'D', 'T'];
export const NAMES = { K: '리더', W: '고래', D: '돌고래', T: '거북이', G: '금거북이' };
export const ICONS = { K: '♛', W: '🐋', D: '🐬', T: '🐢', G: '🐢' };
export const DEFAULT_RULES = Object.freeze({
  aHome: 'left', tryMode: 'safe', promotion: 'forced', drops: true,
  deadDrop: true, doubleTurtle: false, turtleMate: false,
  royalSafety: true, repetition: true, stalemate: 'loss',
});
export function emptyState(height = 3) {
  return { width: 4, height, board: Array(4 * height).fill(null),
    hands: [{ W: 0, D: 0, T: 0 }, { W: 0, D: 0, T: 0 }], turn: 0, history: [] };
}
export function initialState(height = 3, rules = DEFAULT_RULES) {
  const s = emptyState(height);
  const left = rules.aHome === 'left' ? 0 : 1;
  for (const [x, side] of [[0, left], [3, 1 - left]]) {
    const pieces = side === 0 ? ['W', 'K', 'D'] : ['D', 'K', 'W'];
    pieces.forEach((type, y) => { s.board[y * 4 + x] = { side, type }; });
    s.board[4 + (x === 0 ? 1 : 2)] = { side, type: 'T' };
  }
  return resetHistory(s);
}
export const clone = s => structuredClone(s);
export function forward(side, rules) { return (rules.aHome === 'left' ? 1 : -1) * (side === 0 ? 1 : -1); }
export function goal(side, rules) { return forward(side, rules) === 1 ? 3 : 0; }
export function reachesPromotionRank(piece, from, to, rules) {
  if (piece.type !== 'T') return false;
  const lastFile = goal(piece.side, rules);
  return from % 4 !== lastFile && to % 4 === lastFile;
}
export function vectors(type, side, rules) {
  const f = forward(side, rules);
  switch (type) {
    case 'K': return [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    case 'W': return [[1, 1], [1, -1], [-1, 1], [-1, -1]];
    case 'D': return [[1, 0], [-1, 0], [0, 1], [0, -1]];
    case 'T': return [[f, 0]];
    case 'G': return [[f, 0], [f, 1], [f, -1], [0, 1], [0, -1], [-f, 0]];
    default: return [];
  }
}
export function attacks(s, side, rules) {
  const result = new Set();
  s.board.forEach((p, i) => {
    if (!p || p.side !== side) return;
    for (const [dx, dy] of vectors(p.type, side, rules)) {
      const x = i % 4 + dx, y = Math.floor(i / 4) + dy;
      if (x >= 0 && x < 4 && y >= 0 && y < s.height) result.add(y * 4 + x);
    }
  });
  return result;
}
export function positionKey(s) {
  return `${s.height}|${s.turn}|${s.board.map(p => p ? `${p.side}${p.type}` : '.').join('')}|${s.hands.map(h => HAND_TYPES.map(t => h[t]).join(',')).join('/')}`;
}
export function resetHistory(s) { s.history = [positionKey(s)]; return s; }
export function terminal(s, rules) {
  const kings = [s.board.findIndex(p => p?.side === 0 && p.type === 'K'), s.board.findIndex(p => p?.side === 1 && p.type === 'K')];
  if (kings[0] < 0 || kings[1] < 0) {
    if (kings[0] < 0 && kings[1] < 0) return { winner: null, reason: '양측 리더 없음' };
    return { winner: kings[0] < 0 ? 1 : 0, reason: '리더 포획' };
  }
  if (rules.tryMode !== 'off') {
    // Only the previous mover may claim immediate TRY. In survive mode,
    // a leader claims TRY at the beginning of its own following turn.
    const side = rules.tryMode === 'survive' ? s.turn : 1 - s.turn;
    const king = kings[side];
    if (king % 4 === goal(side, rules) &&
        (rules.tryMode !== 'safe' || !attacks(s, 1 - side, rules).has(king))) {
      return { winner: side, reason: 'TRY' };
    }
  }
  if (rules.repetition) {
    const key = positionKey(s);
    if (s.history?.filter(k => k === key).length >= 3) return { winner: null, reason: '동일 국면 3회' };
  }
  return null;
}
export function applyMove(s, move, rules, record = true) {
  const next = { ...s, board: s.board.slice(), hands: s.hands.map(h => ({ ...h })), turn: 1 - s.turn };
  let piece;
  if (move.drop) {
    piece = { side: s.turn, type: move.drop };
    next.hands[s.turn][move.drop]--;
  } else {
    piece = { ...s.board[move.from] };
    next.board[move.from] = null;
    const captured = s.board[move.to];
    if (captured && captured.type !== 'K') next.hands[s.turn][captured.type === 'G' ? 'T' : captured.type]++;
    if (move.promote) piece.type = 'G';
  }
  next.board[move.to] = piece;
  next.history = record ? [...(s.history || []), positionKey(next)] : s.history;
  return next;
}
function pseudoMoves(s, rules) {
  const moves = [], side = s.turn;
  s.board.forEach((p, from) => {
    if (!p || p.side !== side) return;
    for (const [dx, dy] of vectors(p.type, side, rules)) {
      const x = from % 4 + dx, y = Math.floor(from / 4) + dy;
      if (x < 0 || x > 3 || y < 0 || y >= s.height) continue;
      const to = y * 4 + x;
      if (s.board[to]?.side === side) continue;
      if (rules.promotion !== 'off' && reachesPromotionRank(p, from, to, rules)) {
        moves.push({ from, to, promote: true });
        if (rules.promotion === 'optional') moves.push({ from, to });
      } else moves.push({ from, to });
    }
  });
  if (rules.drops) for (const type of HAND_TYPES) {
    if (s.hands[side][type] <= 0) continue;
    for (let to = 0; to < s.board.length; to++) {
      if (s.board[to]) continue;
      if (type === 'T') {
        if (rules.deadDrop && to % 4 === goal(side, rules)) continue;
        // A file runs along forward: turtles in the same horizontal row.
        if (rules.doubleTurtle && s.board.some((p, i) => p?.side === side && p.type === 'T' && Math.floor(i / 4) === Math.floor(to / 4))) continue;
      }
      moves.push({ drop: type, to });
    }
  }
  return moves;
}
export function legalMoves(s, rules, skipTurtleMate = false) {
  if (terminal(s, rules)) return [];
  return pseudoMoves(s, rules).filter(m => {
    const n = applyMove(s, m, rules);
    const king = n.board.findIndex(p => p?.side === s.turn && p.type === 'K');
    if (rules.royalSafety && (king < 0 || attacks(n, 1 - s.turn, rules).has(king))) return false;
    if (rules.turtleMate && !skipTurtleMate && m.drop === 'T') {
      const enemyKing = n.board.findIndex(p => p?.side === n.turn && p.type === 'K');
      // Only a direct turtle check can constitute a prohibited pawn-drop mate.
      const target = m.to + forward(s.turn, rules);
      if (enemyKing === target && !terminal(n, rules) && legalMoves(n, { ...rules, royalSafety: true }, true).length === 0) return false;
    }
    return true;
  });
}
export function validatePosition(s) {
  const errors = [];
  for (let side = 0; side < 2; side++) {
    const count = s.board.filter(p => p?.side === side && p.type === 'K').length;
    if (count !== 1) errors.push(`${side === 0 ? '내' : '상대'} 리더는 정확히 1개가 필요합니다 (현재 ${count}개).`);
  }
  return errors;
}
export function validateSave(data) {
  if (!data || data.version !== 1) throw new Error('지원하지 않는 저장 파일입니다.');
  const s = data.state, r = data.rules;
  if (!s || s.width !== 4 || ![3, 4].includes(s.height) || ![0, 1].includes(s.turn) || !Array.isArray(s.board) || s.board.length !== 4 * s.height) throw new Error('보드 형식이 올바르지 않습니다.');
  if (s.board.some(p => p !== null && (!p || ![0, 1].includes(p.side) || !TYPES.includes(p.type)))) throw new Error('알 수 없는 기물이 있습니다.');
  if (!Array.isArray(s.hands) || s.hands.length !== 2 || s.hands.some(h => !h || HAND_TYPES.some(t => !Number.isInteger(h[t]) || h[t] < 0 || h[t] > 32))) throw new Error('포획 기물 수가 올바르지 않습니다.');
  const options = { aHome: ['left', 'right'], tryMode: ['off', 'safe', 'immediate', 'survive'], promotion: ['off', 'forced', 'optional'], stalemate: ['loss', 'draw'] };
  if (!r || Object.entries(options).some(([k, v]) => !v.includes(r[k])) || ['drops', 'deadDrop', 'doubleTurtle', 'turtleMate', 'royalSafety', 'repetition'].some(k => typeof r[k] !== 'boolean')) throw new Error('규칙 설정이 올바르지 않습니다.');
  if (!Array.isArray(s.history) || s.history.length > 10000 || s.history.some(k => typeof k !== 'string' || k.length > 180)) throw new Error('국면 기록이 올바르지 않습니다.');
  const clean = { width: 4, height: s.height, turn: s.turn,
    board: s.board.map(p => p && ({ side: p.side, type: p.type })),
    hands: s.hands.map(h => Object.fromEntries(HAND_TYPES.map(t => [t, h[t]]))), history: s.history.slice() };
  if (clean.history.at(-1) !== positionKey(clean)) resetHistory(clean);
  return { state: clean, rules: Object.fromEntries(Object.keys(DEFAULT_RULES).map(k => [k, r[k]])) };
}
export const coordinate = i => `${'ABCD'[i % 4]}${Math.floor(i / 4) + 1}`;
export function describeMove(m, s) {
  return m.drop ? `${NAMES[m.drop]} 투입 · ${coordinate(m.to)}` : `${NAMES[s.board[m.from]?.type] || '기물'} ${coordinate(m.from)} → ${coordinate(m.to)}${m.promote ? ' · 승격' : ''}`;
}
