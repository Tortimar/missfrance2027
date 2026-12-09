'use strict';

// ---------- Utilitaires ----------
const $app = document.getElementById('app');
const EVENT_DATE = new Date('2026-12-12T21:10:00+01:00');
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* stockage indisponible */ } },
};
const S = {
  token: store.get('mf_token'),
  adminToken: sessionStorage.getItem('mf_admin') || null,
  state: null, me: null, leaderboard: null, winners: null,
  stageSel: null, statsMode: 'comite', statsSince: 'all', palmQuery: '',
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = (name) => name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (S.token) headers.Authorization = `Bearer ${S.token}`;
  if (S.adminToken) headers['X-Admin-Token'] = S.adminToken;
  const res = await fetch(path, { method: opts.body ? 'POST' : 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'Erreur réseau'); e.status = res.status; throw e; }
  return data;
}

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

const candById = () => Object.fromEntries(S.state.candidates.map((c) => [c.id, c]));
function winsByComite() {
  const m = {};
  for (const w of S.winners || []) if (w.comite) m[w.comite] = (m[w.comite] || 0) + 1;
  return m;
}

// ---------- Chargement ----------
async function loadState() { S.state = await api('/api/state'); }
async function loadMe() {
  if (!S.token) { S.me = null; return; }
  const sent = S.token;
  try { S.me = await api('/api/me'); }
  catch (e) {
    // N'efface le jeton que s'il n'a pas été remplacé entre-temps (ex. lien de reconnexion)
    if (e.status === 401 && S.token === sent) { S.token = null; store.set('mf_token', null); S.me = null; }
  }
}
async function loadLeaderboard() { S.leaderboard = await api('/api/leaderboard'); }
async function loadWinners() { if (!S.winners) S.winners = await api('/api/winners'); }

function renderMeChip() {
  const chip = document.getElementById('me-chip');
  if (!S.me) { chip.hidden = true; return; }
  chip.hidden = false;
  chip.innerHTML = `<span class="name">${esc(S.me.player.pseudo)}</span><span class="pts">${S.me.score.total} pts</span>`;
}

// ---------- Routeur ----------
function route() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [p, q] = h.split('?');
  return { path: p, params: new URLSearchParams(q || '') };
}

async function render() {
  const { path, params } = route();
  document.querySelectorAll('.tabs a').forEach((a) => {
    const tab = a.dataset.tab;
    a.classList.toggle('active', (tab === 'vote' && (path === '/' || path === '/login')) || path === `/${tab}`);
  });
  try {
    if (path === '/login' && params.get('t')) {
      S.token = params.get('t');
      store.set('mf_token', S.token);
      await loadMe();
      history.replaceState(null, '', '#/');
      toast(S.me ? `Re-bonjour ${S.me.player.pseudo} 👑` : 'Lien de reconnexion invalide');
      return render();
    }
    if (!S.state) await loadState();
    await loadWinners();
    if (path === '/classement') { await Promise.all([loadMe(), loadLeaderboard()]); renderMeChip(); return viewLeaderboard(); }
    if (path === '/stats') { renderMeChip(); return viewStats(); }
    if (path === '/admin') return viewAdmin();
    await loadMe();
    renderMeChip();
    return S.me ? viewVote() : viewLogin();
  } catch (e) {
    $app.innerHTML = `<div class="empty">Oups : ${esc(e.message)}<br><br><button class="btn" onclick="location.reload()">Réessayer</button></div>`;
  }
}

// ---------- Compte à rebours ----------
let countdownTimer;
function countdownHtml() {
  return `<div class="countdown" id="countdown"></div>`;
}
function startCountdown() {
  clearInterval(countdownTimer);
  const tick = () => {
    const el = document.getElementById('countdown');
    if (!el) return clearInterval(countdownTimer);
    let d = Math.max(0, EVENT_DATE - Date.now());
    if (d === 0) { el.innerHTML = '<div style="padding:8px 16px"><b>C\'est parti !</b><small>En direct sur TF1</small></div>'; return; }
    const parts = [['j', 864e5], ['h', 36e5], ['min', 6e4], ['s', 1e3]].map(([l, ms]) => { const v = Math.floor(d / ms); d -= v * ms; return [v, l]; });
    el.innerHTML = parts.map(([v, l]) => `<div><b>${String(v).padStart(2, '0')}</b><small>${l}</small></div>`).join('');
  };
  tick();
  countdownTimer = setInterval(tick, 1000);
}

// ---------- Vue : connexion ----------
function viewLogin() {
  $app.innerHTML = `
    <section class="hero sparkles">
      <svg class="crown-big" viewBox="0 0 64 40" aria-hidden="true"><path d="M4 34 L8 10 L20 22 L32 4 L44 22 L56 10 L60 34 Z"/><rect x="4" y="34" width="56" height="5" rx="2"/></svg>
      <h1>Qui sera <span class="gold-text">Miss France 2027</span> ?</h1>
      <p>Pronostique chaque étape de la soirée, marque des points et grimpe au classement de tes amis.</p>
      ${countdownHtml()}
      <div class="event-meta">Samedi 12 décembre · 21h10 · Arena Futuroscope</div>
    </section>
    <form class="card login" id="login-form" autocomplete="off">
      <h2 style="margin-top:0">Rejoindre la partie</h2>
      <label class="field"><span>Ton pseudo</span><input name="pseudo" maxlength="20" required placeholder="Ex. Fan2Tahiti"></label>
      <label class="field"><span>Code de la partie</span><input name="code" required placeholder="Donné par l'organisateur" autocapitalize="characters"></label>
      <div class="error" id="login-err"></div>
      <button class="btn gold block" type="submit">Entrer dans la soirée ✨</button>
    </form>
    <div class="divider">Le jeu</div>
    <div class="card">
      ${S.state.stages.map((s) => `<p style="margin:6px 0"><b>${esc(s.label)}</b> : ${esc(s.help)} <span class="points-tag">${pointsTxt(s)}</span></p>`).join('')}
    </div>
    <div class="footer-links"><a href="#/admin">Espace organisateur</a></div>`;
  startCountdown();
  document.getElementById('login-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const err = document.getElementById('login-err');
    err.textContent = '';
    try {
      const r = await api('/api/join', { body: { pseudo: f.get('pseudo'), code: f.get('code') } });
      S.token = r.token;
      store.set('mf_token', r.token);
      toast(`Bienvenue ${r.player.pseudo} 👑`);
      render();
    } catch (e) { err.textContent = e.message; }
  });
}

// ---------- Vue : vote ----------
function currentStageId() {
  const st = S.state.stages;
  if (S.stageSel && st.some((s) => s.id === S.stageSel)) return S.stageSel;
  const open = st.find((s) => s.status === 'open');
  if (open) return open.id;
  const last = [...st].reverse().find((s) => s.status !== 'upcoming');
  return (last || st[0]).id;
}

const STATUS_TXT = { upcoming: 'À venir', open: 'Votes ouverts', locked: 'Votes fermés · résultats en attente', done: 'Résultats connus' };

function candCard(c, opts) {
  const wins = opts.wins || 0;
  const cls = ['cand', opts.cls || ''].join(' ');
  const photo = c.photo
    ? `<img src="${esc(c.photo)}" alt="${esc(c.name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`
    : '';
  return `
    <button class="${cls}" data-id="${c.id}" ${opts.disabled ? 'disabled' : ''} aria-pressed="${opts.selected ? 'true' : 'false'}">
      <div class="ph ${c.photo ? 'has-photo' : ''}">
        <div class="mono"><span>${esc(initials(c.name))}</span></div>
        ${photo}
        ${wins ? `<span class="badge-wins" title="Titres remportés par ce comité">👑 ×${wins}</span>` : ''}
        <span class="check">${opts.mark || '✓'}</span>
        <div class="sash">Miss ${esc(c.region)}</div>
      </div>
      <div class="info">
        <div class="nm">${esc(c.name)}</div>
        <div class="sub">${c.age} ans · ${esc(c.city)}</div>
        ${opts.popHtml || ''}
      </div>
    </button>`;
}

const pointsTxt = (s) => (s.ranked ? `${s.placePoints.join(' / ')} pts selon la place` : `${plural(s.points, 'pt')} par bon choix`);
const PLACE_SHORT = ['Miss', '1re', '2e', '3e', '4e'];

// Choix d'une étape classée : toujours un tableau de `count` cases (id ou null).
function rankedPicks(stage) {
  const raw = S.me.votes[stage.id] || [];
  return Array.from({ length: stage.count }, (_, i) => raw[i] || null);
}

function viewVote() {
  const sid = currentStageId();
  const stage = S.state.stages.find((s) => s.id === sid);
  if (stage.ranked) return viewRanked(stage);
  const picks = new Set(S.me.votes[sid] || []);
  const byId = candById();
  const wins = winsByComite();
  const eligible = stage.eligible.map((id) => byId[id]).filter(Boolean);
  const results = new Set(stage.results);
  const pop = S.state.popularity[sid];

  const pills = S.state.stages.map((s) => `
    <button class="pill ${s.id === sid ? 'active' : ''}" data-stage="${s.id}"><span class="dot ${s.status}"></span>${esc(s.short)}</button>`).join('');

  let banner = '';
  if (stage.status === 'upcoming') banner = `<div class="notice">Cette étape ouvrira pendant l'émission. Reste connecté·e : la page se met à jour toute seule.</div>`;
  if (stage.status === 'locked') banner = `<div class="notice gold">Les votes sont fermés. Croise les doigts en attendant l'annonce de Jean-Pierre Foucault…</div>`;
  if (stage.status === 'done') {
    const sc = S.me.score.detail[sid];
    banner = `<div class="notice gold"><b>${sc.correct} / ${stage.count}</b> bon${sc.correct > 1 ? 's' : ''} choix → <b>+${sc.points} pts</b></div>`;
  }

  // Ordre : en résultats, qualifiées d'abord
  let list = eligible;
  if (stage.status === 'done') list = [...eligible].sort((a, b) => results.has(b.id) - results.has(a.id));

  const cards = list.map((c) => {
    const sel = picks.has(c.id);
    let cls = sel ? 'sel' : '';
    let mark = '✓';
    if (stage.status === 'done') {
      if (sel && results.has(c.id)) cls = 'res-ok';
      else if (sel) { cls = 'res-ko'; mark = '✗'; }
      else if (results.has(c.id)) cls = 'res-miss';
      else cls = 'out';
    }
    let popHtml = '';
    if (pop && pop.voters) {
      const n = pop.counts[c.id] || 0;
      const pct = Math.round((n / pop.voters) * 100);
      popHtml = `<div class="pop"><i style="width:${pct}%"></i></div><div class="pop-label">${pct}% des joueurs</div>`;
    }
    return candCard(c, { cls, mark, selected: sel, disabled: stage.status !== 'open', wins: wins[c.region], popHtml });
  }).join('');

  $app.innerHTML = `
    <h1>${esc(stage.label)}</h1>
    <div class="stage-pills" role="tablist">${pills}</div>
    <div class="stage-head">
      <div><div class="status ${stage.status}">${STATUS_TXT[stage.status]}</div><p class="lead">${esc(stage.help)}</p></div>
      <div class="points-tag">${pointsTxt(stage)}</div>
    </div>
    ${banner}
    ${stage.status === 'open' ? `
      <div class="counter-bar">
        <b id="cnt">${picks.size} / ${stage.count}</b>
        <div class="progress"><i id="prog" style="width:${(picks.size / stage.count) * 100}%"></i></div>
        <span class="saved" id="saved">${picks.size === stage.count ? 'Complet ✓' : ''}</span>
      </div>` : ''}
    <div class="grid" id="grid">${cards}</div>
    <p class="legend">👑 ×N : nombre de fois où ce comité a remporté la couronne.${S.state.photoCredit ? `<br>${esc(S.state.photoCredit)}` : ''}</p>`;

  $app.querySelectorAll('.pill').forEach((b) => b.addEventListener('click', () => { S.stageSel = b.dataset.stage; viewVote(); }));
  if (stage.status === 'open') {
    $app.querySelector('#grid').addEventListener('click', (ev) => {
      const btn = ev.target.closest('.cand');
      if (btn) togglePick(stage, btn.dataset.id);
    });
  }
}

// ---------- Vue : étape classée (place par place) ----------
function viewRanked(stage) {
  const sid = stage.id;
  const picks = rankedPicks(stage);
  const byId = candById();
  const wins = winsByComite();
  const results = stage.results || [];
  const done = stage.status === 'done';
  const open = stage.status === 'open';
  const pop = S.state.popularity[sid];
  if (S.rankTarget == null || picks[S.rankTarget]) S.rankTarget = picks.findIndex((p) => !p);

  const pills = S.state.stages.map((s) => `
    <button class="pill ${s.id === sid ? 'active' : ''}" data-stage="${s.id}"><span class="dot ${s.status}"></span>${esc(s.short)}</button>`).join('');

  let banner = '';
  if (stage.status === 'upcoming') banner = `<div class="notice">Cette étape ouvrira une fois le top 5 annoncé. Reste connecté·e : la page se met à jour toute seule.</div>`;
  if (stage.status === 'locked') banner = `<div class="notice gold">Les votes sont fermés. Place au verdict…</div>`;
  if (done) {
    const sc = S.me.score.detail[sid];
    banner = `<div class="notice gold"><b>${sc.correct} / ${stage.count}</b> place${sc.correct > 1 ? 's' : ''} exacte${sc.correct > 1 ? 's' : ''} → <b>+${sc.points} pts</b>${sc.crown ? ' · Tu avais trouvé Miss France 👑' : ''}</div>`;
  }

  const mini = (c, line) => c ? `
    <span class="slot-av">${c.photo ? `<img src="${esc(c.photo)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<i>${esc(initials(c.name))}</i></span>
    <span class="slot-who"><b>${esc(c.name)}</b><small>Miss ${esc(c.region)}</small>${line || ''}</span>` : '';

  const slots = picks.map((id, i) => {
    const c = byId[id];
    let state = '', extra = '', line = '';
    if (done) {
      const ok = id && id === results[i];
      state = ok ? 'ok' : 'ko';
      if (ok) extra = `<span class="slot-pts">+${stage.placePoints[i]}</span>`;
      else if (results[i]) line = `<em class="slot-real">En vrai : Miss ${esc(byId[results[i]].region)}</em>`;
    }
    const target = open && i === S.rankTarget ? 'target' : '';
    return `
      <li class="slot ${c ? 'filled' : ''} ${state} ${target}" data-slot="${i}">
        <span class="slot-place ${i === 0 ? 'crown' : ''}">${i === 0 ? '👑' : esc(PLACE_SHORT[i])}<small>${esc(stage.places[i])}</small></span>
        ${c ? mini(c, line) : `<span class="slot-empty">${open ? (i === S.rankTarget ? 'Touche une candidate ↓' : 'Toucher pour choisir') : (line || '—')}</span>`}
        ${open && c ? '<span class="slot-x" aria-label="Retirer">✕</span>' : ''}
        ${extra}
      </li>`;
  }).join('');

  const eligible = stage.eligible.map((id) => byId[id]).filter(Boolean);
  const cards = eligible.map((c) => {
    const pos = picks.indexOf(c.id);
    let cls = pos >= 0 ? 'sel' : '';
    let mark = pos >= 0 ? PLACE_SHORT[pos] : '';
    if (done) {
      const real = results.indexOf(c.id);
      if (pos >= 0) cls = pos === real ? 'res-ok' : 'res-ko';
      else cls = '';
      if (pos < 0 && real >= 0) { cls = 'res-place'; mark = PLACE_SHORT[real]; }
    }
    let popHtml = '';
    if (pop && pop.voters) {
      const pct = Math.round(((pop.counts[c.id] || 0) / pop.voters) * 100);
      popHtml = `<div class="pop"><i style="width:${pct}%"></i></div><div class="pop-label">${pct}% la voient Miss France</div>`;
    }
    return candCard(c, { cls: `${cls} ranked`, mark, selected: pos >= 0, disabled: !open, wins: wins[c.region], popHtml });
  }).join('');

  const n = picks.filter(Boolean).length;
  $app.innerHTML = `
    <h1>${esc(stage.label)}</h1>
    <div class="stage-pills" role="tablist">${pills}</div>
    <div class="stage-head">
      <div><div class="status ${stage.status}">${STATUS_TXT[stage.status]}</div><p class="lead">${esc(stage.help)}</p></div>
      <div class="points-tag">${pointsTxt(stage)}</div>
    </div>
    ${banner}
    <ol class="slots" id="slots">${slots}</ol>
    ${open ? `<p class="legend" style="margin-top:4px">${n} / ${stage.count} places · <span id="saved">${n === stage.count ? 'Complet ✓' : 'Touche une place pour la changer'}</span></p>` : ''}
    <div class="divider">Les finalistes</div>
    <div class="grid" id="grid">${cards}</div>
    <p class="legend">${S.state.photoCredit ? esc(S.state.photoCredit) : ''}</p>`;

  $app.querySelectorAll('.pill').forEach((b) => b.addEventListener('click', () => { S.stageSel = b.dataset.stage; viewVote(); }));
  if (!open) return;
  $app.querySelector('#slots').addEventListener('click', (ev) => {
    const li = ev.target.closest('.slot');
    if (!li) return;
    const i = Number(li.dataset.slot);
    if (picks[i]) { picks[i] = null; saveRanked(stage, picks); }
    S.rankTarget = i;
    viewRanked(stage);
  });
  $app.querySelector('#grid').addEventListener('click', (ev) => {
    const btn = ev.target.closest('.cand');
    if (!btn) return;
    const id = btn.dataset.id;
    const pos = picks.indexOf(id);
    if (pos >= 0) { picks[pos] = null; S.rankTarget = pos; }
    else {
      const t = S.rankTarget != null && S.rankTarget >= 0 && !picks[S.rankTarget] ? S.rankTarget : picks.findIndex((p) => !p);
      if (t < 0) { toast('Les 5 places sont prises : touche une place pour la libérer'); return; }
      picks[t] = id;
      S.rankTarget = null;
      if (navigator.vibrate) navigator.vibrate(8);
    }
    saveRanked(stage, picks);
    viewRanked(stage);
    if (picks.every(Boolean)) document.getElementById('slots').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}

function saveRanked(stage, picks) {
  S.me.votes[stage.id] = picks.slice();
  const body = { stageId: stage.id, picks: picks.slice() };
  voteQueue = voteQueue.then(async () => {
    try { await api('/api/vote', { body }); }
    catch (e) { toast(e.message); await loadMe(); render(); }
  });
}

let voteQueue = Promise.resolve();
function togglePick(stage, id) {
  const current = new Set(S.me.votes[stage.id] || []);
  if (current.has(id)) current.delete(id);
  else if (stage.count === 1) { current.clear(); current.add(id); }
  else if (current.size >= stage.count) { toast(`Tu as déjà ${stage.count} candidates : retires-en une d'abord`); return; }
  else current.add(id);

  const picks = [...current];
  S.me.votes[stage.id] = picks;
  // Mise à jour visuelle immédiate
  document.querySelectorAll('#grid .cand').forEach((b) => {
    const on = current.has(b.dataset.id);
    b.classList.toggle('sel', on);
    b.setAttribute('aria-pressed', on);
  });
  document.getElementById('cnt').textContent = `${picks.length} / ${stage.count}`;
  document.getElementById('prog').style.width = `${(picks.length / stage.count) * 100}%`;
  const saved = document.getElementById('saved');
  saved.textContent = '…';
  if (navigator.vibrate) navigator.vibrate(8);

  voteQueue = voteQueue.then(async () => {
    try {
      await api('/api/vote', { body: { stageId: stage.id, picks } });
      if (saved.isConnected) saved.textContent = picks.length === stage.count ? 'Complet ✓' : 'Enregistré';
    } catch (e) {
      toast(e.message);
      await loadMe();
      render();
    }
  });
}

// ---------- Vue : classement ----------
function viewLeaderboard() {
  const rows = S.leaderboard;
  const meId = S.me && S.me.player.id;
  const stages = S.state.stages;
  const doneCount = stages.filter((s) => s.status === 'done').length;

  if (!rows.length) {
    $app.innerHTML = `<h1>Classement</h1><div class="empty">Personne n'a encore rejoint la partie.</div>`;
    return;
  }
  const top = rows.slice(0, 3);
  const podiumOrder = [top[1], top[0], top[2]];
  const podium = podiumOrder.map((r, i) => r ? `
    <div class="p p${[2, 1, 3][i]}">
      <div class="av">${esc(initials(r.pseudo))}</div>
      <div class="nm">${esc(r.pseudo)}</div>
      <div class="block">${r.total}<small>pts</small></div>
    </div>` : '<div></div>').join('');

  const detail = (r) => stages.filter((s) => s.status === 'done')
    .map((s) => `${s.short} ${r.detail[s.id].correct}/${s.count}`).join(' · ') || 'En attente des premiers résultats';

  $app.innerHTML = `
    <h1>Classement des guesseurs</h1>
    <p class="lead">${plural(rows.length, 'joueur')} · ${doneCount}/${stages.length} étapes jouées. Égalité départagée par la bonne Miss, puis le top 5.</p>
    ${doneCount ? `<div class="podium">${podium}</div>` : ''}
    <ul class="lb">
      ${rows.map((r) => `
        <li class="${r.id === meId ? 'me' : ''}">
          <span class="rk">${r.rank === 1 && doneCount ? '👑' : r.rank}</span>
          <span class="who"><b>${esc(r.pseudo)}${r.id === meId ? ' (toi)' : ''}</b><small>${esc(detail(r))}</small></span>
          <span class="tot">${r.total}<small> pts</small></span>
        </li>`).join('')}
    </ul>`;
}

// ---------- Vue : stats ----------
function viewStats() {
  const W = S.winners;
  const regions2027 = new Set(S.state.candidates.map((c) => c.region));
  const filtered = W.filter((w) => S.statsSince === 'all' || w.y >= Number(S.statsSince));
  const key = S.statsMode === 'comite' ? 'comite' : 'region';
  const counts = {};
  for (const w of filtered) { const k = w[key] || w.region; counts[k] = (counts[k] || 0) + 1; }
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'));
  const max = sorted.length ? sorted[0][1] : 1;

  const outreMer = ['Tahiti', 'Guadeloupe', 'Martinique', 'Réunion', 'Guyane', 'Nouvelle-Calédonie', 'Mayotte'];
  const dom = W.filter((w) => outreMer.includes(w.comite)).length;
  const since2000 = W.filter((w) => w.y >= 2000);
  const dom2000 = since2000.filter((w) => outreMer.includes(w.comite)).length;
  const allCounts = {};
  for (const w of W) if (w.comite) allCounts[w.comite] = (allCounts[w.comite] || 0) + 1;
  const best = Object.entries(allCounts).sort((a, b) => b[1] - a[1])[0];
  const neverWon = [...regions2027].filter((r) => !allCounts[r]);
  const last = W[W.length - 1];

  // Séries : comités ayant gagné deux fois en peu de temps
  const byDecade = {};
  const q = S.palmQuery.trim().toLowerCase();
  for (const w of [...W].reverse()) {
    if (q && !`${w.name} ${w.title} ${w.comite || ''} ${w.region} ${w.y}`.toLowerCase().includes(q)) continue;
    const d = `${Math.floor(w.y / 10) * 10}s`;
    (byDecade[d] = byDecade[d] || []).push(w);
  }

  const seg = (name, val, label) => `<button data-${name}="${val}" class="${S[name === 'mode' ? 'statsMode' : 'statsSince'] === val ? 'on' : ''}">${label}</button>`;

  $app.innerHTML = `
    <h1>Les stats de la couronne</h1>
    <p class="lead">Le palmarès complet depuis 1920. Les anciens comités sont regroupés sous leur comité actuel (ex. Miss Paris → Île-de-France, Miss Jura → Franche-Comté).</p>
    <div class="kpis">
      <div class="kpi"><b>${W.length}</b><small>couronnes décernées</small></div>
      <div class="kpi"><b>${best[1]}</b><small>record de titres</small><em>${esc(best[0])}</em></div>
      <div class="kpi"><b>${dom}</b><small>Miss d'Outre-mer</small><em>dont ${dom2000} depuis 2000</em></div>
      <div class="kpi"><b>${esc(last.comite)}</b><small>tenante du titre</small><em>${esc(last.name)}</em></div>
    </div>

    <h2>Les régions qui gagnent le plus</h2>
    <div class="seg">${seg('mode', 'comite', 'Par comité')}${seg('mode', 'region', 'Par région actuelle')}</div>
    <div class="seg">${seg('since', 'all', 'Depuis 1920')}${seg('since', '1980', 'Depuis 1980')}${seg('since', '2000', 'Depuis 2000')}${seg('since', '2010', 'Depuis 2010')}</div>
    <div class="card bars">
      ${sorted.map(([k, n], i) => `
        <div class="bar ${i < 3 ? 'podium-bar' : ''}">
          <span class="lbl ${key === 'comite' && regions2027.has(k) ? 'in27' : ''}">${esc(k)}</span>
          <span class="track"><i style="width:${(n / max) * 100}%"></i></span>
          <span class="n">${n}</span>
        </div>`).join('')}
    </div>
    ${key === 'comite' ? '<p class="legend">★ comité en lice pour Miss France 2027.</p>' : ''}

    <h2>Jamais couronnées</h2>
    <div class="card"><p style="margin:0;line-height:1.7">${neverWon.map((r) => `<b>Miss ${esc(r)}</b>`).join(' · ')}</p>
      <p class="legend">Ces ${neverWon.length} comités en lice cette année n'ont encore jamais remporté le titre. Une première en 2027 ?</p></div>

    <h2>Palmarès</h2>
    <label class="field palm-search"><input id="palm-q" type="search" placeholder="Chercher une Miss, une région, une année…" value="${esc(S.palmQuery)}"></label>
    <div id="palm">
      ${Object.entries(byDecade).map(([d, list]) => `
        <div class="decade"><h3>Années ${d.replace('s', '')}</h3>
          <ul class="palm">${list.map((w) => `<li><span class="yr">${w.y}</span><span><b>${esc(w.name)}</b><small>${esc(w.title)}${w.comite && w.title !== `Miss ${w.comite}` ? ` · ${esc(w.comite)}` : ''}</small></span></li>`).join('')}</ul>
        </div>`).join('') || '<div class="empty">Aucun résultat.</div>'}
    </div>
    <p class="legend">Source : palmarès de Wikipédia. Pas d'élection en 1922-1925 ni en 1941-1946 ; les Miss destituées ou ayant renoncé sont remplacées par celle qui a porté le titre.</p>`;

  $app.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { S.statsMode = b.dataset.mode; viewStats(); }));
  $app.querySelectorAll('[data-since]').forEach((b) => b.addEventListener('click', () => { S.statsSince = b.dataset.since; viewStats(); }));
  const input = document.getElementById('palm-q');
  input.addEventListener('input', () => {
    S.palmQuery = input.value;
    const pos = input.selectionStart;
    viewStats();
    const again = document.getElementById('palm-q');
    again.focus();
    again.setSelectionRange(pos, pos);
  });
}

// ---------- Vue : admin ----------
let adminDraft = {};
async function viewAdmin() {
  if (!S.adminToken) {
    $app.innerHTML = `
      <h1>Espace organisateur</h1>
      <form class="card" id="adm-login" style="margin-top:14px">
        <label class="field"><span>Mot de passe admin</span><input type="password" name="password" required></label>
        <div class="error" id="adm-err"></div>
        <button class="btn block">Se connecter</button>
        <p class="legend">Le mot de passe est affiché dans la console au démarrage du serveur.</p>
      </form>`;
    document.getElementById('adm-login').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const r = await api('/api/admin/login', { body: { password: new FormData(ev.target).get('password') } });
        S.adminToken = r.token;
        sessionStorage.setItem('mf_admin', r.token);
        viewAdmin();
      } catch (e) { document.getElementById('adm-err').textContent = e.message; }
    });
    return;
  }
  let ov;
  try { ov = await api('/api/admin/overview'); await loadState(); }
  catch (e) {
    if (e.status === 401) { S.adminToken = null; sessionStorage.removeItem('mf_admin'); return viewAdmin(); }
    throw e;
  }
  const byId = candById();
  const STAT_BTNS = [['upcoming', 'À venir'], ['open', 'Ouvrir les votes'], ['locked', 'Fermer les votes'], ['done', 'Publier les résultats']];

  const stagesHtml = S.state.stages.map((s) => {
    const adm = ov.stages.find((x) => x.id === s.id);
    const draft = adminDraft[s.id] || (s.ranked
      ? Array.from({ length: s.count }, (_, i) => adm.results[i] || null)
      : new Set(adm.results));
    adminDraft[s.id] = draft;
    const head = `
        <h3>${esc(s.label)} <span class="status ${s.status}" style="font-size:12px;margin-left:6px">${STATUS_TXT[s.status]}</span></h3>
        <div class="row">${STAT_BTNS.map(([st, l]) => `<button class="btn small ${st === s.status ? '' : 'ghost'}" data-set="${st}">${l}</button>`).join('')}</div>`;
    if (s.ranked) {
      return `
      <div class="card admin-stage" data-stage="${s.id}">
        ${head}
        <p class="legend">Résultats : choisis la candidate de chaque place (<b class="dcount">${draft.filter(Boolean).length}</b>/${s.count}), enregistre, puis publie.</p>
        <div class="rank-admin">
          ${s.places.map((pl, i) => `<label><span>${esc(pl)}</span><select data-place="${i}">
            <option value="">—</option>
            ${s.eligible.map((id) => `<option value="${id}" ${draft[i] === id ? 'selected' : ''}>${esc(byId[id].region)} · ${esc(byId[id].name)}</option>`).join('')}
          </select></label>`).join('')}
        </div>
        <button class="btn small gold" data-save>Enregistrer les résultats</button>
      </div>`;
    }
    return `
      <div class="card admin-stage" data-stage="${s.id}">
        ${head}
        <p class="legend">Résultats : coche les ${s.count} qualifiée${s.count > 1 ? 's' : ''} (<b class="dcount">${draft.size}</b>/${s.count}), enregistre, puis publie.</p>
        <div class="chk-list">
          ${s.eligible.map((id) => `<label class="${draft.has(id) ? 'on' : ''}"><input type="checkbox" value="${id}" ${draft.has(id) ? 'checked' : ''}>${esc(byId[id].region)}</label>`).join('')}
        </div>
        <button class="btn small gold" data-save>Enregistrer les résultats</button>
      </div>`;
  }).join('');

  const origin = location.origin;
  $app.innerHTML = `
    <h1>Espace organisateur</h1>
    <div class="card" style="margin-top:14px;text-align:center">
      <small class="legend">Code de la partie à partager</small>
      <div class="code-big">${esc(ov.gameCode)}</div>
      <p class="legend" style="word-break:break-all">${esc(origin)}</p>
    </div>
    <h2>Déroulé de la soirée</h2>
    <p class="lead">Ouvre une étape, ferme-la avant l'annonce, coche les qualifiées puis publie : les points tombent en direct chez tout le monde.</p>
    ${stagesHtml}
    <h2>Joueurs (${ov.players.length})</h2>
    <div class="card" style="overflow-x:auto">
      ${ov.players.length ? `<table class="tbl"><thead><tr><th>Pseudo</th>${S.state.stages.map((s) => `<th>${esc(s.short)}</th>`).join('')}<th></th></tr></thead><tbody>
        ${ov.players.map((p) => `<tr><td><b>${esc(p.pseudo)}</b></td>${S.state.stages.map((s) => `<td>${p.votes[s.id]}/${s.count}</td>`).join('')}
          <td style="white-space:nowrap"><button class="btn small ghost" data-link="${esc(p.token)}">Lien</button> <button class="btn small danger" data-del="${p.id}" data-name="${esc(p.pseudo)}">✕</button></td></tr>`).join('')}
      </tbody></table>` : '<div class="empty">Aucun joueur pour l\'instant.</div>'}
      <p class="legend">« Lien » copie un lien de reconnexion pour un joueur qui a changé de téléphone.</p>
    </div>
    <h2>Photos des candidates</h2>
    <div class="card">
      <p class="legend" style="margin-top:0">Colle l'URL d'une photo, ou dépose un fichier <code>public/photos/&lt;id&gt;.jpg</code> sur le serveur. Laisser vide pour afficher les initiales.</p>
      ${S.state.candidates.map((c) => `<div class="photo-row"><b style="font-size:13px">Miss ${esc(c.region)} <small class="legend">(${c.id})</small></b>
        <input data-photo="${c.id}" placeholder="https://…" value="${esc(c.photo || '')}"></div>`).join('')}
    </div>
    <div class="footer-links"><a href="#" id="adm-out">Se déconnecter de l'admin</a></div>`;

  $app.querySelectorAll('.admin-stage').forEach((box) => {
    const sid = box.dataset.stage;
    const stage = S.state.stages.find((s) => s.id === sid);
    box.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', async () => {
      try {
        const list = [...adminDraft[sid]];
        if (b.dataset.set === 'done' && list.filter(Boolean).length === stage.count) await api('/api/admin/results', { body: { stageId: sid, results: list } });
        await api('/api/admin/stage', { body: { stageId: sid, status: b.dataset.set } });
        toast('Étape mise à jour');
        viewAdmin();
      } catch (e) { toast(e.message); }
    }));
    box.querySelectorAll('input[type=checkbox]').forEach((cb) => cb.addEventListener('change', () => {
      const d = adminDraft[sid];
      if (cb.checked) {
        if (stage.count === 1) { d.clear(); box.querySelectorAll('input[type=checkbox]').forEach((o) => { if (o !== cb) { o.checked = false; o.parentElement.classList.remove('on'); } }); }
        else if (d.size >= stage.count) { cb.checked = false; toast(`Maximum ${stage.count}`); return; }
        d.add(cb.value);
      } else d.delete(cb.value);
      cb.parentElement.classList.toggle('on', cb.checked);
      box.querySelector('.dcount').textContent = d.size;
    }));
    box.querySelectorAll('select[data-place]').forEach((sel) => sel.addEventListener('change', () => {
      const d = adminDraft[sid];
      const i = Number(sel.dataset.place);
      const v = sel.value || null;
      // Une candidate ne peut occuper qu'une place : on libère l'ancienne
      if (v) d.forEach((x, j) => { if (x === v && j !== i) { d[j] = null; box.querySelector(`select[data-place="${j}"]`).value = ''; } });
      d[i] = v;
      box.querySelector('.dcount').textContent = d.filter(Boolean).length;
    }));
    box.querySelector('[data-save]').addEventListener('click', async () => {
      try { await api('/api/admin/results', { body: { stageId: sid, results: [...adminDraft[sid]] } }); toast('Résultats enregistrés'); viewAdmin(); }
      catch (e) { toast(e.message); }
    });
  });
  $app.querySelectorAll('[data-link]').forEach((b) => b.addEventListener('click', async () => {
    const url = `${origin}/#/login?t=${encodeURIComponent(b.dataset.link)}`;
    try { await navigator.clipboard.writeText(url); toast('Lien copié'); } catch { prompt('Lien de reconnexion :', url); }
  }));
  $app.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm(`Supprimer ${b.dataset.name} et tous ses votes ?`)) return;
    try { await api('/api/admin/player/delete', { body: { playerId: b.dataset.del } }); viewAdmin(); } catch (e) { toast(e.message); }
  }));
  $app.querySelectorAll('[data-photo]').forEach((inp) => inp.addEventListener('change', async () => {
    try { await api('/api/admin/photo', { body: { candidateId: inp.dataset.photo, url: inp.value } }); toast('Photo mise à jour'); } catch (e) { toast(e.message); }
  }));
  document.getElementById('adm-out').addEventListener('click', (ev) => {
    ev.preventDefault();
    S.adminToken = null; sessionStorage.removeItem('mf_admin'); viewAdmin();
  });
}

// ---------- Temps réel ----------
function connectEvents() {
  const es = new EventSource('/api/events');
  es.onmessage = async (ev) => {
    const { version } = JSON.parse(ev.data);
    if (!S.state || version === S.state.version) return;
    const { path } = route();
    if (path === '/admin') return; // l'admin rafraîchit après chaque action
    const prev = S.state.stages.map((s) => s.status).join();
    await loadState();
    const now = S.state.stages.map((s) => s.status).join();
    if (prev !== now) {
      const opened = S.state.stages.find((s) => s.status === 'open');
      if (opened) { S.stageSel = opened.id; toast(`Votes ouverts : ${opened.label} !`); }
      const justDone = S.state.stages.find((s, i) => s.status === 'done' && prev.split(',')[i] !== 'done');
      if (justDone) { S.stageSel = justDone.id; toast(`Résultats publiés : ${justDone.label} 👑`); }
    }
    // Ne pas casser la saisie de recherche dans les stats
    if (path === '/stats') return;
    render();
  };
}

window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });
render().then(connectEvents);
