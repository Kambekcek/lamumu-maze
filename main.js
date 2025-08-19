// Oyun durumu ve sabitler

const DEFAULT_PLAYER_NAME = 'Nameless Cow';

// Basit ses sistemi (Web Audio)
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;
function ensureAudioCtx() {
  if (!AudioCtx) return;
  if (!audioCtx) audioCtx = new AudioCtx();
  if (audioCtx.state === 'suspended') audioCtx.resume();
}
function playBeep(frequency = 520, durationMs = 60, volume = 0.18, type = 'sine', startOffsetSec = 0) {
  if (!audioCtx) return;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = frequency;
  gain.gain.value = volume;
  osc.connect(gain).connect(audioCtx.destination);
  const now = audioCtx.currentTime + startOffsetSec;
  const durSec = durationMs / 1000;
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + durSec);
  osc.start(now);
  osc.stop(now + durSec);
}
function playMoveSfx() {
  if (!audioCtx) return;
  const base = 540;
  const jitter = (Math.random() - 0.5) * 40;
  playBeep(base + jitter, 55, 0.16, 'square');
}
function playWinSfx() {
  if (!audioCtx) return;
  const notes = [523.25, 659.25, 783.99]; // C5, E5, G5
  notes.forEach((f, i) => playBeep(f, 140, 0.20, 'sine', i * 0.12));
}

// Not: Harici örnek ses (moo) kaldırıldı; sadece arpej kullanılır

// Deterministic RNG (Mulberry32)
function createRng(seed) {
  let t = seed >>> 0;
  return function rng() {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// Labirent üretimi: Growing Tree (backtracker + Prim karması) + "braiding" döngüler
// algorithmBias: 0..1 (1: en son eklenen hücreyi seçmeye yatkın → uzun koridorlar, 0: rastgele → daha çok kesişim)
// braidProbability: 0..1 (0: mükemmel labirent, 1: çok döngü)
function generateMaze(cols, rows, algorithmBias = 0.6, braidProbability = 0.1, rng = Math.random) {
  const width = cols * 2 + 1;
  const height = rows * 2 + 1;
  const grid = Array.from({ length: height }, () => Array(width).fill(1)); // 1: duvar, 0: yol

  const startX = 1;
  const startY = 1;
  grid[startY][startX] = 0;

  const cells = [[startX, startY]];
  const directions = [ [2, 0], [-2, 0], [0, 2], [0, -2] ];

  function neighborsTwoSteps(x, y) {
    return directions
      .map(([dx, dy]) => ({
        nx: x + dx, ny: y + dy,
        wx: x + dx / 2, wy: y + dy / 2,
        dx, dy,
      }))
      .filter(({ nx, ny }) => nx > 0 && ny > 0 && nx < width - 1 && ny < height - 1);
  }

  while (cells.length) {
    let index;
    if (rng() < algorithmBias) {
      index = cells.length - 1; // backtracker davranışı
    } else {
      index = Math.floor(rng() * cells.length); // Prim benzeri
    }
    const [x, y] = cells[index];
    const candidates = neighborsTwoSteps(x, y).filter(({ nx, ny }) => grid[ny][nx] === 1);

    if (candidates.length === 0) {
      cells.splice(index, 1);
      continue;
    }

    const next = candidates[Math.floor(rng() * candidates.length)];
    grid[next.wy][next.wx] = 0; // duvarı kır
    grid[next.ny][next.nx] = 0; // yeni hücre
    cells.push([next.nx, next.ny]);
  }

  // Çıkış noktası
  const exitPos = { x: width - 2, y: height - 2 };
  grid[exitPos.y][exitPos.x] = 0;

  // Braiding: bazı çıkmaz sokakları döngüye bağla → daha fazla kesişim ve yanlış yol
  function isCell(x, y) { return x % 2 === 1 && y % 2 === 1; }
  function openNeighborCells(x, y) {
    return directions.filter(([dx, dy]) => {
      const wx = x + dx / 2, wy = y + dy / 2;
      const nx = x + dx, ny = y + dy;
      return nx > 0 && ny > 0 && nx < width - 1 && ny < height - 1 && grid[wy][wx] === 0 && grid[ny][nx] === 0;
    });
  }

  for (let y = 1; y < height; y += 2) {
    for (let x = 1; x < width; x += 2) {
      if (!isCell(x, y)) continue;
      const open = openNeighborCells(x, y);
      if (open.length === 1 && rng() < braidProbability) {
        // Tek komşulu çıkmaz; farklı bir yöne duvar kırarak döngü oluştur
        const closedDirs = directions.filter(([dx, dy]) => {
          const wx = x + dx / 2, wy = y + dy / 2;
          const nx = x + dx, ny = y + dy;
          return nx > 0 && ny > 0 && nx < width - 1 && ny < height - 1 && grid[wy][wx] === 1 && grid[ny][nx] === 1;
        });
        if (closedDirs.length) {
          const [dx, dy] = closedDirs[Math.floor(rng() * closedDirs.length)];
          grid[y + dy / 2][x + dx / 2] = 0;
          grid[y + dy][x + dx] = 0;
        }
      }
    }
  }

  return { grid, width, height, start: { x: 1, y: 1 }, exit: exitPos };
}

// Yerel depolama yardımcıları
// Liderlik tablosu kaldırıldı; yalnızca isim kontrolü için yerel kayıt kullanacağız
const STORAGE_KEY = 'lamumu_names_registry_v1';
function getNameRegistry() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function saveNameRegistry(entries) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
}
function registerNameIfNeeded(name) {
  const list = getNameRegistry();
  if (!list.includes(name)) {
    list.push(name);
    saveNameRegistry(list);
  }
}

function isNameTaken(name) {
  const list = getNameRegistry();
  return list.some(n => typeof n === 'string' && n.toLowerCase() === name.toLowerCase());
}

// Formatlayıcılar
function formatMs(ms) {
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  const millis = ms % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

// DOM referansları
const elStart = document.getElementById('start-screen');
const elGame = document.getElementById('game-screen');
const elWin = document.getElementById('win-screen');

const inputName = document.getElementById('player-name');
const btnStart = document.getElementById('btn-start');
const startError = document.getElementById('start-error');
const selectLevel = document.getElementById('level-select');
// Leaderboard kaldırıldı
const btnBackHome = document.getElementById('btn-back-home');
// reset butonu kaldırıldı

const btnRestart = document.getElementById('btn-restart');
const btnToMenu = document.getElementById('btn-to-menu');
const btnPlayAgain = document.getElementById('btn-play-again');
const btnNextLevel = document.getElementById('btn-next-level');

const hudName = document.getElementById('hud-name');
const hudLevel = document.getElementById('hud-level');
const hudTimer = document.getElementById('hud-timer');
const winMessage = document.getElementById('win-message');

const canvas = document.getElementById('game-canvas');
const ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;

// Ekran geçişleri
function showScreen(which) {
  const screens = [elStart, elGame, elWin].filter(Boolean);
  for (const el of screens) el.classList.add('hidden');
  which?.classList.remove('hidden');
}

// Oyun durumu değişkenleri
let playerName = DEFAULT_PLAYER_NAME;
let level = 1; // 1..10
let continuingSamePlayer = false; // kazanımdan sonra aynı adla devam
let maze; // { grid, width, height, start, exit }
let player = { x: 1, y: 1 };
let timerStart = 0;
let timerRunning = false;
let animationId = 0;

// Başlat / Yeniden başlat
function startGame(name) {
  const trimmed = (name || '').trim();
  if (!trimmed) {
    if (startError) {
      startError.textContent = 'Please enter a name.';
      startError.classList.remove('hidden');
    }
    return;
  }
  if (isNameTaken(trimmed) && !continuingSamePlayer) {
    if (startError) {
      startError.textContent = 'This name is already taken. Please choose another.';
      startError.classList.remove('hidden');
    }
    return;
  }
  if (startError) startError.classList.add('hidden');
  playerName = trimmed;
  registerNameIfNeeded(playerName);
  hudName.textContent = `🐮 ${playerName}`;
  level = Number(selectLevel?.value || 1);
  hudLevel.textContent = `Lv${level}`;
  // Zorluk ayarı: boyut + algoritma davranışı + braiding
  const cfg = [
    { sz: [6, 6],   bias: 0.9,  braid: 0.00, seed: 101 }, // 1
    { sz: [7, 7],   bias: 0.85, braid: 0.03, seed: 202 },
    { sz: [8, 8],   bias: 0.8,  braid: 0.05, seed: 303 },
    { sz: [9, 9],   bias: 0.7,  braid: 0.08, seed: 404 },
    { sz: [10, 10], bias: 0.6,  braid: 0.10, seed: 505 },
    { sz: [11, 11], bias: 0.5,  braid: 0.12, seed: 606 },
    { sz: [12, 12], bias: 0.4,  braid: 0.15, seed: 707 },
    { sz: [13, 13], bias: 0.35, braid: 0.18, seed: 808 },
    { sz: [14, 14], bias: 0.3,  braid: 0.22, seed: 909 },
    { sz: [16, 16], bias: 0.2,  braid: 0.28, seed: 1001 }, // 10
  ][Math.max(1, Math.min(10, level)) - 1];
  const [cols, rows] = cfg.sz;
  const rng = createRng(cfg.seed);
  maze = generateMaze(cols, rows, cfg.bias, cfg.braid, rng);
  player = { x: maze.start.x, y: maze.start.y };
  timerStart = performance.now();
  timerRunning = true;
  showScreen(elGame);
  loop();
}

// Çizim
function draw() {
  if (!ctx || !canvas || !maze) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const cellSize = Math.floor(Math.min(canvas.width / maze.width, canvas.height / maze.height));
  const offsetX = Math.floor((canvas.width - cellSize * maze.width) / 2);
  const offsetY = Math.floor((canvas.height - cellSize * maze.height) / 2);

  // Hücreleri çiz
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      const isWall = maze.grid[y][x] === 1;
      ctx.fillStyle = isWall ? '#8d6b4f' : '#b7e4c7';
      ctx.fillRect(offsetX + x * cellSize, offsetY + y * cellSize, cellSize, cellSize);
    }
  }

  // Çıkış
  ctx.fillStyle = '#ffbf69';
  ctx.fillRect(
    offsetX + maze.exit.x * cellSize,
    offsetY + maze.exit.y * cellSize,
    cellSize,
    cellSize
  );
  ctx.fillStyle = '#7b4b00';
  ctx.font = `${Math.floor(cellSize * 0.6)}px Nunito`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🚪', offsetX + maze.exit.x * cellSize + cellSize / 2, offsetY + maze.exit.y * cellSize + cellSize / 2);

  // Oyuncu
  ctx.fillText('🐮', offsetX + player.x * cellSize + cellSize / 2, offsetY + player.y * cellSize + cellSize / 2);
}

function loop() {
  if (timerRunning) {
    const now = performance.now();
    hudTimer.textContent = formatMs(Math.floor(now - timerStart));
  }
  draw();
  animationId = requestAnimationFrame(loop);
}

// Not: stopLoop kullanılmıyor; kaldırıldı

// Hareket ve çarpışma
function canMove(nx, ny) {
  return (
    nx >= 0 && ny >= 0 && nx < maze.width && ny < maze.height && maze.grid[ny][nx] === 0
  );
}

function tryMove(dx, dy) {
  const nx = player.x + dx;
  const ny = player.y + dy;
  if (!canMove(nx, ny)) return;
  player.x = nx;
  player.y = ny;
  playMoveSfx();
  checkWin();
}

function checkWin() {
  if (player.x === maze.exit.x && player.y === maze.exit.y) {
    const elapsed = Math.floor(performance.now() - timerStart);
    timerRunning = false;
    winMessage.textContent = `Congrats ${playerName}! gMoo! You finished the maze in ${formatMs(elapsed)}!`;
    playWinSfx();
    // Next Level butonunu görünür/gizli yap
    if (btnNextLevel) {
      btnNextLevel.classList.remove('hidden');
      if (level >= 10) btnNextLevel.classList.add('hidden');
    }
    showScreen(elWin);
  }
}

// Klavye girdisi: WASD
const keyToDir = {
  KeyW: [0, -1],
  KeyA: [-1, 0],
  KeyS: [0, 1],
  KeyD: [1, 0],
  ArrowUp: [0, -1],
  ArrowLeft: [-1, 0],
  ArrowDown: [0, 1],
  ArrowRight: [1, 0],
};

window.addEventListener('keydown', (e) => {
  if (!elGame || elGame.classList.contains('hidden')) return;
  const dir = keyToDir[e.code];
  if (!dir) return;
  e.preventDefault();
  tryMove(dir[0], dir[1]);
});

// Liderlik kaldırıldı

// API kaldırıldı; sadece localStorage kullanılacak

// Buton olayları
btnStart && btnStart.addEventListener('click', () => { ensureAudioCtx(); startGame(inputName.value); });
inputName && inputName.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { ensureAudioCtx(); startGame(inputName.value); }
});

btnBackHome && btnBackHome.addEventListener('click', () => showScreen(elStart));

btnRestart && btnRestart.addEventListener('click', () => { continuingSamePlayer = true; startGame(playerName); continuingSamePlayer = false; });
btnToMenu && btnToMenu.addEventListener('click', () => { showScreen(elStart); });
btnPlayAgain && btnPlayAgain.addEventListener('click', () => { continuingSamePlayer = true; startGame(playerName); continuingSamePlayer = false; });
btnNextLevel && btnNextLevel.addEventListener('click', () => {
  const next = Math.min(10, level + 1);
  if (!selectLevel) return;
  selectLevel.value = String(next);
  continuingSamePlayer = true;
  startGame(playerName);
  continuingSamePlayer = false;
});

// İlk ekran
showScreen(elStart);
// İlk etkileşimde yüklenecek sesler
// İlk etkileşimde ses motorunu başlat
window.addEventListener('click', () => { ensureAudioCtx(); }, { once: true });


