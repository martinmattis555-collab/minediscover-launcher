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
  $('server-ip').textContent = info.server;
  $('app-version').textContent = info.version;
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

document.querySelectorAll('.nav[data-view]').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('.nav[data-view]').forEach((b) => b.classList.toggle('active', b === btn));
    $('view-home').hidden = btn.dataset.view !== 'home';
    $('view-settings').hidden = btn.dataset.view !== 'settings';
  };
});

document.querySelectorAll('[data-link]').forEach((a) => {
  a.onclick = (e) => { e.preventDefault(); L.openLink(a.dataset.link); };
});

function setupLinks(links) {
  if (links.website) { $('link-website').hidden = false; $('link-website').onclick = () => L.openLink(links.website); }
  if (links.discord) { $('link-discord').hidden = false; $('link-discord').onclick = () => L.openLink(links.discord); }
}

// ── Statut du serveur ────────────────────────────────────────
async function refreshStatus() {
  const s = await L.serverStatus();
  const el = $('status');
  el.classList.toggle('online', s.online);
  el.classList.toggle('offline', !s.online);
  $('status-text').textContent = s.online ? `En ligne · ${s.players} / ${s.max} joueurs` : 'Serveur hors ligne';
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
  showSkin(p);
}

// Skin du joueur en 3D (bibliothèque skinview3d)
function showSkin(p) {
  if (!p || !p.skinUrl || !window.skinview3d) { $('skin-wrap').hidden = true; return; }
  try {
    if (!skinViewer) {
      skinViewer = new skinview3d.SkinViewer({ canvas: $('skin'), width: 300, height: 420 });
      skinViewer.autoRotate = true;
      skinViewer.autoRotateSpeed = 0.6;
      skinViewer.animation = new skinview3d.IdleAnimation();
      skinViewer.zoom = 0.85;
    }
    skinViewer.loadSkin(p.skinUrl, { model: p.slim ? 'slim' : 'default' })
      .then(() => { $('skin-wrap').hidden = false; })
      .catch(() => { $('skin-wrap').hidden = true; });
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
}

// ── Jouer ────────────────────────────────────────────────────
$('btn-play').onclick = async () => {
  if (busy) return;
  if (!profile) return login();
  busy = true;
  $('btn-play').disabled = true;
  $('btn-play').textContent = 'LANCEMENT…';
  $('loading').hidden = false;
  $('loading-text').textContent = 'Préparation du jeu…';
  setProgress('Vérification des fichiers…', 0);
  const res = await L.launch();
  if (!res.ok) { endLaunch(); toast(res.message); }
};

L.onProgress(({ step, done, total }) => {
  const pct = total ? Math.round((done / total) * 100) : 0;
  if (step === 'download') {
    setProgress(`Téléchargement de Minecraft… ${pct} % (${mb(done)} / ${mb(total)} Mo)`, pct);
    $('loading-text').textContent = 'Téléchargement des fichiers…';
  } else if (step === 'check') {
    setProgress(`Vérification des fichiers… ${pct} %`, pct);
  } else if (step === 'extract') {
    setProgress('Installation…', 100);
  }
});

L.onStarted(() => {
  fadeMusic(false);
  setProgress('Minecraft est lancé ! Bon jeu sur MineDiscover', 100);
  $('loading-text').textContent = 'Connexion à MineDiscover…';
  $('btn-play').textContent = 'EN JEU';
});

L.onClosed(() => endLaunch());
L.onError(({ message }) => { endLaunch(); toast('Erreur au lancement : ' + message); });

function endLaunch() {
  if (gamePlaying) fadeMusic(true);
  busy = false;
  $('btn-play').disabled = false;
  $('btn-play').textContent = 'JOUER';
  $('loading').hidden = true;
  setProgress('Prêt à jouer', 0);
}

function setProgress(text, pct) {
  $('progress-label').textContent = text;
  $('progress-fill').style.width = pct + '%';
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

// ── Musique d'ambiance ───────────────────────────────────────
const bgm = $('bgm');
let music = { on: true, volume: 40 };

async function setupMusic() {
  const s = await L.getSettings();
  music = { on: s.musicOn !== false, volume: s.musicVolume ?? 40 };
  $('music-volume').value = music.volume;
  applyMusic();
  // Si le système bloque le démarrage automatique, on lance au premier clic
  document.addEventListener('pointerdown', () => { if (music.on && bgm.paused && !gamePlaying) bgm.play().catch(() => {}); }, { once: true });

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
  if (music.on && !gamePlaying) bgm.play().catch(() => {});
  else bgm.pause();
}

// Fondu doux (pause quand le jeu démarre, reprise quand il se ferme)
let gamePlaying = false;
function fadeMusic(toPlay) {
  gamePlaying = !toPlay;
  if (!music.on) return;
  const target = Math.pow(music.volume / 100, 2);
  if (toPlay) { bgm.volume = 0; bgm.play().catch(() => {}); }
  const start = bgm.volume, end = toPlay ? target : 0, t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 1500);
    bgm.volume = start + (end - start) * k;
    if (k < 1) requestAnimationFrame(step); else if (!toPlay) bgm.pause();
  };
  requestAnimationFrame(step);
}

// ── Décor : lucioles et effet de profondeur ──────────────────
function makeFireflies() {
  const box = $('flies');
  for (let i = 0; i < 16; i++) {
    const f = document.createElement('div');
    f.className = 'fly';
    f.style.left = (6 + Math.random() * 90) + '%';
    f.style.top = (45 + Math.random() * 50) + '%';
    f.style.animationDuration = (6 + Math.random() * 7) + 's';
    f.style.animationDelay = -(Math.random() * 10) + 's';
    box.appendChild(f);
  }
}

function setupParallax() {
  const sky = $('sky');
  document.querySelector('.main').addEventListener('mousemove', (e) => {
    const x = e.clientX / window.innerWidth * 2 - 1;
    const y = e.clientY / window.innerHeight * 2 - 1;
    sky.style.transform = `translate(${(-x * 12).toFixed(1)}px, ${(-y * 7).toFixed(1)}px)`;
  });
}
