
'use strict';
// ═══════════════════════════════════════════════
//  NEONMAZE – game.js
// ═══════════════════════════════════════════════

/* ── DOM refs ── */
const canvas      = document.getElementById('game-canvas');
const ctx         = canvas.getContext('2d');
const mm          = document.getElementById('minimap-canvas');
const mmCtx       = mm.getContext('2d');
const gameWrapper = document.getElementById('game-wrapper');

const screens = {
  start   : document.getElementById('start-screen'),
  pause   : document.getElementById('pause-screen'),
  gameover: document.getElementById('gameover-screen'),
  win     : document.getElementById('win-screen'),
};

const hud = {
  level     : document.getElementById('val-level'),
  score     : document.getElementById('val-score'),
  gems      : document.getElementById('val-gems'),
  gemsTotal : document.getElementById('val-gems-total'),
  timer     : document.getElementById('val-timer'),
  hearts    : document.getElementById('hud-hearts'),
};

/* ── Constants ── */
const CELL  = 32;          // px per maze cell
const DIRS  = [{r:-1,c:0},{r:1,c:0},{r:0,c:-1},{r:0,c:1}];

/* ── Difficulty presets ── */
const DIFF = {
  easy  : { rows:7,  cols:9,  enemies:0, lives:5, gemPct:0.20, enemySpeed:1.0 },
  medium: { rows:11, cols:15, enemies:1, lives:3, gemPct:0.15, enemySpeed:1.2 },
  hard  : { rows:15, cols:21, enemies:2, lives:2, gemPct:0.10, enemySpeed:1.5 },
};

/* ── Game state ── */
let G = {};   // filled by initGame()
let animId = null;
let lastTs = 0;
let paused = false;
let difficulty = 'easy';
let totalScore = 0;

/* ════════════════════════════════════════════
   MAZE GENERATION – recursive backtracker
════════════════════════════════════════════ */
function generateMaze(rows, cols) {
  // grid: 0=wall, 1=passage
  const grid = Array.from({length: rows}, () => new Uint8Array(cols));
  const visited = Array.from({length: rows}, () => new Uint8Array(cols));

  function carve(r, c) {
    visited[r][c] = 1;
    grid[r][c] = 1;
    const dirs = shuffle([...DIRS]);
    for (const d of dirs) {
      const nr = r + d.r * 2, nc = c + d.c * 2;
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !visited[nr][nc]) {
        grid[r + d.r][c + d.c] = 1;
        carve(nr, nc);
      }
    }
  }
  carve(1, 1);
  return grid;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.random() * (i + 1) | 0;
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/* ════════════════════════════════════════════
   INIT / START GAME
════════════════════════════════════════════ */
function initGame(level) {
  const preset = DIFF[difficulty];
  const rows = preset.rows + (level - 1) * 2;
  const cols = preset.cols + (level - 1) * 2;
  const grid = generateMaze(rows, cols);

  // collect passage cells (excluding border)
  const passages = [];
  for (let r = 1; r < rows - 1; r++)
    for (let c = 1; c < cols - 1; c++)
      if (grid[r][c]) passages.push({r, c});

  shuffle(passages);

  const playerPos = {r: 1, c: 1};
  grid[playerPos.r][playerPos.c] = 1;

  // exit – far corner
  const exitPos = {r: rows - 2, c: cols - 2};
  grid[exitPos.r][exitPos.c] = 1;

  // gems
  const gemCount = Math.floor(passages.length * preset.gemPct);
  const gemSet = new Set();
  for (const p of passages.slice(0, gemCount + preset.enemies + 5)) {
    if (p.r === playerPos.r && p.c === playerPos.c) continue;
    if (p.r === exitPos.r && p.c === exitPos.c) continue;
    gemSet.add(`${p.r},${p.c}`);
    if (gemSet.size >= gemCount) break;
  }

  // enemies
  const enemies = [];
  let eIdx = gemCount + 5;
  for (let i = 0; i < preset.enemies + Math.floor((level-1)*0.5); i++) {
    const ep = passages[eIdx + i] || passages[passages.length - 1 - i];
    if (!ep) continue;
    enemies.push({
      r: ep.r, c: ep.c,
      x: ep.c * CELL, y: ep.r * CELL,
      dx: 0, dy: 0,
      speed: preset.enemySpeed + (level - 1) * 0.2,
      path: [],
      pathTimer: 0,
    });
  }

  const lives = G.lives !== undefined ? G.lives : preset.lives;

  G = {
    grid, rows, cols,
    player: {
      r: playerPos.r, c: playerPos.c,
      x: playerPos.c * CELL, y: playerPos.r * CELL,
      speed: 3.5,
      moving: false, tx: playerPos.c * CELL, ty: playerPos.r * CELL,
      invincible: 0,
    },
    exit: exitPos,
    gems: gemSet,
    collectedGems: 0,
    totalGems: gemCount,
    enemies,
    lives,
    maxLives: preset.lives,
    score: totalScore,
    level,
    elapsed: 0,
    keys: {},
    moveDir: null,
    preset,
  };

  resizeCanvas();
  renderHUD();
  renderHearts();
}

/* ════════════════════════════════════════════
   CANVAS SIZING
════════════════════════════════════════════ */
function resizeCanvas() {
  const container = document.getElementById('canvas-container');
  const cw = container.clientWidth;
  const ch = container.clientHeight;
  const mazeW = G.cols * CELL;
  const mazeH = G.rows * CELL;
  const scale = Math.min(cw / mazeW, ch / mazeH, 1);
  canvas.style.transform = `scale(${scale})`;
  canvas.style.transformOrigin = 'top left';
  canvas.style.position = 'absolute';
  canvas.style.left = `${(cw - mazeW * scale) / 2}px`;
  canvas.style.top  = `${(ch - mazeH * scale) / 2}px`;
  canvas.width  = mazeW;
  canvas.height = mazeH;

  const mmSize = Math.min(120, cw * 0.18);
  mm.width  = G.cols;
  mm.height = G.rows;
  mm.style.width  = mmSize + 'px';
  mm.style.height = (G.rows / G.cols * mmSize) + 'px';
}

/* ════════════════════════════════════════════
   SCREEN MANAGEMENT
════════════════════════════════════════════ */
function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  if (name) screens[name].classList.add('active');
}

function showGame() {
  gameWrapper.classList.remove('hidden');
  showScreen(null);
}

function hideGame() {
  gameWrapper.classList.add('hidden');
}

/* ════════════════════════════════════════════
   HUD
════════════════════════════════════════════ */
function renderHUD() {
  hud.level.textContent     = G.level;
  hud.score.textContent     = G.score;
  hud.gems.textContent      = G.collectedGems;
  hud.gemsTotal.textContent = G.totalGems;
}

function renderHearts() {
  hud.hearts.innerHTML = '';
  for (let i = 0; i < G.maxLives; i++) {
    const span = document.createElement('span');
    span.className = 'heart' + (i < G.lives ? '' : ' empty');
    span.textContent = '♥';
    hud.hearts.appendChild(span);
  }
}

function formatTime(s) {
  const m = Math.floor(s / 60);
  const ss = Math.floor(s % 60).toString().padStart(2, '0');
  return `${m}:${ss}`;
}

/* ════════════════════════════════════════════
   INPUT
════════════════════════════════════════════ */
const KEY_MAP = {
  ArrowUp:'up', ArrowDown:'down', ArrowLeft:'left', ArrowRight:'right',
  w:'up', s:'down', a:'left', d:'right',
  W:'up', S:'down', A:'left', D:'right',
};

document.addEventListener('keydown', e => {
  G.keys[e.key] = true;
  if (e.key === ' ') { e.preventDefault(); togglePause(); }
  if (KEY_MAP[e.key]) e.preventDefault();
});
document.addEventListener('keyup', e => { G.keys[e.key] = false; });

function getInputDir() {
  if (G.keys['ArrowUp']    || G.keys['w'] || G.keys['W']) return 'up';
  if (G.keys['ArrowDown']  || G.keys['s'] || G.keys['S']) return 'down';
  if (G.keys['ArrowLeft']  || G.keys['a'] || G.keys['A']) return 'left';
  if (G.keys['ArrowRight'] || G.keys['d'] || G.keys['D']) return 'right';
  return null;
}

/* ════════════════════════════════════════════
   PLAYER MOVEMENT – cell-by-cell
════════════════════════════════════════════ */
function updatePlayer(dt) {
  const p = G.player;
  const speed = p.speed * 60 * dt;

  if (!p.moving) {
    const dir = getInputDir();
    if (dir) {
      let dr = 0, dc = 0;
      if (dir === 'up')    dr = -1;
      if (dir === 'down')  dr =  1;
      if (dir === 'left')  dc = -1;
      if (dir === 'right') dc =  1;
      const nr = p.r + dr, nc = p.c + dc;
      if (G.grid[nr]?.[nc]) {
        p.r = nr; p.c = nc;
        p.tx = nc * CELL; p.ty = nr * CELL;
        p.moving = true;
      }
    }
  }

  if (p.moving) {
    const dx = p.tx - p.x, dy = p.ty - p.y;
    const dist = Math.sqrt(dx*dx + dy*dy);
    if (dist <= speed) {
      p.x = p.tx; p.y = p.ty;
      p.moving = false;
    } else {
      p.x += (dx / dist) * speed;
      p.y += (dy / dist) * speed;
    }
  }

  // collect gem
  const key = `${p.r},${p.c}`;
  if (G.gems.has(key)) {
    G.gems.delete(key);
    G.collectedGems++;
    G.score += 10;
    renderHUD();
  }

  // reach exit
  if (p.r === G.exit.r && p.c === G.exit.c) {
    levelComplete();
  }
}

/* ════════════════════════════════════════════
   ENEMY AI – BFS pathfinding (throttled)
════════════════════════════════════════════ */
function bfs(grid, rows, cols, sr, sc, er, ec) {
  const queue = [{r:sr, c:sc}];
  const prev  = Array.from({length:rows}, () => new Array(cols).fill(null));
  prev[sr][sc] = {r:sr, c:sc};
  while (queue.length) {
    const {r, c} = queue.shift();
    if (r === er && c === ec) break;
    for (const d of DIRS) {
      const nr = r+d.r, nc = c+d.c;
      if (grid[nr]?.[nc] && !prev[nr][nc]) {
        prev[nr][nc] = {r, c};
        queue.push({r:nr, c:nc});
      }
    }
  }
  // reconstruct
  if (!prev[er][ec]) return [];
  const path = [];
  let cur = {r:er, c:ec};
  while (cur.r !== sr || cur.c !== sc) {
    path.unshift(cur);
    cur = prev[cur.r][cur.c];
  }
  return path;
}

function updateEnemies(dt) {
  for (const e of G.enemies) {
    const speed = e.speed * 60 * dt;

    // repath every ~1s
    e.pathTimer -= dt;
    if (e.pathTimer <= 0 || e.path.length === 0) {
      e.path = bfs(G.grid, G.rows, G.cols, e.r, e.c, G.player.r, G.player.c);
      e.pathTimer = 0.8 + Math.random() * 0.4;
    }

    // move toward next cell
    if (e.path.length > 0) {
      const next = e.path[0];
      const tx = next.c * CELL, ty = next.r * CELL;
      const dx = tx - e.x, dy = ty - e.y;
      const dist = Math.sqrt(dx*dx + dy*dy);
      if (dist <= speed) {
        e.x = tx; e.y = ty;
        e.r = next.r; e.c = next.c;
        e.path.shift();
      } else {
        e.x += (dx/dist)*speed;
        e.y += (dy/dist)*speed;
      }
    }

    // collision with player
    if (G.player.invincible <= 0) {
      const pdx = e.x - G.player.x, pdy = e.y - G.player.y;
      if (Math.sqrt(pdx*pdx + pdy*pdy) < CELL * 0.7) {
        hitPlayer();
      }
    }
  }
}

function hitPlayer() {
  G.lives--;
  G.player.invincible = 2.0;
  renderHearts();
  if (G.lives <= 0) {
    gameOver('An enemy caught you!');
  }
}

/* ════════════════════════════════════════════
   RENDER
════════════════════════════════════════════ */
// Spider-Man × Iron Man × Prabhas palette
const C = {
  wall      : '#120005',
  wallBorder: '#3d0015',
  wallWeb   : 'rgba(200,16,46,0.13)',
  path      : '#060008',
  player    : '#ffd700',
  playerInner:'#ff6d00',
  playerGlow: 'rgba(255,215,0,0.5)',
  enemy     : '#c8102e',
  enemyInner: '#ff1744',
  enemyGlow : 'rgba(200,16,46,0.6)',
  gem       : '#4fc3f7',
  gemGlow   : 'rgba(79,195,247,0.55)',
  exit      : '#ffd700',
  exitGlow  : 'rgba(255,215,0,0.55)',
};

let pulseT = 0;

/* ── Draw a web pattern on a wall cell ── */
function drawWebCell(cx, cy) {
  ctx.save();
  ctx.strokeStyle = C.wallWeb;
  ctx.lineWidth = 0.6;
  // diagonal cross
  ctx.beginPath();
  ctx.moveTo(cx, cy); ctx.lineTo(cx + CELL, cy + CELL);
  ctx.moveTo(cx + CELL, cy); ctx.lineTo(cx, cy + CELL);
  // center ring
  ctx.arc(cx + CELL/2, cy + CELL/2, CELL * 0.22, 0, Math.PI*2);
  ctx.stroke();
  ctx.restore();
}

/* ── Draw Iron Man arc-reactor style player ── */
function drawPlayer(px, py, alpha) {
  const cx = px + CELL/2, cy = py + CELL/2;
  const r = CELL * 0.38;
  ctx.save();
  ctx.globalAlpha = alpha;
  // outer glow ring
  ctx.shadowColor = C.playerGlow;
  ctx.shadowBlur  = 22;
  // outer gradient circle
  const grad = ctx.createRadialGradient(cx, cy, r*0.1, cx, cy, r);
  grad.addColorStop(0, '#fff8e1');
  grad.addColorStop(0.4, C.player);
  grad.addColorStop(1, C.playerInner);
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI*2); ctx.fill();
  // inner arc-reactor ring
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(cx, cy, r*0.55, 0, Math.PI*2); ctx.stroke();
  // center dot
  ctx.fillStyle = '#ffffff';
  ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.arc(cx, cy, r*0.18, 0, Math.PI*2); ctx.fill();
  // 3 spokes (arc reactor)
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle)*r*0.2, cy + Math.sin(angle)*r*0.2);
    ctx.lineTo(cx + Math.cos(angle)*r*0.52, cy + Math.sin(angle)*r*0.52);
    ctx.stroke();
  }
  ctx.restore();
}

/* ── Draw Spider-Man enemy ── */
function drawEnemy(ex, ey) {
  const cx = ex + CELL/2, cy = ey + CELL/2;
  const r = CELL * 0.36;
  ctx.save();
  ctx.shadowColor = C.enemyGlow;
  ctx.shadowBlur  = 18;
  // body
  const grad = ctx.createRadialGradient(cx-r*0.2, cy-r*0.2, 1, cx, cy, r);
  grad.addColorStop(0, C.enemyInner);
  grad.addColorStop(1, C.enemy);
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI*2); ctx.fill();
  // spider eyes (white ovals)
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.shadowBlur = 4;
  ctx.beginPath();
  ctx.ellipse(cx - r*0.28, cy - r*0.2, r*0.2, r*0.13, -0.4, 0, Math.PI*2); ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx + r*0.28, cy - r*0.2, r*0.2, r*0.13,  0.4, 0, Math.PI*2); ctx.fill();
  // web lines on body
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
  ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
  ctx.stroke();
  ctx.restore();
}

function draw(dt) {
  pulseT += dt;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // dark passage floor
  ctx.fillStyle = C.path;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // draw cells
  for (let r = 0; r < G.rows; r++) {
    for (let c = 0; c < G.cols; c++) {
      if (!G.grid[r][c]) {
        const px = c*CELL, py = r*CELL;
        ctx.fillStyle = C.wall;
        ctx.fillRect(px, py, CELL, CELL);
        ctx.strokeStyle = C.wallBorder;
        ctx.lineWidth = 0.7;
        ctx.strokeRect(px+0.5, py+0.5, CELL-1, CELL-1);
        drawWebCell(px, py);
      }
    }
  }

  // exit – golden arc reactor portal
  const pulse = 0.7 + 0.3 * Math.sin(pulseT * 3);
  const ec = G.exit.c*CELL + CELL/2, er = G.exit.r*CELL + CELL/2;
  ctx.save();
  ctx.shadowColor = C.exitGlow;
  ctx.shadowBlur  = 28 * pulse;
  // outer ring
  ctx.strokeStyle = C.exit;
  ctx.lineWidth   = 2 * pulse;
  ctx.globalAlpha = pulse;
  ctx.beginPath(); ctx.arc(ec, er, CELL*0.42, 0, Math.PI*2); ctx.stroke();
  // inner ring
  ctx.lineWidth = 1;
  ctx.globalAlpha = pulse * 0.6;
  ctx.beginPath(); ctx.arc(ec, er, CELL*0.25, 0, Math.PI*2); ctx.stroke();
  // center fill
  ctx.globalAlpha = pulse * 0.4;
  ctx.fillStyle = C.exit;
  ctx.beginPath(); ctx.arc(ec, er, CELL*0.15, 0, Math.PI*2); ctx.fill();
  // star burst lines
  ctx.globalAlpha = pulse * 0.35;
  ctx.strokeStyle = C.exit;
  ctx.lineWidth = 1;
  for (let i = 0; i < 8; i++) {
    const a = (i/8)*Math.PI*2 + pulseT;
    ctx.beginPath();
    ctx.moveTo(ec + Math.cos(a)*CELL*0.25, er + Math.sin(a)*CELL*0.25);
    ctx.lineTo(ec + Math.cos(a)*CELL*0.42, er + Math.sin(a)*CELL*0.42);
    ctx.stroke();
  }
  ctx.restore();

  // gems – arc blue orbs
  ctx.save();
  for (const key of G.gems) {
    const [gr, gc] = key.split(',').map(Number);
    const gx = gc*CELL + CELL/2, gy = gr*CELL + CELL/2;
    const gemPulse = 0.8 + 0.2*Math.sin(pulseT*4 + gr + gc);
    ctx.shadowColor = C.gemGlow;
    ctx.shadowBlur  = 12 * gemPulse;
    const gg = ctx.createRadialGradient(gx-2, gy-2, 1, gx, gy, CELL*0.22);
    gg.addColorStop(0, '#e0f7fa');
    gg.addColorStop(1, C.gem);
    ctx.fillStyle = gg;
    ctx.beginPath(); ctx.arc(gx, gy, CELL*0.22*gemPulse, 0, Math.PI*2); ctx.fill();
  }
  ctx.restore();

  // enemies
  for (const e of G.enemies) { drawEnemy(e.x, e.y); }

  // player
  const inv = G.player.invincible > 0;
  const alpha = (!inv || Math.floor(pulseT * 10) % 2 === 0) ? 1 : 0;
  drawPlayer(G.player.x, G.player.y, alpha);
  if (G.player.invincible > 0) G.player.invincible -= dt;
}

/* ── Minimap ── */
function drawMinimap() {
  mmCtx.clearRect(0, 0, mm.width, mm.height);
  for (let r = 0; r < G.rows; r++) {
    for (let c = 0; c < G.cols; c++) {
      mmCtx.fillStyle = G.grid[r][c] ? '#2a0010' : '#0a0005';
      mmCtx.fillRect(c, r, 1, 1);
    }
  }
  // gems
  mmCtx.fillStyle = '#4fc3f7';
  for (const key of G.gems) {
    const [gr, gc] = key.split(',').map(Number);
    mmCtx.fillRect(gc, gr, 1, 1);
  }
  // exit
  mmCtx.fillStyle = '#ffd700';
  mmCtx.fillRect(G.exit.c, G.exit.r, 1, 1);
  // enemies
  mmCtx.fillStyle = '#c8102e';
  for (const e of G.enemies) mmCtx.fillRect(e.c, e.r, 1, 1);
  // player
  mmCtx.fillStyle = '#ffd700';
  mmCtx.fillRect(G.player.c, G.player.r, 1, 1);
}

/* ════════════════════════════════════════════
   GAME LOOP
════════════════════════════════════════════ */
function loop(ts) {
  if (paused) { animId = requestAnimationFrame(loop); return; }
  const dt = Math.min((ts - lastTs) / 1000, 0.05);
  lastTs = ts;

  G.elapsed += dt;
  hud.timer.textContent = formatTime(G.elapsed);

  updatePlayer(dt);
  updateEnemies(dt);
  draw(dt);
  drawMinimap();

  animId = requestAnimationFrame(loop);
}

function startLoop() {
  if (animId) cancelAnimationFrame(animId);
  lastTs = performance.now();
  animId = requestAnimationFrame(loop);
}

/* ════════════════════════════════════════════
   LEVEL TRANSITIONS
════════════════════════════════════════════ */
function levelComplete() {
  cancelAnimationFrame(animId);
  const bonus = Math.max(0, Math.floor((300 - G.elapsed) * 2)) + G.collectedGems * 5;
  G.score += bonus;
  totalScore = G.score;
  document.getElementById('win-score-display').innerHTML =
    `Score: <b>${G.score}</b><br>Gems: ${G.collectedGems}/${G.totalGems}<br>Bonus: +${bonus}`;
  showScreen('win');
}

function gameOver(msg) {
  cancelAnimationFrame(animId);
  document.getElementById('gameover-msg').textContent = msg;
  document.getElementById('final-score-display').innerHTML =
    `Score: <b>${G.score}</b><br>Level: ${G.level}`;
  showScreen('gameover');
}

function togglePause() {
  if (!G.grid) return;
  paused = !paused;
  if (paused) showScreen('pause');
  else        showScreen(null);
}

/* ════════════════════════════════════════════
   BUTTON WIRING
════════════════════════════════════════════ */
document.getElementById('btn-start').addEventListener('click', () => {
  totalScore = 0;
  hideGame(); showGame();
  initGame(1);
  startLoop();
});

document.getElementById('btn-resume').addEventListener('click', () => {
  paused = false; showScreen(null);
});

document.getElementById('btn-restart-pause').addEventListener('click', () => {
  paused = false;
  totalScore = 0;
  initGame(1);
  showScreen(null);
  startLoop();
});

document.getElementById('btn-menu-pause').addEventListener('click', () => {
  paused = false;
  cancelAnimationFrame(animId);
  hideGame();
  showScreen('start');
});

document.getElementById('btn-restart-go').addEventListener('click', () => {
  totalScore = 0;
  showGame();
  initGame(1);
  startLoop();
});

document.getElementById('btn-menu-go').addEventListener('click', () => {
  cancelAnimationFrame(animId);
  hideGame();
  showScreen('start');
});

document.getElementById('btn-next-level').addEventListener('click', () => {
  const nextLevel = G.level + 1;
  const livesCarry = G.lives;
  showGame();
  initGame(nextLevel);
  G.lives = livesCarry;
  renderHearts();
  startLoop();
});

document.getElementById('btn-menu-win').addEventListener('click', () => {
  cancelAnimationFrame(animId);
  hideGame();
  showScreen('start');
});

document.getElementById('btn-pause-hud').addEventListener('click', togglePause);

// Difficulty buttons
document.querySelectorAll('.diff-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    difficulty = btn.dataset.diff;
  });
});

/* ════════════════════════════════════════════
   BACKGROUND PARTICLES (start screen)
════════════════════════════════════════════ */
(function spawnParticles() {
  const container = document.getElementById('bg-particles');
  // Spider-web line particles
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width','100%'); svg.setAttribute('height','100%');
  svg.style.position='absolute'; svg.style.inset='0';
  // Draw web strands from corners
  const strands = [
    [[0,0],[35,30],[60,55],[85,40],[100,70]],
    [[100,0],[65,25],[40,50],[20,45],[0,80]],
    [[0,100],[30,65],[55,50],[70,70],[100,40]],
  ];
  strands.forEach(pts => {
    const path = document.createElementNS(svgNS,'path');
    const d = pts.map((p,i)=>`${i===0?'M':'L'}${p[0]}% ${p[1]}%`).join(' ');
    path.setAttribute('d', d);
    path.setAttribute('stroke','rgba(200,16,46,0.09)');
    path.setAttribute('stroke-width','1');
    path.setAttribute('fill','none');
    svg.appendChild(path);
  });
  container.appendChild(svg);

  // Floating particles (red + gold)
  const colors = ['#c8102e','#ffd700','#ff1744','#ffab00','#4fc3f7'];
  const style = document.createElement('style');
  style.textContent = '';
  for (let i = 0; i < 35; i++) {
    const p = document.createElement('div');
    const size = 1.5 + Math.random() * 3;
    const color = colors[Math.random()*colors.length|0];
    const tx = (Math.random()*60-30)|0, ty = (Math.random()*60-30)|0;
    const name = `pd${i}`;
    style.textContent += `@keyframes ${name}{from{transform:translate(0,0) scale(1)}to{transform:translate(${tx}px,${ty}px) scale(1.5)}}`;
    Object.assign(p.style, {
      position:'absolute',
      width:size+'px', height:size+'px',
      borderRadius:'50%',
      background:color,
      left:Math.random()*100+'%',
      top:Math.random()*100+'%',
      opacity:0.12+Math.random()*0.28,
      animation:`${name} ${4+Math.random()*7}s ${Math.random()*4}s ease-in-out infinite alternate`,
      boxShadow:`0 0 5px ${color}`,
    });
    container.appendChild(p);
  }
  document.head.appendChild(style);
})();

/* ── resize handler ── */
window.addEventListener('resize', () => { if (G.grid) resizeCanvas(); });
