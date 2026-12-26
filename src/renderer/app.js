// Interface du launcher MineDiscover
const L = window.launcher;
const $ = (id) => document.getElementById(id);

let profile = null;
let busy = false;
let skinViewer = null;

// ── Démarrage ────────────────────────────────────────────────
init();

async function init() {
  const info = await L.info();
  $('mc-version').textContent = info.minecraftVersion;
  mcVersion = info.minecraftVersion;
  document.querySelectorAll('.mcv').forEach((e) => { e.textContent = info.minecraftVersion; });
  document.querySelector('.main').dataset.view = 'home';
  $('server-ip').textContent = info.server;
  $('app-version').textContent = info.version;
  $('build-version').textContent = info.version;
  setupLinks(info.links);
  setupSettings(info.ram);
  makeFireflies();
  setupMusic();
  setupParallax();

  refreshStatus();
  setInterval(refreshStatus, 30000);

  $('progress-label').textContent = 'Reconnexion…';
  const res = await L.restore();
  setProfile(res.ok ? res.profile : null);
  $('progress-label').textContent = 'Prêt à jouer';
}

// ── Fenêtre et navigation ────────────────────────────────────
$('btn-min').onclick = () => L.minimize();
$('btn-close').onclick = () => L.close();
$('btn-max').onclick = () => L.maximize();
document.querySelector('.topbar').addEventListener('dblclick', (e) => { if (!e.target.closest('button')) L.maximize(); });
L.onWinState(({ maximized }) => { $('btn-max').setAttribute('aria-label', maximized ? 'Restaurer' : 'Agrandir'); });
$('btn-folder').onclick = () => L.openGameFolder();
$('btn-folder2').onclick = () => L.openGameFolder();
$('btn-packs-folder').onclick = () => L.openPacksFolder(packKind);
$('btn-packs-folder2').onclick = () => L.openPacksFolder('resourcepack');

let currentView = 'home';
let skinReady = false;
function showView(view) {
  currentView = view;
  document.querySelector('.main').dataset.view = view;
  document.querySelectorAll('.nav[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  moveInk();
  $('view-home').hidden = view !== 'home';
  $('view-packs').hidden = view !== 'packs';
  $('view-news').hidden = view !== 'news';
  if (view === 'news') markNewsSeen();
  $('view-settings').hidden = view !== 'settings';
  $('skin-wrap').hidden = !(view === 'home' && skinReady);
  if (view === 'packs') openPacks();
}
document.querySelectorAll('.nav[data-view]').forEach((btn) => { btn.onclick = () => showView(btn.dataset.view); });

// Le trait doré glisse sous l'onglet actif
function moveInk() {
  const a = document.querySelector('.nav.active'), ink = $('tab-ink');
  if (!a || !a.offsetWidth) return;
  ink.style.width = (a.offsetWidth - 28) + 'px';
  ink.style.transform = `translateX(${a.offsetLeft + 14}px)`;
  ink.classList.add('on');
}
window.addEventListener('resize', moveInk);
document.fonts.ready.then(moveInk);

// Petits sons des boutons (fabriqués par le launcher, aucun fichier)
let uiSounds = true, actx = null;
function blip(freqs, dur, vol) {
  if (!uiSounds || gamePlaying || document.hidden) return;
  try {
    actx = actx || new AudioContext();
    freqs.forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * dur * 0.8;
      o.type = 'square'; o.frequency.value = f;
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur);
    });
  } catch { /* pas de son : tant pis */ }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.id === 'btn-play') blip([523, 659, 784], 0.09, 0.035); else blip([620], 0.06, 0.02);
}, true);

document.querySelectorAll('[data-link]').forEach((a) => {
  a.onclick = (e) => { e.preventDefault(); L.openLink(a.dataset.link); };
});

function setupLinks(links) {
  if (links.website) { $('link-website').hidden = false; $('link-website').onclick = () => L.openLink(links.website); }
  if (links.discord) { $('link-discord').hidden = false; $('link-discord').onclick = () => L.openLink(links.discord); }
  if (links.shop) { $('link-shop').hidden = false; $('link-shop').onclick = () => L.openLink(links.shop); }
}

// ── Packs de ressources, shaders et mods (Modrinth) ──────────
let packQuery = '', packOffset = 0, packTotal = 0, packsLoaded = false, searchTimer, packKind = 'resourcepack', mcVersion = '';
const KIND_TEXT = {
  resourcepack: { my: 'Mes packs', ph: 'Rechercher un pack (ex : Faithful, PvP, Fresh Animations…)', none: 'Aucun pack trouvé pour cette recherche.',
    empty: 'Aucun pack pour l\'instant. Ajoute-en depuis la recherche !', myHint: 'Activés = utilisés en jeu. Le plus haut est prioritaire.',
    hint: 'Packs de ressources compatibles Minecraft %v. Ceux que tu ajoutes sont activés automatiquement dans le jeu.' },
  shader: { my: 'Mes shaders', ph: 'Rechercher un shader (ex : Complementary, BSL, Sildur…)', none: 'Aucun shader trouvé pour cette recherche.',
    empty: 'Aucun shader pour l\'instant.', myHint: 'Un seul shader actif à la fois. En jeu : touche K pour l\'activer ou le couper.',
    hint: 'Shaders compatibles Minecraft %v. Le launcher installe tout seul les mods Iris et Sodium, nécessaires aux shaders. Il faut une bonne carte graphique.' },
  mod: { my: 'Mes mods', ph: 'Rechercher un mod (ex : Sodium, Xaero, Zoomify…)', none: 'Aucun mod trouvé pour cette recherche.',
    empty: 'Aucun mod pour l\'instant.', myHint: 'Les mods marqués « requis » ont été installés automatiquement pour faire marcher les autres.',
    hint: 'Mods côté joueur pour Minecraft %v (optimisation, minimap, zoom…) : ils fonctionnent sur le serveur vanilla. Les mods qui ajoutent des blocs ou des objets ne sont pas proposés, ils ne marcheraient pas.' }
};

function setKind(kind) {
  packKind = kind;
  const t = KIND_TEXT[kind];
  document.querySelectorAll('#pack-kinds button').forEach((b) => { b.classList.toggle('active', b.dataset.kind === kind); b.setAttribute('aria-selected', String(b.dataset.kind === kind)); });
  $('pack-hint').textContent = t.hint.replace('%v', mcVersion) + ' Source : Modrinth.';
  $('pack-search').placeholder = t.ph;
  $('my-title').textContent = t.my;
  $('my-hint').textContent = t.myHint;
  $('pack-search').value = ''; packQuery = '';
  renderMyPacks();
  searchPacks(true);
}
document.querySelectorAll('#pack-kinds button').forEach((b) => { b.onclick = () => setKind(b.dataset.kind); });

function openPacks() {
  if (!packsLoaded) { packsLoaded = true; setKind(packKind); } else renderMyPacks();
}

$('pack-search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { packQuery = $('pack-search').value.trim(); searchPacks(true); }, 350);
});
$('pack-search-form').onsubmit = (e) => { e.preventDefault(); packQuery = $('pack-search').value.trim(); searchPacks(true); };
$('pack-more').onclick = () => searchPacks(false);

async function searchPacks(reset) {
  const box = $('pack-results');
  if (reset) { packOffset = 0; box.replaceChildren(note('Recherche…')); }
  $('pack-more').hidden = true;
  const q = packQuery, kind = packKind;
  const res = await L.searchPacks({ kind, query: q, offset: packOffset });
  if (q !== packQuery || kind !== packKind) return; // une recherche plus récente est en cours
  if (reset) box.replaceChildren();
  if (res.error) { box.replaceChildren(note(res.error)); return; }
  if (!res.hits.length && reset) { box.append(note(KIND_TEXT[kind].none)); return; }
  res.hits.forEach((h) => box.append(packCard(h, kind)));
  packOffset += res.hits.length;
  packTotal = res.total;
  $('pack-more').hidden = packOffset >= packTotal;
}

function note(text) { const d = document.createElement('div'); d.className = 'empty'; d.textContent = text; return d; }
function icon(url) {
  if (!url || !/^https:\/\/cdn\.modrinth\.com\//.test(url)) { const d = document.createElement('div'); d.className = 'noicon'; return d; }
  const i = document.createElement('img'); i.src = url; i.alt = ''; i.loading = 'lazy'; return i;
}
function fmt(n) { return n >= 1e6 ? (n / 1e6).toFixed(1).replace('.0', '') + ' M' : n >= 1e3 ? Math.round(n / 1e3) + ' k' : String(n); }

function packCard(h, kind = packKind) {
  const card = document.createElement('div'); card.className = 'pack';
  const info = document.createElement('div'); info.className = 'info';
  const name = document.createElement('div'); name.className = 'name'; name.textContent = h.title; name.title = h.title;
  const by = document.createElement('div'); by.className = 'by'; by.textContent = `par ${h.author} · ${fmt(h.downloads)} téléchargements`;
  const desc = document.createElement('div'); desc.className = 'desc'; desc.textContent = h.description;
  const btn = document.createElement('button'); btn.className = 'add';
  const setDone = () => { btn.textContent = 'Ajouté ✓'; btn.disabled = true; btn.classList.remove('busy'); };
  if (h.installed) setDone(); else btn.textContent = '+ Ajouter';
  btn.onclick = async () => {
    btn.textContent = 'Téléchargement…'; btn.classList.add('busy'); btn.disabled = true;
    const r = await L.installPack({ kind, hit: h });
    if (r.ok) { setDone(); if (kind === packKind) renderMyPacks(r); }
    else { btn.textContent = '+ Ajouter'; btn.classList.remove('busy'); btn.disabled = false; toast(r.error); }
  };
  info.append(name, by, desc, btn);
  card.append(icon(h.icon), info);
  return card;
}

async function renderMyPacks(res) {
  const kind = packKind;
  res = res || await L.listPacks(kind);
  if (kind !== packKind) return;
  const list = res.list || [];
  $('fabric-note').hidden = !res.fabric;
  const box = $('my-packs-list');
  box.replaceChildren();
  if (!list.length) { box.append(note(KIND_TEXT[kind].empty)); return; }
  list.forEach((p) => {
    const row = document.createElement('div'); row.className = 'mine' + (p.active ? '' : ' off');
    const name = document.createElement('div'); name.className = 'name'; name.textContent = p.title; name.title = p.title;
    if (p.dep) { const d = document.createElement('span'); d.className = 'dep'; d.textContent = 'requis'; name.append(' ', d); }
    const sw = document.createElement('button'); sw.className = 'switch'; sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(p.active)); sw.setAttribute('aria-label', (p.active ? 'Désactiver ' : 'Activer ') + p.title);
    sw.onclick = async () => { const r = await L.togglePack({ kind, file: p.file, on: !p.active }); if (r.ok) renderMyPacks(r); else toast(r.error); };
    const del = document.createElement('button'); del.className = 'del'; del.textContent = '×'; del.setAttribute('aria-label', 'Supprimer ' + p.title); del.title = 'Supprimer';
    del.onclick = async () => {
      if (!confirmDelete(del)) return;
      const r = await L.removePack({ kind, file: p.file });
      if (r.ok) { renderMyPacks(r); if (currentView === 'packs') searchPacks(true); }
    };
    row.append(icon(p.icon), name, sw, del);
    box.append(row);
  });
}

// Double clic pour supprimer (évite les suppressions par erreur)
function confirmDelete(btn) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = '1'; btn.textContent = '?'; btn.title = 'Clique encore pour supprimer';
  setTimeout(() => { delete btn.dataset.armed; btn.textContent = '×'; btn.title = 'Supprimer'; }, 2500);
  return false;
}

// ── Actualités (publiées sur minediscover.fr) ────────────────
let newsSeen = 0, newsMax = 0, newsData = { news: [], events: [] };
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
function frDate(s, withTime) {
  const d = new Date(String(s || '').replace(' ', 'T'));
  if (isNaN(d)) return '';
  const base = `${d.getDate()} ${MOIS[d.getMonth()]} ${d.getFullYear()}`;
  return withTime ? `${base} à ${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}` : base;
}
function whenText(n) {
  if (n.type !== 'event') return frDate(n.date);
  const s = frDate(n.start, true), e = n.end ? frDate(n.end, true) : '';
  if (e && frDate(n.start) === frDate(n.end)) return `Le ${frDate(n.start)} de ${s.split(' à ')[1]} à ${e.split(' à ')[1]}`;
  return e ? `Du ${s} au ${e}` : `Le ${s}`;
}

async function loadNews() {
  const r = await L.siteNews();
  if (r.error) { if (!newsData.news.length && !newsData.events.length) renderNews(r.error); return; }
  newsData = r;
  newsMax = Math.max(0, ...r.news.map((n) => n.id), ...r.events.map((n) => n.id));
  renderNews();
}

function newsCard(n, compact) {
  const b = document.createElement('button');
  b.className = 'ncard' + (n.type === 'event' ? ' event' : '');
  const tag = document.createElement('span');
  tag.className = 'tag-type' + (n.type === 'event' ? ' event' : n.pinned ? ' pin' : '');
  tag.textContent = n.type === 'event' ? 'Événement' : n.pinned ? 'À la une' : 'Nouveauté';
  const t = document.createElement('div'); t.className = 't'; t.textContent = n.title;
  const w = document.createElement('div'); w.className = 'when'; w.textContent = whenText(n);
  b.append(tag, t, w);
  { const x = document.createElement('div'); x.className = 'x'; x.textContent = n.excerpt; b.append(x); }
  if (n.id > newsSeen) { const nw = document.createElement('span'); nw.className = 'new'; nw.textContent = 'NOUVEAU'; b.append(nw); }
  b.onclick = () => openNews(n);
  return b;
}

function renderNews(error) {
  const { news, events } = newsData;
  $('events-section').hidden = !events.length;
  $('events-list').replaceChildren(...events.map((n) => newsCard(n)));
  $('news-title').hidden = !events.length;
  $('news-list').replaceChildren(...(news.length ? news.map((n) => newsCard(n)) : [note(error || 'Aucune actualité pour le moment.')]));
  // Accueil : les 2 plus récentes (événement à venir en premier)
  const top = [...events.slice(0, 1), ...news].slice(0, 2);
  $('home-news').hidden = !top.length;
  $('home-news-list').replaceChildren(...top.map((n) => newsCard(n, true)));
  $('news-dot').hidden = !(newsMax > newsSeen);
}

function markNewsSeen() {
  if (newsMax > newsSeen) {
    newsSeen = newsMax;
    L.setSettings({ newsSeen });
    $('news-dot').hidden = true;
    setTimeout(renderNews, 4000); // les badges « NOUVEAU » restent visibles quelques secondes
  }
}

// Mise en forme sûre : paragraphes, **gras**, liens https (aucun HTML)
function formatBody(text, box) {
  box.replaceChildren();
  String(text || '').split(/\n{2,}/).forEach((para) => {
    const p = document.createElement('p');
    para.split(/(\*\*[^*]+\*\*|https:\/\/[^\s)]+)/).forEach((part, i, arr) => {
      if (!part) return;
      if (/^\*\*[^*]+\*\*$/.test(part)) { const s = document.createElement('strong'); s.textContent = part.slice(2, -2); p.append(s); }
      else if (/^https:\/\//.test(part)) { const a = document.createElement('a'); a.href = '#'; a.textContent = part; a.onclick = (e) => { e.preventDefault(); L.openLink(part); }; p.append(a); }
      else part.split('\n').forEach((line, k) => { if (k) p.append(document.createElement('br')); p.append(line); });
    });
    box.append(p);
  });
}

function openNews(n) {
  $('nr-type').className = 'tag-type' + (n.type === 'event' ? ' event' : '');
  $('nr-type').textContent = n.type === 'event' ? 'Événement' : 'Nouveauté';
  $('nr-title').textContent = n.title;
  $('nr-date').textContent = whenText(n);
  formatBody(n.body || n.excerpt, $('nr-body'));
  $('nr-site').hidden = !n.url;
  $('nr-site').onclick = () => L.openLink(n.url);
  $('news-modal').hidden = false;
}
$('nr-close').onclick = () => { $('news-modal').hidden = true; };
$('news-modal').onclick = (e) => { if (e.target === $('news-modal')) $('news-modal').hidden = true; };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('news-modal').hidden = true; });
$('btn-all-news').onclick = () => showView('news');

(async () => {
  const s = await L.getSettings();
  newsSeen = s.newsSeen || 0;
  loadNews();
  setInterval(() => { if (!document.hidden) loadNews(); }, 5 * 60 * 1000);
})();

// ── Statut du serveur ────────────────────────────────────────
async function refreshStatus() {
  const s = await L.serverStatus();
  const el = $('status');
  el.classList.toggle('online', s.online);
  el.classList.toggle('offline', !s.online);
  $('status-text').textContent = s.online ? `En ligne · ${s.players} joueur${s.players > 1 ? 's' : ''} sur ${s.max}` : 'Serveur hors ligne';
}

// ── Compte ───────────────────────────────────────────────────
$('btn-login').onclick = login;
$('btn-logout').onclick = async () => { await L.logout(); setProfile(null); };

let loginUrl = 'https://www.microsoft.com/link';
L.onLoginCode(({ code, url }) => {
  loginUrl = url || loginUrl;
  $('login-code').textContent = code;
  $('login-modal').hidden = false;
});
$('btn-copy').onclick = () => { L.copyCode($('login-code').textContent); $('btn-copy').textContent = 'Copié !'; setTimeout(() => { $('btn-copy').textContent = 'Copier le code'; }, 1500); };
$('login-url').onclick = (e) => { e.preventDefault(); L.openLink(loginUrl); };
$('btn-cancel-login').onclick = () => { L.cancelLogin(); $('login-modal').hidden = true; };

async function login() {
  if (busy) return;
  busy = true;
  $('btn-login').textContent = 'Connexion en cours…';
  const res = await L.login();
  busy = false;
  $('login-modal').hidden = true;
  $('btn-login').textContent = 'Se connecter avec Microsoft';
  if (res.ok) setProfile(res.profile);
  else if (!res.cancelled) toast(res.message);
}

function setProfile(p) {
  profile = p;
  $('pseudo').textContent = p ? p.name : 'Non connecté';
  $('avatar-ph').textContent = p ? p.name.charAt(0).toUpperCase() : '?';
  $('btn-login').hidden = !!p;
  $('account-sub').hidden = !p;
  $('btn-logout').hidden = !p;
  $('settings-account').textContent = p ? `Connecté en tant que ${p.name} (compte Microsoft).` : 'Non connecté.';
  showAvatar(p);
  showSkin(p);
  loadSiteProfile();
}

// Rôles (staff + grade) et Astrals depuis minediscover.fr
async function loadSiteProfile() {
  const roles = $('roles');
  roles.replaceChildren();
  $('astrals').hidden = true;
  if (!profile) return;
  const r = await L.siteProfile(profile.name);
  if (!profile || r.error) return;
  r.roles.forEach((role) => {
    const b = document.createElement('span');
    b.className = 'role'; b.textContent = role.label; b.style.setProperty('--c', role.color);
    roles.append(b);
  });
  if (r.astrals != null) {
    $('astrals-value').textContent = r.astrals.toLocaleString('fr-FR');
    $('astrals').hidden = false;
  }
}
setInterval(() => { if (profile && !document.hidden) loadSiteProfile(); }, 120000);

// Tête du joueur (visage + chapeau du skin), en pixel art
function showAvatar(p) {
  const src = p && (p.skinData || p.skinUrl);
  $('avatar').hidden = true;
  $('avatar-ph').hidden = false;
  if (!src) return;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(img, 8, 8, 8, 8, 0, 0, 64, 64);   // visage
    g.drawImage(img, 40, 8, 8, 8, 0, 0, 64, 64);  // couche chapeau
    try {
      $('avatar').src = c.toDataURL();
      $('avatar').hidden = false;
      $('avatar-ph').hidden = true;
    } catch {}
  };
  img.src = src;
}

// Skin du joueur en 3D (bibliothèque skinview3d)
function showSkin(p) {
  const src = p && (p.skinData || p.skinUrl);
  if (!src || !window.skinview3d) { skinReady = false; $('skin-wrap').hidden = true; return; }
  try {
    if (!skinViewer) {
      skinViewer = new skinview3d.SkinViewer({ canvas: $('skin'), width: 360, height: 510 });
      // Pose fixe, de trois quarts, sans animation
      skinViewer.autoRotate = false;
      skinViewer.animation = null;
      skinViewer.controls.enableRotate = false;
      skinViewer.controls.enableZoom = false;
      skinViewer.controls.enablePan = false;
      skinViewer.playerWrapper.rotation.y = 0.55;
      skinViewer.fov = 40;
      skinViewer.zoom = 0.82;
    }
    skinViewer.loadSkin(src, { model: p.slim ? 'slim' : 'default' })
      .then(() => { skinReady = true; $('skin-wrap').hidden = currentView !== 'home'; })
      .catch(() => { skinReady = false; $('skin-wrap').hidden = true; });
  } catch { $('skin-wrap').hidden = true; }
}

// ── Paramètres ───────────────────────────────────────────────
async function setupSettings(limits) {
  const ram = $('ram');
  ram.min = limits.min; ram.max = limits.max;
  const s = await L.getSettings();
  ram.value = s.ram;
  $('ram-value').textContent = s.ram + ' Go';
  ram.oninput = () => { $('ram-value').textContent = ram.value + ' Go'; };
  ram.onchange = () => L.setSettings({ ram: ram.value });
  perfMode = s.perfMode === true;
  document.body.classList.toggle('perf', perfMode);
  $('perf-mode').checked = perfMode;
  $('perf-mode').onchange = () => { perfMode = $('perf-mode').checked; document.body.classList.toggle('perf', perfMode); L.setSettings({ perfMode }); };
  dayNight = s.dayNight !== false;
  $('day-night').checked = dayNight;
  $('day-night').onchange = () => { dayNight = $('day-night').checked; L.setSettings({ dayNight }); };
  $('quit-on-disconnect').checked = s.quitOnDisconnect !== false;
  $('quit-on-disconnect').onchange = () => L.setSettings({ quitOnDisconnect: $('quit-on-disconnect').checked });
  $('startup-sound').checked = s.startupSound !== false;
  $('startup-sound').onchange = () => L.setSettings({ startupSound: $('startup-sound').checked });
  uiSounds = s.uiSounds !== false;
  $('ui-sounds').checked = uiSounds;
  $('ui-sounds').onchange = () => { uiSounds = $('ui-sounds').checked; L.setSettings({ uiSounds }); };
  $('close-on-launch').checked = s.closeOnLaunch !== false;
  $('close-on-launch').onchange = () => L.setSettings({ closeOnLaunch: $('close-on-launch').checked });
}

// ── Jouer ────────────────────────────────────────────────────
$('btn-play').onclick = async () => {
  if (busy) return;
  if (!profile) return login();
  busy = true;
  $('btn-play').disabled = true;
  $('btn-play').textContent = 'LANCEMENT…';
  showLoading();
  setProgress('Vérification des fichiers…', 0);
  const res = await L.launch();
  if (!res.ok) { endLaunch(); toast(res.message); }
};

L.onProgress(({ step, done, total }) => {
  const pct = total ? Math.round((done / total) * 100) : 0;
  if (step === 'download') {
    setProgress(`Téléchargement de Minecraft… ${pct} % (${mb(done)} / ${mb(total)} Mo)`, pct);
    loadStep('Téléchargement des fichiers', pct);
  } else if (step === 'check') {
    setProgress(`Vérification des fichiers… ${pct} %`, pct);
    loadStep('Vérification des fichiers', pct);
  } else if (step === 'extract') {
    setProgress('Installation…', 100);
    loadStep('Installation', 100);
  }
});

L.onStarted(() => {
  fadeMusic(false);
  setProgress('Minecraft est lancé ! Bon jeu sur MineDiscover', 100);
  loadStep('Connexion à MineDiscover', 100);
  $('btn-play').textContent = 'EN JEU';
});

L.onClosed(() => endLaunch());
L.onError(({ message }) => { endLaunch(); toast('Erreur au lancement : ' + message); });

function endLaunch() {
  loadSiteProfile();
  if (gamePlaying) fadeMusic(true);
  busy = false;
  $('btn-play').disabled = false;
  $('btn-play').textContent = 'JOUER';
  $('loading').hidden = true;
  clearInterval(tipTimer);
  setProgress('Prêt à jouer', 0);
}

function setProgress(text, pct) {
  $('progress-label').textContent = text;
  $('progress-fill').style.width = pct + '%';
}

// Écran de chargement animé
const TIPS = [
  'Astuce : règle la mémoire du jeu dans les Paramètres du launcher.',
  'Astuce : F11 met le launcher en plein écran.',
  'Le premier lancement télécharge tout le jeu, les suivants sont bien plus rapides.',
  'Astuce : le bouton 🔊 en haut coupe ou règle la musique.',
  'Le launcher se met à jour tout seul quand une nouvelle version sort.'
];
let tipTimer;
function showLoading() {
  $('loading').hidden = false;
  loadStep('Préparation du jeu', null);
  let i = Math.floor(Math.random() * TIPS.length);
  $('load-tip').textContent = TIPS[i];
  clearInterval(tipTimer);
  tipTimer = setInterval(() => {
    $('load-tip').style.opacity = 0;
    setTimeout(() => { i = (i + 1) % TIPS.length; $('load-tip').textContent = TIPS[i]; $('load-tip').style.opacity = .9; }, 400);
  }, 5000);
}
function loadStep(text, pct) {
  $('loading-text').textContent = text;
  const fill = $('pixel-fill');
  fill.classList.toggle('indeterminate', pct == null);
  if (pct != null) fill.style.width = pct + '%';
  $('load-pct').textContent = pct == null ? '…' : pct + ' %';
}

const mb = (bytes) => (bytes / 1048576).toFixed(0);

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 7000);
}

// ── Mise à jour automatique ──────────────────────────────────
L.onUpdate(({ state, version, percent }) => {
  $('update').hidden = false;
  if (state === 'downloading') {
    $('update-text').textContent = 'Téléchargement de la mise à jour' + (version ? ' v' + version : '') + (percent != null ? ` (${percent} %)` : '') + '…';
    $('btn-update').hidden = true;
  } else if (state === 'ready') {
    $('update-text').textContent = `Mise à jour v${version} prête : elle s'installera à la fermeture du launcher.`;
    $('btn-update').hidden = false;
  }
});
$('btn-update').onclick = () => L.installUpdate();

// ── Apparition du launcher après l'écran de démarrage ────────
let appShown = false;
function onAppShown() {
  if (appShown) return;
  appShown = true;
  document.body.classList.add('shown');
  if (typeof music !== 'undefined') applyMusic();
}
L.onShown(onAppShown);
L.isShown().then((s) => { if (s) onAppShown(); });
setTimeout(onAppShown, 9000); // sécurité : l'interface ne reste jamais cachée

// ── Musique d'ambiance ───────────────────────────────────────
const bgm = $('bgm');
let music = { on: true, volume: 40 };

async function setupMusic() {
  const s = await L.getSettings();
  music = { on: s.musicOn !== false, volume: s.musicVolume ?? 40 };
  $('music-volume').value = music.volume;
  applyMusic();
  // Si le système bloque le démarrage automatique, on lance au premier clic
  document.addEventListener('pointerdown', () => { if (music.on && bgm.paused && !gamePlaying && appShown) bgm.play().catch(() => {}); }, { once: true });

  $('btn-music').onclick = () => {
    music.on = !music.on;
    if (music.on && music.volume === 0) { music.volume = 40; $('music-volume').value = 40; }
    applyMusic();
    L.setSettings({ musicOn: music.on, musicVolume: music.volume });
  };
  $('music-volume').oninput = () => {
    music.volume = parseInt($('music-volume').value, 10);
    music.on = music.volume > 0;
    applyMusic();
  };
  $('music-volume').onchange = () => L.setSettings({ musicOn: music.on, musicVolume: music.volume });
}

function applyMusic() {
  bgm.volume = Math.pow(music.volume / 100, 2); // courbe plus naturelle à l'oreille
  $('music').classList.toggle('off', !music.on);
  $('btn-music').setAttribute('aria-label', music.on ? 'Couper la musique' : 'Activer la musique');
  if (music.on && !gamePlaying && appShown) bgm.play().catch(() => {});
  else bgm.pause();
}

// Fondu doux (pause quand le jeu démarre, reprise quand il se ferme)
let gamePlaying = false;
let fadeTimer = null;
function fadeMusic(toPlay) {
  gamePlaying = !toPlay;
  clearInterval(fadeTimer);
  if (!toPlay) { bgm.pause(); return; }   // Minecraft démarre : silence immédiat (la fenêtre va se cacher)
  if (!music.on) return;
  // Retour au launcher : la musique revient en fondu (minuterie, fonctionne même fenêtre cachée)
  const target = Math.pow(music.volume / 100, 2), t0 = Date.now();
  bgm.volume = 0; bgm.play().catch(() => {});
  fadeTimer = setInterval(() => {
    const k = Math.min(1, (Date.now() - t0) / 1500);
    bgm.volume = target * k;
    if (k >= 1) clearInterval(fadeTimer);
  }, 50);
}

// ── Décor : lucioles et effet de profondeur ──────────────────
function makeFireflies() {
  const box = $('flies');
  for (let i = 0; i < 18; i++) {
    const f = document.createElement('div');
    f.className = 'fly' + (i % 4 === 0 ? ' pink' : '') + (i % 3 === 0 ? ' small' : '');
    f.style.left = (4 + Math.random() * 92) + '%';
    f.style.top = (50 + Math.random() * 46) + '%';
    f.style.animationDuration = (6 + Math.random() * 8) + 's';
    f.style.animationDelay = -(Math.random() * 12) + 's';
    box.appendChild(f);
  }
  // Étoiles qui scintillent dans la moitié haute du ciel
  const stars = $('stars');
  const colors = ['#FFFFFF', '#FFFFFF', '#FFE9F0', '#FFF6D8', '#D9E4FF'];
  for (let i = 0; i < 40; i++) {
    const s = document.createElement('div');
    const size = i < 8 ? 3 : 2 + Math.floor(Math.random() * 2);
    s.className = 'star' + (i < 8 ? ' big' : '');
    s.style.width = s.style.height = size + 'px';
    s.style.left = (Math.random() * 100) + '%';
    s.style.top = (Math.pow(Math.random(), 1.4) * 50) + '%';
    s.style.background = colors[i % colors.length];
    s.style.animationDuration = (2 + Math.random() * 5) + 's';
    s.style.animationDelay = -(Math.random() * 6) + 's';
    stars.appendChild(s);
  }
}

// ── Cycle jour / nuit ────────────────────────────────────────
// Un cycle complet dure CYCLE_MS. Le soleil arrive par le haut, descend et se couche
// derrière les montagnes ; puis la lune arrive par le haut, descend et se couche, etc.
// Le launcher s'ouvre peu avant le coucher du soleil (ton fond d'origine).
const CYCLE_MS = 4 * 60 * 1000;
const START = 0.34;          // position de départ dans le cycle (0 → 1)
const SUNSET = 0.40;         // instant où le soleil touche l'horizon (comme ton fond)
const HORIZON = 79.9;        // hauteur de l'horizon dans le décor (en %)
let dayNight = true;
let perfMode = false;

// Hauteur « lumineuse » du ciel au fil du cycle (1 = plein jour, 0 = coucher, -1 = nuit noire)
const LIGHT = [[0, .65], [.10, .95], [.25, .55], [.40, .03], [.46, -.15], [.55, -.45], [.72, -1], [.88, -.5], [.94, -.15], [.97, .05], [1, .65]];
function light(p) {
  for (let i = 1; i < LIGHT.length; i++) if (p <= LIGHT[i][0]) {
    const [p0, a] = LIGHT[i - 1], [p1, b] = LIGHT[i], t = (p - p0) / (p1 - p0);
    return a + (b - a) * (t * t * (3 - 2 * t));
  }
  return LIGHT[0][1];
}
// Trajet d'un astre sur sa moitié de cycle (q de 0 à 1) : arrive du haut, touche l'horizon à 80 %, disparaît
function body(q) {
  const top = -22;                                   // au-dessus du ciel visible
  if (q <= 0.8) { const t = q / 0.8; return top + (HORIZON - top) * (t * (2 - t) * 0.35 + t * 0.65); }
  return HORIZON + (q - 0.8) / 0.2 * 32;             // passe sous les montagnes
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
// Couleurs du ciel selon la hauteur du soleil (1 = midi, 0 = horizon, -1 = minuit)
const SKY = [
  [-1.0, ['#04061a', '#0a1134', '#1a2552', '#1f2a5a']],
  [-0.45, ['#060a20', '#10183c', '#233062', '#2a3468']],
  [-0.15, ['#160f3a', '#3e2560', '#7a3e6a', '#844670']],
  [0.03, ['#34225c', '#9d4963', '#de7f63', '#e58963']],
  [0.22, ['#3b3f8f', '#b56a86', '#f4a877', '#f7b07c']],
  [0.5, ['#3a62c6', '#7ea8e6', '#f2d6b4', '#f6dcb8']],
  [1.0, ['#2f6fd6', '#6fa8ec', '#b9ddfb', '#c4e3fc']]
].map(([h, c]) => [h, c.map(hex)]);
// Réglages des montagnes et des nuages : [luminosité, saturation, teinte, nuages lum., nuages sat.]
const LAND = [[-1, [.36, .75, 20, .38, .7]], [-.45, [.42, .8, 15, .45, .75]], [-.15, [.68, .95, 0, .72, .95]], [.03, [1, 1, 0, 1, 1]],
  [.22, [1.08, .95, -8, 1.12, .9]], [.5, [1.2, .82, -22, 1.35, .6]], [1, [1.28, .76, -30, 1.45, .5]]];

const lerp = (a, b, t) => a + (b - a) * t;
function sample(table, h) {
  for (let i = 1; i < table.length; i++) {
    if (h <= table[i][0]) {
      const [h0, v0] = table[i - 1], [h1, v1] = table[i];
      const t = (h - h0) / (h1 - h0);
      return v0.map((v, k) => Array.isArray(v) ? v.map((x, j) => lerp(x, v1[k][j], t)) : lerp(v, v1[k], t));
    }
  }
  return table[table.length - 1][1];
}
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const rgb = (c) => `rgb(${c.map(Math.round).join(',')})`;

function dayNightVars(now) {
  const p = dayNight && !perfMode ? (START + now / CYCLE_MS) % 1 : SUNSET;
  const h = light(p);
  const v = {};
  const sky = sample(SKY, h);
  ['--s0', '--s1', '--s2', '--s3'].forEach((k, i) => { v[k] = rgb(sky[i]); });
  const [mb, ms, mh, cb, cs] = sample(LAND, h);
  Object.assign(v, { '--mb': mb.toFixed(3), '--ms': ms.toFixed(3), '--mh': mh.toFixed(1) + 'deg', '--cb': cb.toFixed(3), '--cs': cs.toFixed(3) });

  // Soleil : première moitié du cycle (normalisée pour toucher l'horizon à SUNSET)
  const qs = p < 0.5 ? (p / SUNSET) * 0.8 : 2;
  const sy = qs <= 1 ? body(qs) : 200;
  const sunAlt = clamp((HORIZON - sy) / 70);          // 0 à l'horizon, 1 tout en haut
  v['--sy'] = sy.toFixed(2) + '%';
  v['--sx'] = (50 + 13 * sunAlt).toFixed(2) + '%';
  v['--sd'] = (17 + 16.7 * Math.pow(1 - sunAlt, 2)).toFixed(2) + '%';
  v['--sunf'] = `saturate(${(1 - 0.45 * sunAlt).toFixed(3)}) brightness(${(1 + 0.12 * sunAlt).toFixed(3)})`;
  const sunVis = sy < HORIZON + 22 ? 1 : 0;

  // Lune : seconde moitié du cycle, même trajet
  const qm = p >= 0.5 ? ((p - 0.5) / SUNSET) * 0.8 : 2;
  const my = qm <= 1 ? body(qm) : 200;
  const moonAlt = clamp((HORIZON - my) / 70);
  v['--moy'] = my.toFixed(2) + '%';
  v['--mox'] = (50 + 13 * moonAlt).toFixed(2) + '%';
  v['--mod'] = (10 + 7 * Math.pow(1 - moonAlt, 2)).toFixed(2) + '%';

  // Lumières et ambiance
  v['--glow'] = (sunVis * clamp((h + 0.15) / 0.2)).toFixed(3);
  v['--mglow'] = (my < HORIZON + 15 ? clamp((-h + 0.1) / 0.3) : 0).toFixed(3);
  v['--stars'] = clamp((-h + 0.12) / 0.32).toFixed(3);
  v['--birds'] = clamp((h + 0.02) / 0.15).toFixed(3);
  v['--flies'] = (0.35 + 0.65 * clamp((-h + 0.2) / 0.4)).toFixed(3);
  v['--fog'] = (h > 0 ? lerp(1, 0.45, clamp(h / 0.6)) : lerp(1, 0.3, clamp(-h / 0.4))).toFixed(3);
  return v;
}

// Effet de profondeur : les plans suivent la souris en douceur,
// avec un léger balancement de « caméra » quand elle ne bouge pas.
function setupParallax() {
  const scene = $('scene');
  // Chaque plan est déplacé directement (sans recalculer tout le décor à chaque image)
  const layers = [['.l-sky', 8, 4], ['.l-clouds', 14, 6], ['.l-mid', 20, 8], ['.l-fog', 26, 9], ['.l-front', 34, 12]]
    .map(([sel, fx, fy]) => ({ el: scene.querySelector(sel), fx, fy, last: '' }));
  let tx = 0, ty = 0, cx = 0, cy = 0, lastSky = -1e9, clock = 0, prev = null, running = false;
  const last = {};
  document.querySelector('.main').addEventListener('mousemove', (e) => {
    tx = e.clientX / window.innerWidth * 2 - 1;
    ty = e.clientY / window.innerHeight * 2 - 1;
  });
  const applySky = () => {
    const v = dayNightVars(clock);
    for (const k in v) if (last[k] !== v[k]) { scene.style.setProperty(k, v[k]); last[k] = v[k]; }
  };
  // Le décor ne tourne que s'il est visible : accueil affiché, fenêtre visible, jeu fermé
  const active = () => !document.hidden && !gamePlaying && currentView === 'home' && !perfMode && appShown;
  const frame = (t) => {
    if (!active()) { running = false; prev = null; document.body.classList.add('paused'); applySky(); return; }
    if (prev !== null) clock += Math.min(t - prev, 250);
    prev = t;
    const swayX = Math.sin(clock / 6000) * 0.22, swayY = Math.cos(clock / 8500) * 0.18;
    cx += (tx * 0.8 + swayX - cx) * 0.05;
    cy += (ty * 0.8 + swayY - cy) * 0.05;
    for (const l of layers) {
      const tr = `translate3d(${(-cx * l.fx).toFixed(1)}px,${(-cy * l.fy).toFixed(1)}px,0)`;
      if (tr !== l.last) { l.el.style.transform = tr; l.last = tr; }
    }
    if (clock - lastSky > 250) { lastSky = clock; applySky(); }   // cycle jour / nuit : 4 mises à jour par seconde
    requestAnimationFrame(frame);
  };
  const wake = () => {
    if (running) return;
    if (active()) { running = true; document.body.classList.remove('paused'); requestAnimationFrame(frame); }
    else applySky();
  };
  applySky();
  setInterval(wake, 500);
  document.addEventListener('visibilitychange', wake);
}
