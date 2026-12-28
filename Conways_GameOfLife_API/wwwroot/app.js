'use strict';

const $ = id => document.getElementById(id);
const canvas = $('board');
const ctx = canvas.getContext('2d');

let rows = 25;
let cols = 40;
let grid = emptyGrid();
let generation = 0;      // null when unknown (after jumping to the final state)
let boardId = null;      // null when the grid on screen is not the one stored by the API
let revision = 0;        // bumped on every local change, so late responses can be discarded
let busy = false;
let playing = false;
let playTimer = null;
let cursor = { r: 0, c: 0 };
let paintValue = null;   // value being painted while dragging, null when not dragging

// Run-length encoded: b = dead, o = alive, $ = end of row.
const patterns = {
  pulsar: { rle: '2b3o3b3o2$o4bobo4bo$o4bobo4bo$o4bobo4bo$2b3o3b3o2$2b3o3b3o$o4bobo4bo$o4bobo4bo$o4bobo4bo2$2b3o3b3o' },
  pentadecathlon: { rle: '10o' },
  blinker: { rle: '3o' },
  gun: { rle: '24bo$22bobo$12b2o6b2o12b2o$11bo3bo4b2o12b2o$2o8bo5bo3b2o$2o8bo3bob2o4bobo$10bo5bo7bo$11bo3bo$12b2o', moves: true },
  glider: { rle: 'bo$2bo$3o', moves: true },
  spaceship: { rle: 'o2bo$4bo$o3bo$b4o', moves: true }
};

function emptyGrid() {
  return Array.from({ length: rows }, () => Array(cols).fill(false));
}

// ---------- Rendering ----------

function draw() {
  const ratio = window.devicePixelRatio || 1;
  const size = canvas.clientWidth / cols;
  canvas.style.aspectRatio = `${cols} / ${rows}`;
  canvas.width = Math.round(canvas.clientWidth * ratio);
  canvas.height = Math.round(size * rows * ratio);
  ctx.scale(ratio, ratio);

  const css = getComputedStyle(document.documentElement);

  ctx.strokeStyle = css.getPropertyValue('--line');
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  for (let c = 1; c < cols; c++) { ctx.moveTo(c * size, 0); ctx.lineTo(c * size, rows * size); }
  for (let r = 1; r < rows; r++) { ctx.moveTo(0, r * size); ctx.lineTo(cols * size, r * size); }
  ctx.stroke();

  ctx.fillStyle = css.getPropertyValue('--cell');
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      if (grid[r][c]) ctx.fillRect(c * size + 0.5, r * size + 0.5, size - 1, size - 1);

  if (canvas.matches(':focus-visible')) {
    ctx.strokeStyle = css.getPropertyValue('--cursor');
    ctx.lineWidth = 2;
    ctx.strokeRect(cursor.c * size + 1, cursor.r * size + 1, size - 2, size - 2);
  }

  $('generation').textContent = generation ?? '–';
}

function setStatus(message, isError = false) {
  $('status').textContent = message;
  $('status').classList.toggle('error', isError);
}

function updateControls() {
  $('play').textContent = playing ? 'Pause' : 'Play';
  for (const id of ['next', 'advance', 'final']) $(id).disabled = playing || busy;
}

// ---------- Local changes ----------

// The API has no endpoint to edit a board, so a changed grid is sent as a new one.
function gridChanged() {
  pause();
  revision++;
  boardId = null;
  generation = 0;
  setStatus('');
  draw();
}

function setCell(r, c, value) {
  if (grid[r][c] === value) return;
  grid[r][c] = value;
  gridChanged();
}

function parsePattern(rle) {
  const cells = [];
  let r = 0;
  let c = 0;
  for (const [, count, tag] of rle.matchAll(/(\d*)([bo$])/g)) {
    const n = Number(count || 1);
    if (tag === '$') { r += n; c = 0; continue; }
    if (tag === 'o') for (let i = 0; i < n; i++) cells.push([r, c + i]);
    c += n;
  }
  return cells;
}

// Moving patterns start at the top left to have room to travel, the others are centered.
function loadPattern({ rle, moves }) {
  const cells = parsePattern(rle);
  const height = Math.max(...cells.map(([r]) => r)) + 1;
  const width = Math.max(...cells.map(([, c]) => c)) + 1;
  rows = Math.max(rows, height + 4, 20);
  cols = Math.max(cols, width + 4, 20);
  $('rows').value = rows;
  $('cols').value = cols;

  const top = moves ? 2 : Math.floor((rows - height) / 2);
  const left = moves ? 2 : Math.floor((cols - width) / 2);
  grid = emptyGrid();
  for (const [r, c] of cells) grid[top + r][left + c] = true;
  gridChanged();
}

// ---------- API ----------

async function request(path, options) {
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error('Could not reach the API.');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(body?.error ?? body?.title ?? `Request failed (${response.status}).`);
  return body;
}

// Stores the grid if needed, calls the given board endpoint and applies the result.
// Returns false if it failed or if the grid was edited in the meantime.
async function run(path, apply) {
  if (busy) return false;
  busy = true;
  updateControls();
  const startedAt = revision;

  try {
    if (boardId === null) {
      const { id } = await request('board', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boardState: grid })
      });
      if (revision !== startedAt) return false;
      boardId = id;
    }

    const result = await request(`board/${boardId}/${path}`);
    if (revision !== startedAt) return false;
    setStatus('');
    apply(result);
    draw();
    return true;
  } catch (error) {
    if (revision === startedAt) {
      // The API may or may not have moved the board, so store the visible grid again next time.
      boardId = null;
      pause();
      setStatus(error.message, true);
    }
    return false;
  } finally {
    busy = false;
    updateControls();
  }
}

function next() {
  return run('next', state => {
    if (JSON.stringify(state) === JSON.stringify(grid)) {
      pause();
      setStatus('The board is static: nothing changes from here.');
      return;
    }
    grid = state;
    if (generation !== null) generation++;
  });
}

function advance(steps) {
  return run(`advance/${steps}`, state => {
    grid = state;
    if (generation !== null) generation += steps;
  });
}

function goToFinal() {
  return run('final', ({ finalState, reason }) => {
    grid = finalState;
    generation = null;
    boardId = null; // this endpoint does not update the stored board
    setStatus(reason);
  });
}

// ---------- Playback ----------

function pause() {
  playing = false;
  clearTimeout(playTimer);
  updateControls();
}

function play() {
  playing = true;
  updateControls();
  tick();
}

async function tick() {
  const startedAt = performance.now();
  await next();
  if (!playing) return;
  const interval = 1000 / Number($('speed').value);
  clearTimeout(playTimer);
  playTimer = setTimeout(tick, Math.max(0, interval - (performance.now() - startedAt)));
}

// ---------- Events ----------

function cellAt(event) {
  const box = canvas.getBoundingClientRect();
  const c = Math.floor((event.clientX - box.left - canvas.clientLeft) / canvas.clientWidth * cols);
  const r = Math.floor((event.clientY - box.top - canvas.clientTop) / canvas.clientHeight * rows);
  return r >= 0 && r < rows && c >= 0 && c < cols ? { r, c } : null;
}

canvas.addEventListener('pointerdown', event => {
  const cell = cellAt(event);
  if (event.button !== 0 || !cell) return;
  canvas.setPointerCapture(event.pointerId);
  cursor = cell;
  paintValue = !grid[cell.r][cell.c];
  setCell(cell.r, cell.c, paintValue);
});

canvas.addEventListener('pointermove', event => {
  const cell = paintValue === null ? null : cellAt(event);
  if (cell) setCell(cell.r, cell.c, paintValue);
});

canvas.addEventListener('lostpointercapture', () => { paintValue = null; });

canvas.addEventListener('keydown', event => {
  const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  if (moves[event.key]) {
    const [dr, dc] = moves[event.key];
    cursor.r = Math.min(rows - 1, Math.max(0, cursor.r + dr));
    cursor.c = Math.min(cols - 1, Math.max(0, cursor.c + dc));
    draw();
  } else if (event.key === ' ') {
    setCell(cursor.r, cursor.c, !grid[cursor.r][cursor.c]);
  } else {
    return;
  }
  event.preventDefault();
});

canvas.addEventListener('focus', draw);
canvas.addEventListener('blur', draw);

$('play').addEventListener('click', () => playing ? pause() : play());
$('next').addEventListener('click', next);
$('final').addEventListener('click', goToFinal);
$('advance-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!playing) advance($('steps').valueAsNumber);
});

$('pattern-form').addEventListener('submit', event => {
  event.preventDefault();
  loadPattern(patterns[$('pattern').value]);
});

$('clear').addEventListener('click', () => {
  grid = emptyGrid();
  gridChanged();
});

$('random').addEventListener('click', () => {
  grid = emptyGrid().map(row => row.map(() => Math.random() < 0.3));
  gridChanged();
});

$('size-form').addEventListener('submit', event => {
  event.preventDefault();
  const old = grid;
  rows = $('rows').valueAsNumber;
  cols = $('cols').valueAsNumber;
  grid = emptyGrid().map((row, r) => row.map((_, c) => old[r]?.[c] ?? false));
  cursor = { r: 0, c: 0 };
  gridChanged();
});

window.addEventListener('resize', draw);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);

// Swagger is only served in development, so show the link only when it is there.
fetch('swagger/index.html')
  .then(response => { $('api-docs').hidden = !response.ok; })
  .catch(() => {});

// Start with a pattern so there is something to play right away.
loadPattern(patterns.pulsar);
