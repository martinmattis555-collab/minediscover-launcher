// Processus principal du launcher MineDiscover (Electron)
const { app, BrowserWindow, ipcMain, shell, safeStorage, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const { Launch, Status } = require('minecraft-java-core');
const auth = require('./auth');
const { watchServer } = require('./watch');
const childProcess = require('child_process');
const { autoUpdater } = require('electron-updater');
const config = require('./config');

const userDir = app.getPath('userData');
const accountFile = path.join(userDir, 'account.dat');
const settingsFile = path.join(userDir, 'settings.json');
const gameDir = path.join(app.getPath('appData'), config.gameFolder);
const packs = require('./packs')({ gameDir, userDir });

let win = null;
let splash = null;
let shown = false;
const SPLASH_MS = 5000; // durée d'affichage du logo au démarrage
let gameRunning = false;

// ── Écran de démarrage : le logo au centre de l'écran, puis le launcher ──
function createSplash() {
  splash = new BrowserWindow({
    width: 520, height: 520, center: true,
    frame: false, transparent: true, hasShadow: false,
    resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true, show: false,
    icon: path.join(__dirname, 'renderer/assets/logo.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  splash.setMenu(null);
  const st = loadSettings();
  splash.loadFile(path.join(__dirname, 'renderer/splash.html'), {
    query: { sound: st.startupSound ? '1' : '0', vol: String(Math.max(0.15, Math.min(1, (st.musicVolume || 40) / 100 + 0.25))) }
  });
  splash.once('ready-to-show', () => { if (splash) splash.show(); });
  splash.on('closed', () => { splash = null; });
}

let splashDone = false, mainReady = false;
function reveal() {
  if (shown || !splashDone || !mainReady || !win || win.isDestroyed()) return;
  shown = true;
  win.show();
  win.focus();
  win.webContents.send('win:shown');
  if (splash && !splash.isDestroyed()) splash.close();
  checkUpdates();
}
ipcMain.handle('win:isShown', () => shown);

// ── Fenêtre ──────────────────────────────────────────────────
function createWindow() {
  createSplash();
  setTimeout(() => { splashDone = true; reveal(); }, SPLASH_MS);

  win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 1100,
    minHeight: 640,
    resizable: true,
    maximizable: true,
    fullscreenable: true,
    frame: false,
    backgroundColor: '#1E0F2E',
    icon: path.join(__dirname, 'renderer/assets/logo.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, 'renderer/index.html'));
  win.once('ready-to-show', () => { mainReady = true; reveal(); });
  win.on('closed', () => { if (splash && !splash.isDestroyed()) splash.close(); });

  // Grand écran : l'interface grossit avec la fenêtre (base 1280×720)
  const fitZoom = () => {
    const [w, h] = win.getContentSize();
    const zoom = Math.max(1, Math.min(w / 1280, h / 720, 2));
    win.webContents.setZoomFactor(zoom);
  };
  win.on('resize', fitZoom);
  win.webContents.on('did-finish-load', fitZoom);
  win.on('maximize', () => win.webContents.send('win:state', { maximized: true }));
  win.on('unmaximize', () => win.webContents.send('win:state', { maximized: false }));

  // F11 = plein écran, Échap = sortir du plein écran
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    else if (input.key === 'Escape' && win.isFullScreen()) { win.setFullScreen(false); e.preventDefault(); }
  });
  // Les liens externes s'ouvrent dans le navigateur, jamais dans le launcher
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// ── Mise à jour automatique (versions publiées sur GitHub) ───
// Uniquement dans la version installée (MineDiscover-Setup.exe)
function checkUpdates() {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) return;
  const send = (data) => win && !win.isDestroyed() && win.webContents.send('update:status', data);
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', (i) => send({ state: 'downloading', version: i.version }));
  autoUpdater.on('download-progress', (p) => send({ state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => send({ state: 'ready', version: i.version }));
  autoUpdater.on('error', () => {}); // pas de connexion, GitHub injoignable… on réessaiera au prochain lancement
  autoUpdater.checkForUpdates().catch(() => {});
}
ipcMain.on('update:install', () => { if (!gameRunning) autoUpdater.quitAndInstall(); });

// Une seule instance du launcher à la fois
// La musique d'ambiance peut démarrer sans clic
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win && shown) { win.show(); win.restore(); win.focus(); } });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}

// ── Petits utilitaires de stockage ───────────────────────────
function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

// Le compte (jetons Microsoft) est chiffré avec le coffre de Windows
function saveAccount(acc) {
  fs.mkdirSync(userDir, { recursive: true });
  const data = JSON.stringify(acc);
  const buf = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(data) : Buffer.from(data);
  fs.writeFileSync(accountFile, buf);
}
function loadAccount() {
  try {
    const buf = fs.readFileSync(accountFile);
    const data = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString();
    return JSON.parse(data);
  } catch { return null; }
}
function clearAccount() { try { fs.unlinkSync(accountFile); } catch {} }

// Ce que l'interface a le droit de connaître du compte (pas les jetons)
function publicProfile(acc) {
  const skin = acc.profile && acc.profile.skins && acc.profile.skins.find(s => s.state === 'ACTIVE');
  return { name: acc.name, uuid: acc.uuid, skinUrl: skin ? skin.url : null, skinData: skin ? skin.base64 || null : null, slim: skin ? skin.variant === 'SLIM' : false };
}

// Messages d'erreur compréhensibles
function authErrorMessage(res) {
  const t = (res && res.errorType) || '';
  const e = String((res && res.error) || '');
  const all = JSON.stringify(res || {});
  if (t === 'network') return 'Pas de connexion Internet.';
  if (/2148916233/.test(all)) return "Ce compte Microsoft n'a pas encore de profil Xbox. Connecte-toi une fois sur xbox.com, puis réessaie.";
  if (/2148916238/.test(all)) return 'Compte mineur : un adulte doit l\'ajouter à une famille Microsoft (account.microsoft.com/family).';
  if (e === 'NO_MINECRAFT_ENTITLEMENTS') return 'Ce compte Microsoft ne possède pas Minecraft Java Edition.';
  if (t === 'mcLogin' || /Invalid app registration|403/i.test(all)) return "Le launcher n'est pas encore autorisé par Mojang (demande en cours). Réessaie après leur réponse.";
  if (e === 'invalid_grant') return 'Ta session a expiré, reconnecte-toi.';
  if (t === 'oauth2' && res.description) return 'Connexion Microsoft refusée : ' + res.description.split('\r')[0];
  return 'La connexion a échoué : ' + (e || 'erreur inconnue');
}

// ── Fenêtre : réduire / fermer / liens ───────────────────────
ipcMain.on('win:minimize', () => win && win.minimize());
ipcMain.on('win:close', () => win && win.close());
ipcMain.on('win:maximize', () => {
  if (!win) return;
  if (win.isFullScreen()) win.setFullScreen(false);
  else if (win.isMaximized()) win.unmaximize();
  else win.maximize();
});
ipcMain.on('open:link', (_e, url) => {
  if (typeof url === 'string' && url.startsWith('https://')) shell.openExternal(url);
});
ipcMain.on('open:gameFolder', () => {
  fs.mkdirSync(gameDir, { recursive: true });
  shell.openPath(gameDir);
});

ipcMain.handle('app:info', () => ({
  name: config.name,
  version: app.getVersion(),
  minecraftVersion: config.minecraftVersion,
  server: config.server.host,
  links: config.links,
  ram: config.ram
}));

// ── Réglages ─────────────────────────────────────────────────
const DEFAULT_SETTINGS = { ram: config.ram.default, musicOn: true, musicVolume: 40, closeOnLaunch: true, startupSound: true, dayNight: true, quitOnDisconnect: true, perfMode: false, uiSounds: true, newsSeen: 0 };
const loadSettings = () => ({ ...DEFAULT_SETTINGS, ...readJSON(settingsFile, {}) });

ipcMain.handle('settings:get', () => loadSettings());
ipcMain.handle('settings:set', (_e, patch) => {
  const s = { ...loadSettings(), ...(patch || {}) };
  s.ram = Math.min(config.ram.max, Math.max(config.ram.min, parseInt(s.ram, 10) || config.ram.default));
  s.musicOn = s.musicOn !== false;
  s.closeOnLaunch = s.closeOnLaunch !== false;
  s.startupSound = s.startupSound !== false;
  s.uiSounds = s.uiSounds !== false;
  s.dayNight = s.dayNight !== false;
  s.quitOnDisconnect = s.quitOnDisconnect !== false;
  s.perfMode = s.perfMode === true;
  s.newsSeen = Math.max(0, parseInt(s.newsSeen, 10) || 0);
  s.musicVolume = Math.min(100, Math.max(0, parseInt(s.musicVolume, 10) || 0));
  fs.mkdirSync(userDir, { recursive: true });
  fs.writeFileSync(settingsFile, JSON.stringify(s, null, 2));
  return s;
});

// ── Packs de ressources ──────────────────────────────────────
ipcMain.handle('packs:search', (_e, q) => packs.search(q || {}));
ipcMain.handle('packs:install', (_e, q) => packs.install(q || {}));
ipcMain.handle('packs:list', (_e, kind) => ({ list: packs.list(kind), fabric: packs.needsFabric() }));
ipcMain.handle('packs:toggle', (_e, q) => packs.toggle(q || {}));
ipcMain.handle('packs:remove', (_e, q) => packs.remove(q || {}));
ipcMain.on('open:packsFolder', (_e, kind) => {
  const dir = packs.dirOf(packs.kindOk(kind) ? kind : 'resourcepack');
  fs.mkdirSync(dir, { recursive: true });
  shell.openPath(dir);
});

// ── Compte Microsoft ─────────────────────────────────────────
// Au démarrage : reprend la session enregistrée (rafraîchit les jetons)
ipcMain.handle('auth:restore', async () => {
  const saved = loadAccount();
  if (!saved || !saved.refresh_token) return { ok: false };
  const res = await auth.refresh(saved);
  if (!res || res.error) {
    if (res && res.errorType === 'network') return { ok: true, profile: publicProfile(saved), offline: true };
    clearAccount();
    return { ok: false };
  }
  saveAccount(res);
  return { ok: true, profile: publicProfile(res) };
});

// Connexion par code : on affiche le code, on ouvre microsoft.com/link,
// puis on attend que le joueur ait validé dans son navigateur.
ipcMain.handle('auth:login', async () => {
  const device = await auth.startDeviceLogin();
  if (device.error) return { ok: false, message: authErrorMessage(device) };
  clipboard.writeText(device.user_code);
  win.webContents.send('auth:code', { code: device.user_code, url: device.verification_uri });
  shell.openExternal(device.verification_uri);
  const res = await auth.finishDeviceLogin(device);
  if (!res) return { ok: false, cancelled: true };
  if (res.error) return { ok: false, message: authErrorMessage(res) };
  saveAccount(res);
  return { ok: true, profile: publicProfile(res) };
});

ipcMain.on('auth:cancel', () => auth.cancelDeviceLogin());
ipcMain.on('auth:copy', (_e, code) => clipboard.writeText(String(code)));

ipcMain.handle('auth:logout', () => { clearAccount(); return { ok: true }; });

// ── Actualités publiées sur le site (Admin → Actualités) ─────
ipcMain.handle('site:news', async () => {
  try {
    const res = await fetch(`${config.site}/ajax.php?a=launcher.news`, {
      headers: { 'User-Agent': `MineDiscoverLauncher/${app.getVersion()}`, Accept: 'application/json' }
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.error) return { error: json.error || `Site injoignable (${res.status})` };
    const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
    const clean = (list) => (Array.isArray(list) ? list : []).slice(0, 30).map((n) => ({
      id: Number(n.id) || 0, type: n.type === 'event' ? 'event' : 'news',
      title: str(n.title, 160), excerpt: str(n.excerpt, 300), body: str(n.body, 6000),
      date: str(n.date, 30), start: str(n.start, 30), end: str(n.end, 30), pinned: !!n.pinned,
      url: /^https:\/\/[^/]*minediscover\.fr\//.test(n.url || '') ? n.url : ''
    }));
    return { news: clean(json.news), events: clean(json.events) };
  } catch {
    return { error: 'Site injoignable.' };
  }
});

// ── Profil sur le site (rôles + Astrals) ─────────────────────
ipcMain.handle('site:profile', async (_e, name) => {
  if (!/^[A-Za-z0-9_]{3,16}$/.test(String(name || ''))) return { error: 'Pseudo invalide.' };
  try {
    const res = await fetch(`${config.site}/ajax.php?a=launcher.profile&name=${encodeURIComponent(name)}`, {
      headers: { 'User-Agent': `MineDiscoverLauncher/${app.getVersion()}`, Accept: 'application/json' }
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.error) return { error: json.error || `Site injoignable (${res.status})` };
    const roles = Array.isArray(json.roles) ? json.roles
      .filter((r) => r && typeof r.label === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(r.color || ''))
      .slice(0, 3).map((r) => ({ label: r.label.slice(0, 24), color: r.color })) : [];
    return { roles, astrals: Number.isFinite(json.astrals) ? json.astrals : null, account: !!json.account };
  } catch {
    return { error: 'Site injoignable.' };
  }
});

// ── Statut du serveur ────────────────────────────────────────
ipcMain.handle('server:status', async () => {
  try {
    const s = await new Status(config.server.host, config.server.port).getStatus();
    if (!s || s.error) return { online: false };
    return { online: true, players: s.playersConnect, max: s.playersMax, ping: s.ms };
  } catch { return { online: false }; }
});

// ── Lancement du jeu ─────────────────────────────────────────
ipcMain.handle('game:launch', async () => {
  if (gameRunning) return { ok: false, message: 'Le jeu est déjà lancé.' };
  let acc = loadAccount();
  if (!acc) return { ok: false, message: "Connecte-toi d'abord avec ton compte Microsoft." };

  // Jetons toujours frais avant de lancer
  const fresh = await auth.refresh(acc);
  if (fresh && !fresh.error) { acc = fresh; saveAccount(acc); }
  else if (!fresh || fresh.errorType !== 'network') return { ok: false, message: authErrorMessage(fresh) };

  const { ram, closeOnLaunch, quitOnDisconnect } = loadSettings();
  const send = (ch, data) => win && !win.isDestroyed() && win.webContents.send(ch, data);
  const launcher = new Launch();
  gameRunning = true;
  let started = false, gameProc = null, stopWatch = () => {};

  // Récupère le processus Java de Minecraft quand la bibliothèque le lance
  const realSpawn = childProcess.spawn;
  childProcess.spawn = function (cmd, args, ...rest) {
    const child = realSpawn.call(this, cmd, args, ...rest);
    if (Array.isArray(args) && args.includes('--quickPlayMultiplayer')) {
      gameProc = child;
      childProcess.spawn = realSpawn;
      if (quitOnDisconnect) {
        stopWatch = watchServer({
          pid: child.pid, host: config.server.host, port: config.server.port,
          onLeave: () => { try { child.kill(); } catch {} }   // « Déconnexion » en jeu → on ferme Minecraft
        });
      }
    }
    return child;
  };
  const restoreSpawn = () => { if (childProcess.spawn !== realSpawn && !gameProc) childProcess.spawn = realSpawn; };

  launcher.on('progress', (done, total) => send('game:progress', { step: 'download', done, total }));
  launcher.on('check', (done, total) => send('game:progress', { step: 'check', done, total }));
  launcher.on('extract', () => send('game:progress', { step: 'extract' }));
  launcher.on('data', (line) => {
    // Premières lignes du jeu = Minecraft démarre
    if (!started) {
      started = true;
      send('game:started');
      // Le launcher se cache quand le jeu démarre
      // et réapparaît quand on quitte Minecraft
      if (win) {
        win.webContents.setAudioMuted(true);   // aucun son du launcher pendant le jeu
        if (closeOnLaunch) win.hide(); else win.minimize();
      }
    }
  });
  launcher.on('close', () => {
    gameRunning = false;
    stopWatch(); restoreSpawn();
    if (win) win.webContents.setAudioMuted(false);
    // Minecraft fermé : le launcher réapparaît
    send('game:closed');
    if (win) { win.show(); win.restore(); win.focus(); }
  });
  launcher.on('error', (err) => {
    gameRunning = false;
    stopWatch(); childProcess.spawn = realSpawn;
    if (win) win.webContents.setAudioMuted(false);
    if (win && !win.isVisible()) win.show();
    send('game:error', { message: (err && (err.message || err.error)) || String(err) });
  });

  launcher.Launch({
    path: gameDir,
    authenticator: acc,
    version: config.minecraftVersion,
    detached: false,
    timeout: 15000,
    downloadFileMultiple: 10,
    verify: false,
    // Fabric seulement si le joueur a des mods (ou des shaders) activés ; sinon Minecraft vanilla
    loader: { type: 'fabric', build: 'latest', enable: packs.needsFabric() },
    java: { type: 'jre' },
    memory: { min: '1G', max: ram + 'G' },
    // Connexion directe au serveur au démarrage (Minecraft 1.20+)
    GAME_ARGS: ['--quickPlayMultiplayer', `${config.server.host}:${config.server.port}`],
    JVM_ARGS: [],
    ignored: ['config', 'logs', 'mods', 'resourcepacks', 'shaderpacks', 'screenshots', 'options.txt', 'servers.dat']
  });

  return { ok: true };
});
