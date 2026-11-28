import { TYPES, HAND_TYPES, NAMES, ICONS, DEFAULT_RULES, emptyState, initialState, clone, forward, vectors, attacks, resetHistory, reachesPromotionRank, terminal, applyMove, legalMoves, validatePosition, validateSave, coordinate, describeMove } from './engine.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const STORAGE = 'animal-shogi-lab-v1';
let rules = { ...DEFAULT_RULES }, state = initialState(3, rules), mode = 'edit', selection = null;
let undoStack = [], result = null, resultState = null, preview = null, worker = null, requestId = 0, busy = false;
let pendingPromotion = null, drag = null, suppressClick = false, toastTimer;

function toast(message) {
  $('#toast').textContent = message; $('#toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 3500);
}
function payload() { return { version: 1, state, rules }; }
try {
  const saved = localStorage.getItem(STORAGE);
  if (saved) ({ state, rules } = validateSave(JSON.parse(saved)));
} catch { toast('저장한 판을 읽지 못해 기본 예시를 열었습니다.'); }
function persist(explicit = false) {
  try {
    localStorage.setItem(STORAGE, JSON.stringify(payload()));
    $('#save-status').textContent = '이 브라우저에 저장됨';
    if (explicit) toast('현재 판과 규칙을 이 브라우저에 저장했습니다.');
  } catch {
    $('#save-status').textContent = '저장 불가 · 파일로 내보내세요';
    if (explicit) toast('브라우저 저장 공간을 사용할 수 없습니다. 파일로 내보내 주세요.');
  }
}
function stopWorker(keep = false) {
  if (worker) { worker.terminate(); worker = null; }
  busy = false; requestId++;
  $('#analyze').disabled = false; $('#analyze').textContent = '최적수 분석'; $('#stop').hidden = true;
  if (keep) { renderResult(); toast(result ? '완료한 깊이의 분석 결과를 표시합니다.' : '계산을 중지했습니다. 아직 완료한 깊이가 없습니다.'); }
}
function invalidate() {
  stopWorker(); result = null; resultState = null; preview = null; selection = null;
}
function commit(fn, { reset = true } = {}) {
  const previous = { state: clone(state), rules: { ...rules } };
  const changed = fn();
  if (changed === false) return;
  undoStack.push(previous); if (undoStack.length > 100) undoStack.shift();
  if (reset) resetHistory(state);
  invalidate(); persist(); render();
}
function pieceMarkup(p) {
  const dir = forward(p.side, rules);
  return `<span class="piece side-${p.side} type-${p.type}"><span class="piece-icon" data-icon="${p.type}">${ICONS[p.type]}</span><span class="piece-name">${NAMES[p.type]}</span><span class="piece-forward ${dir < 0 ? 'left' : ''}">${dir > 0 ? '▸' : '◂'}</span></span>`;
}
function selectionMoves() {
  if (!selection) return [];
  if (mode === 'edit') {
    if (selection.source !== 'hand') return [];
    return state.board.flatMap((piece, to) => piece ? [] : [{ to }]);
  }
  return legalMoves(state, rules).filter(m => selection.source === 'board' ? m.from === selection.index : selection.source === 'hand' && selection.side === state.turn && m.drop === selection.type);
}
function renderBoard() {
  const focusedCell = document.activeElement?.dataset.cell;
  const shown = preview?.state || state;
  const threats = $('#threats').checked ? attacks(shown, 1, rules) : new Set();
  const destinations = new Set(preview ? [] : selectionMoves().map(m => m.to));
  const best = !preview && result?.pv[0];
  $('#board').innerHTML = shown.board.map((p, i) => {
    const classes = ['cell'];
    if (i % 4 === (rules.aHome === 'left' ? 0 : 3)) classes.push('home-a');
    if (i % 4 === (rules.aHome === 'left' ? 3 : 0)) classes.push('home-b');
    if (!preview && selection?.source === 'board' && selection.index === i) classes.push('selected');
    if (destinations.has(i)) classes.push('legal');
    if (threats.has(i)) classes.push('threat');
    if (best?.to === i || preview?.move.to === i) classes.push('pv-target');
    const dropType = best?.to === i ? best.drop : null;
    if (dropType) classes.push('pv-drop');
    const label = `${coordinate(i)} ${p ? `${p.side === 0 ? '내' : '상대'} ${NAMES[p.type]}` : '빈칸'}${threats.has(i) ? ' · 상대 공격 범위' : ''}${dropType ? ` · ${NAMES[dropType]} 추천 투입 위치` : ''}`;
    const dropPreview = dropType ? `<span class="drop-preview" aria-hidden="true"><span data-icon="${dropType}">${ICONS[dropType]}</span><small>${NAMES[dropType]} 투입</small></span>` : '';
    return `<button class="${classes.join(' ')}" data-cell="${i}" data-drop="cell" aria-label="${label}"${p ? ` data-source="board" data-index="${i}"` : ''}>${p ? pieceMarkup(p) : dropPreview}<span class="cell-label">${coordinate(i)}</span></button>`;
  }).join('');
  $('#row-labels').style.gridTemplateRows = `repeat(${shown.height}, 1fr)`;
  $('#row-labels').innerHTML = Array.from({ length: shown.height }, (_, i) => `<span>${i + 1}</span>`).join('');
  const currentMove = preview?.move || best;
  if (currentMove && !currentMove.drop) {
    const point = index => `${(index % 4 + .5) * 100} ${(Math.floor(index / 4) + .5) * 100}`;
    const [x1, y1] = point(currentMove.from).split(' '), [x2, y2] = point(currentMove.to).split(' ');
    $('#arrows').setAttribute('viewBox', `0 0 400 ${shown.height * 100}`);
    $('#arrows').innerHTML = `<defs><marker id="arrow-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3" markerHeight="3" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#008d8c"/></marker></defs><line x1="${x1}" y1="${y1}" x2="${Number(x2) - (Number(x2) - Number(x1)) * .14}" y2="${Number(y2) - (Number(y2) - Number(y1)) * .14}" stroke="#008d8c" stroke-width="6" stroke-linecap="round" opacity=".83" marker-end="url(#arrow-head)"/>`;
  } else $('#arrows').innerHTML = '';
  $('#preview-banner').hidden = !preview;
  if (preview) $('#preview-label').textContent = `예상 ${preview.step}수 후 · 다음은 ${shown.turn === 0 ? '내' : '상대'} 차례`;
  if (focusedCell !== undefined) $(`[data-cell="${focusedCell}"]`)?.focus({ preventScroll: true });
}
function renderInventory() {
  const active = document.activeElement;
  const focusedSource = active?.dataset.source && active.dataset.source !== 'board' ? sourceFrom(active) : null;
  const shown = preview?.state || state;
  for (const side of [0, 1]) {
    const h = shown.hands[side];
    const owner = side === 0 ? '내' : '상대';
    const dot = side === 0 ? 'mine' : 'theirs';
    const editable = mode === 'edit' && !preview;
    const items = HAND_TYPES.filter(type => h[type]).map(type => {
      const chosen = selection?.source === 'hand' && selection.side === side && selection.type === type;
      const recommended = !preview && side === state.turn && result?.pv[0]?.drop === type;
      return `<button class="hand-piece ${chosen ? 'chosen' : ''} ${recommended ? 'recommended-hand' : ''}" data-source="hand" data-side="${side}" data-type="${type}" aria-label="${owner} 포획 ${NAMES[type]} ${h[type]}개${recommended ? ' · 추천 투입 기물' : ''}" aria-pressed="${chosen}" ${preview ? 'disabled' : ''}><span aria-hidden="true" data-icon="${type}">${ICONS[type]}</span><small>${NAMES[type]}</small><b>×${h[type]}</b></button>`;
    }).join('');
    const add = editable ? HAND_TYPES.map(type =>
      `<button type="button" data-add-hand="${type}" data-side="${side}" aria-label="${owner} 포획 ${NAMES[type]} 추가">+${NAMES[type]}</button>`
    ).join('') : '';
    $(`#hand-${side}`).innerHTML = `
      <h3><i class="team-dot ${dot}"></i>${owner} 포획 기물</h3>
      <div class="hand" data-drop="hand" data-side="${side}" aria-label="${owner} 포획 기물 보관함">
        ${items || '<span class="hand-empty">포획 기물 없음</span>'}
      </div>
      ${add ? `<div class="hand-add">${add}</div>` : ''}`;
    const palette = TYPES.map(type => {
      const chosen = selection?.source === 'palette' && selection.side === side && selection.type === type;
      const iconClass = type === 'K' ? 'king-icon' : type === 'G' ? 'gold-icon' : '';
      return `<button data-source="palette" data-side="${side}" data-type="${type}" class="${chosen ? 'chosen' : ''}" aria-label="${owner} ${NAMES[type]} 추가" ${editable ? '' : 'disabled'}><span class="${iconClass}" data-icon="${type}">${ICONS[type]}</span><small>${NAMES[type]}</small></button>`;
    }).join('');
    $(`#inventory-${side}`).hidden = mode !== 'edit' || Boolean(preview);
    $(`#inventory-${side}`).innerHTML = `<h3><i class="team-dot ${dot}"></i>${owner} 기물 추가</h3><div class="palette">${palette}</div>`;
  }
  if (focusedSource) $(`[data-source="${focusedSource.source}"][data-side="${focusedSource.side}"][data-type="${focusedSource.type}"]`)?.focus({ preventScroll: true });
}
function renderGuides() {
  $('#movement-guide').innerHTML = TYPES.map(type => {
    const allowed = vectors(type, 0, rules).map(([dx, dy]) => (dy + 1) * 3 + dx + 1);
    return `<div class="guide-card"><div class="guide-name"><span data-icon="${type}">${ICONS[type]}</span>${NAMES[type]}<small>${type === 'T' ? '전방 한 칸' : type === 'G' ? '여섯 방향' : type === 'K' ? '모든 방향' : type === 'W' ? '대각선' : '상하좌우'}</small></div><div class="mini-board" role="img" aria-label="${NAMES[type]} 이동 방향">${Array.from({ length: 9 }, (_, i) => `<i class="${i === 4 ? 'center' : allowed.includes(i) ? 'allowed' : ''}"></i>`).join('')}</div></div>`;
  }).join('');
}
function render() {
  $$('[data-size]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.size) === state.height)));
  $$('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  $('#home').value = rules.aHome;
  const turnButton = $('#turn');
  const currentTurn = state.turn === 0 ? '내 차례' : '상대 차례';
  const nextTurn = state.turn === 0 ? '상대 차례' : '내 차례';
  turnButton.dataset.side = String(state.turn);
  $('#turn-name').textContent = currentTurn;
  turnButton.setAttribute('aria-label', `다음 차례: ${currentTurn}. 누르면 ${nextTurn}로 변경`);
  $$('[data-rule]').forEach(el => el.type === 'checkbox' ? el.checked = rules[el.dataset.rule] : el.value = rules[el.dataset.rule]);
  $('#board-layout').dataset.home = rules.aHome;
  $('#undo').disabled = !undoStack.length;
  $('#trash').hidden = mode !== 'edit' || Boolean(preview);
  $('#trash').setAttribute('aria-disabled', String(!selection));
  $('#selection-info').hidden = !selection;
  if (selection) {
    const type = selection.source === 'board' ? state.board[selection.index]?.type : selection.type;
    $('#selection-info').textContent = `${NAMES[type]} 선택됨 · ${mode === 'edit' ? '놓을 칸을 선택하세요.' : '표시된 칸에 둘 수 있습니다.'}`;
  }
  const handSummary = state.hands.map((hand, side) => {
    const pieces = HAND_TYPES.filter(type => hand[type]).map(type => `${NAMES[type]} ×${hand[type]}`);
    return `${side === 0 ? '내' : '상대'} 포획 기물 · ${pieces.join(', ') || '없음'}`;
  });
  $('#analysis-hands').textContent = [...handSummary, rules.drops ? '재투입 허용' : '재투입 꺼짐 · 분석에서 제외'].join(' / ');
  renderBoard(); renderInventory(); renderGuides(); renderResult();
}
function renderResult() {
  const area = $('#analysis-result');
  area.hidden = !busy && !result;
  if (!result) {
    area.textContent = busy ? '가능한 수를 계산하고 있습니다…' : '';
    return;
  }
  const root = resultState, sideName = root.turn === 0 ? '내' : '상대';
  const proved = result.solved, won = result.score > 0, isDraw = proved && result.score === 0;
  const title = proved ? isDraw ? '무승부가 증명되었습니다' : `${sideName} ${won ? '승리' : '패배'}가 증명되었습니다` : result.depth === 0 ? '완료한 탐색 깊이가 없습니다' : Math.abs(result.score) < 40 ? '팽팽한 국면으로 평가합니다' : `${result.score > 0 ? sideName : root.turn === 0 ? '상대' : '내'} 쪽이 유리해 보입니다`;
  const best = result.pv[0];
  const moves = []; let p = clone(root);
  for (const [i, m] of result.pv.entries()) {
    moves.push(`<li><button data-pv="${i + 1}" class="${preview?.step === i + 1 ? 'active' : ''}"><span class="move-num">${i + 1}</span><span class="move-side ${p.turn === 1 ? 'opponent' : ''}">${p.turn === 0 ? '나' : '상대'}</span><span>${describeMove(m, p)}</span></button></li>`);
    p = applyMove(p, m, rules);
  }
  const distance = proved && !isDraw ? ` · 최선 대응 시 ${1_000_000 - Math.abs(result.score)}수 이내 종결` : '';
  area.innerHTML = `<span class="result-status ${proved ? won || isDraw ? '' : 'loss' : 'unknown'}">${busy ? '계산 중 · ' : ''}${proved ? '탐색으로 확정' : '깊이 제한 평가 · 미확정'}</span><h3 class="result-title">${title}</h3><p class="result-description">${proved ? `현재 규칙과 기록을 기준으로 판정했습니다${distance}.` : `완료한 ${result.depth}수 깊이 기준입니다. 더 깊은 탐색에서 추천과 평가가 달라질 수 있습니다.`}</p><div class="result-stats"><span>${result.depth}수 탐색</span><span>${result.nodes.toLocaleString()} 국면</span><span>${(result.elapsedMs / 1000).toFixed(2)}초</span><span>캐시 ${result.hits.toLocaleString()}회</span></div>${best ? `<div class="recommendation"><small>${sideName} 차례의 추천수${best.drop ? ' · 포획 기물 재투입' : ' · 보드 화살표'}</small><strong>${describeMove(best, root)}</strong><button id="apply-best" class="button" ${busy ? 'disabled' : ''}>${best.drop ? `${coordinate(best.to)}에 ${NAMES[best.drop]} 투입` : '이 수 두기'}</button></div><div class="pv-heading">예상 수순 <div class="pv-subtitle">각 수를 누르면 해당 위치를 미리 봅니다.</div></div><ol class="pv">${moves.join('')}</ol>` : `<p class="result-description">${proved ? '현재 국면은 이미 종결되었거나 둘 수 있는 수가 없습니다.' : '아직 추천수가 없습니다. 시간을 늘려 다시 분석해 주세요.'}</p>`}${busy ? '<p class="result-description">더 깊은 수순을 계산하고 있습니다…</p>' : ''}`;
}
function selectSource(source) {
  if (preview) { toast('현재 판으로 돌아간 뒤 기물을 옮겨 주세요.'); return; }
  if (source.source === 'palette' && mode !== 'edit') return;
  const p = source.source === 'board' ? state.board[source.index] : source;
  if (mode === 'play' && source.source === 'hand' && !rules.drops) {
    toast('현재 규칙에서 포획 기물 재투입이 꺼져 있습니다.');
    return;
  }
  if (mode === 'play' && p.side !== state.turn) { toast('현재 차례의 기물을 선택해 주세요.'); return; }
  selection = JSON.stringify(selection) === JSON.stringify(source) ? null : source;
  render();
}
function sourceFrom(el) {
  if (!el?.dataset.source) return null;
  return el.dataset.source === 'board' ? { source: 'board', index: Number(el.dataset.index) } : { source: el.dataset.source, side: Number(el.dataset.side), type: el.dataset.type };
}
function executeMove(move) {
  const end = terminal(state, rules);
  if (end) { toast(`종료된 판입니다 (${end.reason}). 자유 배치에서 수정할 수 있습니다.`); return; }
  commit(() => { state = applyMove(state, move, rules); }, { reset: false });
  const done = terminal(state, rules);
  if (done) toast(done.winner === null ? `무승부 · ${done.reason}` : `${done.winner === 0 ? '내' : '상대'} 승리 · ${done.reason}`);
  else if (!legalMoves(state, rules).length) toast(rules.stalemate === 'draw' ? '합법 수 없음 · 무승부' : `합법 수 없음 · ${state.turn === 0 ? '내' : '상대'} 패배`);
}
function placeOnCell(source, to) {
  if (preview || !source) return;
  if (source.source === 'hand' && state.board[to]) {
    toast('포획 기물은 빈칸에 놓아 주세요.');
    return;
  }
  if (mode === 'play') {
    if (source.source === 'palette') return;
    const moves = legalMoves(state, rules).filter(m => m.to === to && (source.source === 'board' ? m.from === source.index : source.side === state.turn && m.drop === source.type));
    if (!moves.length) { toast('선택한 규칙에서 둘 수 없는 수입니다.'); return; }
    if (moves.length === 2) {
      pendingPromotion = moves; $('#promotion-dialog').showModal(); return;
    }
    executeMove(moves[0]); return;
  }
  if (source.source === 'board' && source.index === to) { selection = null; render(); return; }
  commit(() => {
    let p;
    if (source.source === 'board') { p = state.board[source.index]; state.board[source.index] = null; }
    else {
      p = { side: source.side, type: source.type };
      if (source.source === 'hand') {
        if (!state.hands[source.side][source.type]) return false;
        state.hands[source.side][source.type]--;
      }
    }
    const target = state.board[to];
    // Friendly pieces swap, enemy non-leaders move into the capturer's hand.
    if (target && target.side === p.side && source.source === 'board') state.board[source.index] = target;
    else if (target && target.side !== p.side && target.type !== 'K') {
      const t = target.type === 'G' ? 'T' : target.type;
      state.hands[p.side][t] = Math.min(32, state.hands[p.side][t] + 1);
    }
    const promote = source.source === 'board' && rules.promotion === 'forced'
      && reachesPromotionRank(p, source.index, to, rules);
    state.board[to] = promote ? { ...p, type: 'G' } : { ...p };
  });
}
function putInHand(source, side) {
  if (mode !== 'edit' || !source || preview) return;
  const p = source.source === 'board' ? state.board[source.index] : source;
  const type = p.type === 'G' ? 'T' : p.type;
  if (type === 'K') { toast('리더는 포획 보관함에 넣을 수 없습니다.'); return; }
  if (source.source === 'hand' && source.side === side) return;
  if (state.hands[side][type] >= 32) { toast('한 종류는 최대 32개까지 보관할 수 있습니다.'); return; }
  commit(() => {
    if (source.source === 'board') state.board[source.index] = null;
    if (source.source === 'hand') state.hands[source.side][source.type]--;
    state.hands[side][type]++;
  });
}
function deleteSource(source) {
  if (mode !== 'edit' || !source || preview) return;
  if (source.source === 'palette') { selection = null; render(); return; }
  commit(() => {
    if (source.source === 'board') state.board[source.index] = null;
    else state.hands[source.side][source.type]--;
  });
}
function analyze() {
  const problems = validatePosition(state);
  if (problems.length) { toast(problems.join(' ')); return; }
  stopWorker(); result = null; resultState = clone(state); preview = null; selection = null;
  busy = true; const id = ++requestId;
  $('#analyze').disabled = true; $('#analyze').textContent = '수순 계산 중…'; $('#stop').hidden = false;
  render();
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.id !== id) return;
      if (data.type === 'error') { stopWorker(); toast(`계산 오류: ${data.message}`); renderResult(); return; }
      result = data.result;
      if (data.type === 'done') stopWorker();
      renderBoard(); renderInventory(); renderResult();
    };
    worker.onerror = () => { stopWorker(); toast('계산 작업자를 실행할 수 없습니다. 로컬 서버나 배포 주소로 접속해 주세요.'); renderResult(); };
    worker.postMessage({ id, state: clone(state), rules: { ...rules }, options: { maxDepth: Number($('#depth').value), timeMs: Number($('#time').value) } });
  } catch { stopWorker(); renderResult(); toast('이 환경에서 계산 작업자를 실행할 수 없습니다.'); }
}
function showPV(step) {
  if (!result || busy) return;
  let s = clone(resultState), before, move;
  for (const m of result.pv.slice(0, step)) { before = s; move = m; s = applyMove(s, m, rules); }
  preview = { state: s, step, before, move }; selection = null; render();
}
document.addEventListener('click', e => {
  if (suppressClick) return;
  const cell = e.target.closest('[data-cell]');
  if (cell) {
    const index = Number(cell.dataset.cell);
    if (preview) return;
    if (selection) {
      if (mode === 'play' && state.board[index]?.side === state.turn && selection.source !== 'hand') selectSource({ source: 'board', index });
      else placeOnCell(selection, index);
    } else if (state.board[index]) selectSource({ source: 'board', index });
    return;
  }
  const sourceEl = e.target.closest('[data-source]');
  if (sourceEl && !sourceEl.disabled) { selectSource(sourceFrom(sourceEl)); return; }
  const add = e.target.closest('[data-add-hand]');
  if (add) { putInHand({ source: 'palette', type: add.dataset.addHand, side: Number(add.dataset.side) }, Number(add.dataset.side)); return; }
  const hand = e.target.closest('[data-drop="hand"]');
  if (hand && selection) { putInHand(selection, Number(hand.dataset.side)); return; }
  const size = e.target.closest('[data-size]');
  if (size && Number(size.dataset.size) !== state.height) {
    const height = Number(size.dataset.size);
    commit(() => {
      if (height === 3) for (const p of state.board.slice(12)) if (p && p.type !== 'K') {
        const t = p.type === 'G' ? 'T' : p.type;
        state.hands[p.side][t] = Math.min(32, state.hands[p.side][t] + 1);
      }
      state.board = Array.from({ length: height * 4 }, (_, i) => state.board[i] || null); state.height = height;
    });
    toast(height === 3 ? '4×3으로 변경했습니다. 없어진 행의 일반 기물은 보관함으로 옮겼습니다. 리더 위치를 확인해 주세요.' : '4×4 변형입니다. 기존 판 아래에 한 행을 추가했습니다.'); return;
  }
  const modeButton = e.target.closest('[data-mode]');
  if (modeButton) { mode = modeButton.dataset.mode; selection = null; preview = null; render(); return; }
  const pv = e.target.closest('[data-pv]'); if (pv) { showPV(Number(pv.dataset.pv)); return; }
  if (e.target.closest('#apply-best') && result?.pv[0] && !busy) executeMove(result.pv[0]);
  e.target.closest('.file-menu-items button')?.closest('details')?.removeAttribute('open');
});
$('#home').onchange = e => commit(() => { rules.aHome = e.target.value; });
$('#turn').onclick = () => commit(() => { state.turn = 1 - state.turn; });
$$('[data-rule]').forEach(el => el.onchange = () => commit(() => { rules[el.dataset.rule] = el.type === 'checkbox' ? el.checked : el.value; }));
$('#threats').onchange = renderBoard;
$('#open-rules').onclick = () => $('#rules').showModal();
$('#analyze').onclick = analyze;
$('#stop').onclick = () => stopWorker(true);
$('#undo').onclick = () => {
  const previous = undoStack.pop(); if (!previous) return;
  ({ state, rules } = previous); invalidate(); persist(); render();
};
$('#clear').onclick = () => commit(() => { state = emptyState(state.height); });
$('#demo').onclick = () => commit(() => { state = initialState(state.height, rules); });
$('#screenshot').onclick = () => commit(() => {
  state = emptyState(3);
  for (const [i, side, type] of [[1, 0, 'K'], [5, 0, 'D'], [3, 1, 'W'], [7, 1, 'K'], [8, 1, 'D'], [11, 1, 'W']]) state.board[i] = { side, type };
  state.hands[0].T = 1; state.hands[1].T = 1; rules.aHome = 'left';
});
$('#trash').onclick = () => deleteSource(selection);
$('#save').onclick = () => persist(true);
$('#export').onclick = () => {
  const blob = new Blob([JSON.stringify(payload(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = `동물장기-${state.height === 3 ? '4x3' : '4x4'}-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('#import').onclick = () => $('#file').click();
$('#file').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    if (file.size > 2_000_000) throw new Error('저장 파일은 2MB 이하여야 합니다.');
    const loaded = validateSave(JSON.parse(await file.text()));
    commit(() => { ({ state, rules } = loaded); }, { reset: false }); toast('판과 규칙을 불러왔습니다.');
  } catch (error) { toast(`불러오기 실패: ${error.message}`); }
  e.target.value = '';
};
$('#exit-preview').onclick = () => { preview = null; render(); };
$('#promote-yes').onclick = () => { $('#promotion-dialog').close(); if (pendingPromotion) executeMove(pendingPromotion.find(m => m.promote)); pendingPromotion = null; };
$('#promote-no').onclick = () => { $('#promotion-dialog').close(); if (pendingPromotion) executeMove(pendingPromotion.find(m => !m.promote)); pendingPromotion = null; };
$('#promotion-dialog').oncancel = () => { pendingPromotion = null; };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { selection = null; preview = null; render(); }
  if (['Delete', 'Backspace'].includes(e.key) && !['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) && selection && mode === 'edit') { e.preventDefault(); deleteSource(selection); }
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) && e.target.dataset.cell) {
    e.preventDefault(); const i = Number(e.target.dataset.cell);
    const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (i % 4 + dx >= 0 && i % 4 + dx < 4 && Math.floor(i / 4) + dy >= 0 && Math.floor(i / 4) + dy < state.height) $(`[data-cell="${i + dx + dy * 4}"]`).focus();
  }
});
// Pointer-based drag works for mouse, touch, and pen. Click selection remains
// available for keyboard users and for devices without precise dragging.
document.addEventListener('pointerdown', e => {
  const el = e.target.closest('[data-source]');
  if (!el || el.disabled || preview || e.button !== 0) return;
  const source = sourceFrom(el), p = source.source === 'board' ? state.board[source.index] : source;
  if (mode === 'play' && (p.side !== state.turn || source.source === 'palette')) return;
  drag = { source, x: e.clientX, y: e.clientY, active: false, type: p.type, pointerId: e.pointerId };
});
document.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (!drag.active && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 7) {
    drag.active = true; document.body.classList.add('dragging');
    drag.ghost = document.createElement('div'); drag.ghost.className = 'drag-ghost';
    const icon = document.createElement('span');
    icon.dataset.icon = drag.type;
    icon.textContent = ICONS[drag.type];
    drag.ghost.append(icon);
    document.body.append(drag.ghost);
  }
  if (!drag.active) return;
  e.preventDefault(); drag.ghost.style.left = `${e.clientX}px`; drag.ghost.style.top = `${e.clientY}px`;
  $$('.drop-hover').forEach(el => el.classList.remove('drop-hover'));
  const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drop],#trash');
  target?.classList.add('drop-hover');
}, { passive: false });
function endDrag(e, canceled = false) {
  if (!drag) return;
  const current = drag; drag = null;
  current.ghost?.remove(); document.body.classList.remove('dragging'); $$('.drop-hover').forEach(el => el.classList.remove('drop-hover'));
  if (!current.active) return;
  suppressClick = true; setTimeout(() => { suppressClick = false; }, 100);
  if (canceled) return;
  const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drop],#trash');
  if (target?.dataset.drop === 'cell') placeOnCell(current.source, Number(target.dataset.cell));
  else if (target?.dataset.drop === 'hand') putInHand(current.source, Number(target.dataset.side));
  else if (target?.id === 'trash') deleteSource(current.source);
}
document.addEventListener('pointerup', e => endDrag(e));
document.addEventListener('pointercancel', e => endDrag(e, true));
window.addEventListener('beforeunload', () => worker?.terminate());
if (location.protocol === 'file:') toast('분석 기능은 로컬 서버나 배포 주소로 접속해야 실행됩니다. README의 실행 방법을 참고하세요.');
render();
const startupStatus = $('#startup-status');
if (startupStatus) startupStatus.hidden = true;
persist();
