// Pronos Miss France 2027 — serveur Node sans dépendance ni base de données.
// L'état (joueurs, votes, résultats) est gardé en mémoire et sauvegardé dans data/state.json.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const PORT = Number(process.env.PORT) || 3000;

const candidates = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'candidates.json'), 'utf8'));
const winners = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'winners.json'), 'utf8'));
const candidateIds = new Set(candidates.map((c) => c.id));
// Photos par défaut : URLs externes (non copiées sur le serveur). Remplaçables depuis l'admin ou public/photos/.
const PHOTOS_FILE = path.join(DATA_DIR, 'photos.json');
const defaultPhotos = fs.existsSync(PHOTOS_FILE) ? JSON.parse(fs.readFileSync(PHOTOS_FILE, 'utf8')) : {};
const photoCredit = defaultPhotos._credit || null;

// Étapes de la soirée (format 2026 : top 12, puis top 5, puis la gagnante).
const STAGES = [
  { id: 'top12', label: 'Top 12', short: 'Top 12', count: 12, points: 1,
    help: 'Choisis les 12 candidates qui passeront la première sélection.' },
  { id: 'top5', label: 'Top 5', short: 'Top 5', count: 5, points: 3,
    help: 'Parmi les 12, choisis les 5 finalistes.' },
  { id: 'winner', label: 'Miss France 2027', short: 'Couronne', count: 1, points: 10,
    help: 'Qui sera couronnée Miss France 2027 ?' },
];
const STAGE_STATUS = ['upcoming', 'open', 'locked', 'done'];

// ---------- État persistant ----------
function freshState() {
  const stages = {};
  for (const s of STAGES) stages[s.id] = { status: s.id === 'top12' ? 'open' : 'upcoming', results: [] };
  return { version: 1, gameCode: null, adminPassword: null, players: {}, votes: {}, stages, photos: {} };
}

let state = freshState();
if (fs.existsSync(STATE_FILE)) {
  try {
    const loaded = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    state = Object.assign(freshState(), loaded);
    for (const s of STAGES) if (!state.stages[s.id]) state.stages[s.id] = { status: 'upcoming', results: [] };
  } catch (e) {
    console.error('state.json illisible, démarrage avec un état vide :', e.message);
  }
}
state.gameCode = process.env.GAME_CODE || state.gameCode || 'COURONNE';
state.adminPassword = process.env.ADMIN_PASSWORD || state.adminPassword || crypto.randomBytes(4).toString('hex');

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 200);
}
function saveNow() {
  clearTimeout(saveTimer);
  const tmp = STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, STATE_FILE);
}
function touch() {
  state.version++;
  save();
  broadcast();
}

// ---------- Logique de jeu ----------
const stageIndex = (id) => STAGES.findIndex((s) => s.id === id);

// Candidates éligibles à une étape : les qualifiées de la dernière étape précédente dont les résultats sont connus.
function eligibleFor(stageId) {
  const idx = stageIndex(stageId);
  for (let i = idx - 1; i >= 0; i--) {
    const prev = state.stages[STAGES[i].id];
    if (prev.status === 'done' && prev.results.length) return prev.results.slice();
  }
  return candidates.map((c) => c.id);
}

function scorePlayer(playerId) {
  const v = state.votes[playerId] || {};
  let total = 0;
  const detail = {};
  for (const s of STAGES) {
    const st = state.stages[s.id];
    const picks = v[s.id] || [];
    if (st.status !== 'done') { detail[s.id] = { picks: picks.length, correct: null, points: 0 }; continue; }
    const res = new Set(st.results);
    const correct = picks.filter((p) => res.has(p)).length;
    const pts = correct * s.points;
    total += pts;
    detail[s.id] = { picks: picks.length, correct, points: pts };
  }
  return { total, detail };
}

function leaderboard() {
  const rows = Object.values(state.players).map((p) => {
    const sc = scorePlayer(p.id);
    return { id: p.id, pseudo: p.pseudo, total: sc.total, detail: sc.detail, joinedAt: p.joinedAt };
  });
  rows.sort((a, b) => b.total - a.total
    || (b.detail.winner.correct || 0) - (a.detail.winner.correct || 0)
    || (b.detail.top5.correct || 0) - (a.detail.top5.correct || 0)
    || a.pseudo.localeCompare(b.pseudo, 'fr'));
  let rank = 0, prev = null;
  rows.forEach((r, i) => {
    if (r.total !== prev) { rank = i + 1; prev = r.total; }
    r.rank = rank;
    delete r.joinedAt;
  });
  return rows;
}

// Popularité des choix, visible seulement une fois les votes fermés.
function popularity() {
  const out = {};
  const players = Object.keys(state.players);
  for (const s of STAGES) {
    const st = state.stages[s.id];
    if (st.status === 'upcoming' || st.status === 'open') continue;
    const counts = {};
    let voters = 0;
    for (const pid of players) {
      const picks = (state.votes[pid] || {})[s.id];
      if (!picks || !picks.length) continue;
      voters++;
      for (const c of picks) counts[c] = (counts[c] || 0) + 1;
    }
    out[s.id] = { voters, counts };
  }
  return out;
}

function publicState() {
  return {
    version: state.version,
    stages: STAGES.map((s) => ({
      ...s,
      status: state.stages[s.id].status,
      results: state.stages[s.id].status === 'done' ? state.stages[s.id].results : [],
      eligible: eligibleFor(s.id),
    })),
    candidates: candidates.map((c) => ({ ...c, photo: photoFor(c.id) })),
    popularity: popularity(),
    photoCredit,
    playerCount: Object.keys(state.players).length,
  };
}

function photoFor(id) {
  if (state.photos[id]) return state.photos[id];
  for (const ext of ['jpg', 'jpeg', 'png', 'webp']) {
    if (fs.existsSync(path.join(PUBLIC_DIR, 'photos', `${id}.${ext}`))) return `/photos/${id}.${ext}`;
  }
  return defaultPhotos[id] || null;
}

// ---------- Authentification ----------
const adminTokens = new Set();
function playerFromReq(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return null;
  return Object.values(state.players).find((p) => p.token === token) || null;
}
function isAdmin(req) {
  return adminTokens.has(req.headers['x-admin-token'] || '');
}

// ---------- SSE ----------
const clients = new Set();
function broadcast() {
  const msg = `data: ${JSON.stringify({ version: state.version })}\n\n`;
  for (const res of clients) res.write(msg);
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000);

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon' };

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
const fail = (res, status, error) => send(res, status, { error });

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e5) { reject(new Error('Requête trop grosse')); req.destroy(); }
    });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('JSON invalide')); } });
  });
}

function serveStatic(req, res) {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) return fail(res, 403, 'Interdit');
  fs.readFile(file, (err, buf) => {
    if (err) {
      // SPA : toute route inconnue sans extension renvoie index.html
      if (!path.extname(rel)) return serveStatic({ url: '/' }, res);
      return fail(res, 404, 'Introuvable');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': rel.startsWith('/photos/') ? 'public, max-age=3600' : 'no-cache' });
    res.end(buf);
  });
}

const routes = {
  'GET /api/state': (req, res) => send(res, 200, publicState()),

  'GET /api/winners': (req, res) => send(res, 200, winners),

  'GET /api/leaderboard': (req, res) => send(res, 200, leaderboard()),

  'POST /api/join': async (req, res) => {
    const { pseudo, code } = await readBody(req);
    const name = String(pseudo || '').trim().replace(/\s+/g, ' ');
    if (String(code || '').trim().toUpperCase() !== state.gameCode.toUpperCase()) return fail(res, 403, 'Code de partie incorrect');
    if (name.length < 2 || name.length > 20) return fail(res, 400, 'Le pseudo doit faire entre 2 et 20 caractères');
    const taken = Object.values(state.players).find((p) => p.pseudo.toLowerCase() === name.toLowerCase());
    if (taken) return fail(res, 409, 'Ce pseudo est déjà pris. Si c\'est le tien, demande ton lien de reconnexion à l\'admin.');
    const id = crypto.randomBytes(6).toString('hex');
    const token = crypto.randomBytes(18).toString('base64url');
    state.players[id] = { id, pseudo: name, token, joinedAt: Date.now() };
    state.votes[id] = {};
    touch();
    send(res, 200, { token, player: { id, pseudo: name } });
  },

  'GET /api/me': (req, res) => {
    const p = playerFromReq(req);
    if (!p) return fail(res, 401, 'Non connecté');
    send(res, 200, { player: { id: p.id, pseudo: p.pseudo }, votes: state.votes[p.id] || {}, score: scorePlayer(p.id) });
  },

  'POST /api/vote': async (req, res) => {
    const p = playerFromReq(req);
    if (!p) return fail(res, 401, 'Non connecté');
    const { stageId, picks } = await readBody(req);
    const stage = STAGES.find((s) => s.id === stageId);
    if (!stage) return fail(res, 400, 'Étape inconnue');
    if (state.stages[stageId].status !== 'open') return fail(res, 409, 'Les votes de cette étape sont fermés');
    if (!Array.isArray(picks)) return fail(res, 400, 'Choix invalides');
    const eligible = new Set(eligibleFor(stageId));
    const clean = [...new Set(picks)].filter((c) => eligible.has(c));
    if (clean.length > stage.count) return fail(res, 400, `Maximum ${stage.count} choix`);
    state.votes[p.id] = state.votes[p.id] || {};
    state.votes[p.id][stageId] = clean;
    save();
    send(res, 200, { ok: true, picks: clean });
  },

  'GET /api/events': (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify({ version: state.version })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
  },

  // ----- Admin -----
  'POST /api/admin/login': async (req, res) => {
    const { password } = await readBody(req);
    if (password !== state.adminPassword) return fail(res, 403, 'Mot de passe incorrect');
    const t = crypto.randomBytes(18).toString('base64url');
    adminTokens.add(t);
    send(res, 200, { token: t });
  },

  'GET /api/admin/overview': (req, res) => {
    if (!isAdmin(req)) return fail(res, 401, 'Admin requis');
    const players = Object.values(state.players).map((p) => ({
      id: p.id, pseudo: p.pseudo, token: p.token,
      votes: Object.fromEntries(STAGES.map((s) => [s.id, ((state.votes[p.id] || {})[s.id] || []).length])),
    }));
    send(res, 200, { gameCode: state.gameCode, players,
      stages: STAGES.map((s) => ({ id: s.id, status: state.stages[s.id].status, results: state.stages[s.id].results })) });
  },

  'POST /api/admin/stage': async (req, res) => {
    if (!isAdmin(req)) return fail(res, 401, 'Admin requis');
    const { stageId, status } = await readBody(req);
    if (!state.stages[stageId] || !STAGE_STATUS.includes(status)) return fail(res, 400, 'Paramètres invalides');
    if (status === 'done' && state.stages[stageId].results.length !== STAGES[stageIndex(stageId)].count)
      return fail(res, 400, 'Saisis d\'abord tous les résultats de l\'étape');
    state.stages[stageId].status = status;
    touch();
    send(res, 200, { ok: true });
  },

  'POST /api/admin/results': async (req, res) => {
    if (!isAdmin(req)) return fail(res, 401, 'Admin requis');
    const { stageId, results } = await readBody(req);
    const stage = STAGES.find((s) => s.id === stageId);
    if (!stage || !Array.isArray(results)) return fail(res, 400, 'Paramètres invalides');
    const eligible = new Set(eligibleFor(stageId));
    const clean = [...new Set(results)].filter((c) => eligible.has(c));
    if (clean.length > stage.count) return fail(res, 400, `Maximum ${stage.count} qualifiées`);
    state.stages[stageId].results = clean;
    touch();
    send(res, 200, { ok: true, results: clean });
  },

  'POST /api/admin/photo': async (req, res) => {
    if (!isAdmin(req)) return fail(res, 401, 'Admin requis');
    const { candidateId, url } = await readBody(req);
    if (!candidateIds.has(candidateId)) return fail(res, 400, 'Candidate inconnue');
    const u = String(url || '').trim();
    if (u && !/^(https?:\/\/|\/photos\/)/.test(u)) return fail(res, 400, 'URL invalide');
    if (u) state.photos[candidateId] = u; else delete state.photos[candidateId];
    touch();
    send(res, 200, { ok: true });
  },

  'POST /api/admin/player/delete': async (req, res) => {
    if (!isAdmin(req)) return fail(res, 401, 'Admin requis');
    const { playerId } = await readBody(req);
    delete state.players[playerId];
    delete state.votes[playerId];
    touch();
    send(res, 200, { ok: true });
  },
};

const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://x').pathname;
  const handler = routes[`${req.method} ${pathname}`];
  if (handler) {
    try { await handler(req, res); } catch (e) { fail(res, 400, e.message || 'Erreur'); }
    return;
  }
  if (pathname.startsWith('/api/')) return fail(res, 404, 'Route inconnue');
  if (req.method !== 'GET') return fail(res, 405, 'Méthode non autorisée');
  serveStatic(req, res);
});

saveNow();
server.listen(PORT, () => {
  console.log(`\n  👑 Pronos Miss France 2027 sur http://localhost:${PORT}`);
  console.log(`     Code de partie : ${state.gameCode}`);
  console.log(`     Mot de passe admin : ${state.adminPassword}  (page /admin)\n`);
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { saveNow(); process.exit(0); });
