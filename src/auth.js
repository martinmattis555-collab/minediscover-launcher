// Connexion Microsoft (plateforme d'identité Microsoft, comptes personnels)
// 1. Fenêtre de connexion Microsoft → code (avec PKCE)
// 2. Code → jetons Microsoft
// 3. Jetons → Xbox Live → Minecraft (étapes faites par minecraft-java-core)
const { BrowserWindow, session } = require('electron');
const crypto = require('crypto');
const { Microsoft } = require('minecraft-java-core');
const config = require('./config');

const AUTHORITY = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const SCOPE = 'XboxLive.signin offline_access';
const { clientId, redirectUri } = config.microsoft;

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// Ouvre la fenêtre de connexion et renvoie le code, ou null si annulé
function askCode() {
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  const url = `${AUTHORITY}/authorize?` + new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: SCOPE,
    prompt: 'select_account',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state
  });

  const loginSession = session.fromPartition(`login-${Date.now()}`);
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 520, height: 680, resizable: false, center: true,
      title: 'Connexion Microsoft',
      autoHideMenuBar: true,
      webPreferences: { session: loginSession, contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    let done = false;
    const finish = (res) => {
      if (done) return;
      done = true;
      resolve(res);
      if (!win.isDestroyed()) win.close();
      loginSession.clearStorageData().catch(() => {});
    };
    const check = (navUrl) => {
      if (!navUrl || !navUrl.startsWith(redirectUri)) return;
      const params = new URL(navUrl).searchParams;
      if (params.get('state') !== state) return finish({ error: 'state' });
      if (params.get('error')) return finish({ error: params.get('error'), description: params.get('error_description') });
      finish({ code: params.get('code'), verifier });
    };
    win.webContents.on('will-redirect', (_e, u) => check(u));
    win.webContents.on('will-navigate', (_e, u) => check(u));
    win.webContents.on('did-navigate', (_e, u) => check(u));
    win.on('closed', () => finish(null));
    win.loadURL(url);
  });
}

async function tokenRequest(params) {
  try {
    const res = await fetch(`${AUTHORITY}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, scope: SCOPE, ...params })
    });
    const json = await res.json();
    if (json.error) return { error: json.error, errorType: 'oauth2', description: json.error_description };
    return json;
  } catch (err) {
    return { error: err.message, errorType: 'network' };
  }
}

// Jetons Microsoft → compte Minecraft complet (via minecraft-java-core)
async function toMinecraft(oauth2) {
  try {
    return await new Microsoft(clientId).getAccount(oauth2);
  } catch (err) {
    return { error: err.message, errorType: 'network' };
  }
}

// ── Connexion par code (dans le vrai navigateur du joueur) ────
// Plus fiable que la fenêtre intégrée : le joueur va sur microsoft.com/link
// et tape le code affiché par le launcher.
let cancelFlag = false;
function cancelDeviceLogin() { cancelFlag = true; }

async function startDeviceLogin() {
  try {
    const res = await fetch(`${AUTHORITY}/devicecode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, scope: SCOPE })
    });
    const json = await res.json();
    if (json.error) return { error: json.error, errorType: 'oauth2', description: json.error_description };
    return json; // user_code, device_code, verification_uri, interval, expires_in
  } catch (err) {
    return { error: err.message, errorType: 'network' };
  }
}

async function finishDeviceLogin(device) {
  cancelFlag = false;
  let wait = (device.interval || 5) * 1000;
  const deadline = Date.now() + (device.expires_in || 900) * 1000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, wait));
    if (cancelFlag) return false;
    const t = await tokenRequest({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: device.device_code });
    if (!t.error) return toMinecraft(t);
    if (t.error === 'authorization_pending') continue;
    if (t.error === 'slow_down') { wait += 5000; continue; }
    if (t.errorType === 'network') continue;
    return t; // refusé, expiré…
  }
  return { error: 'expired_token', errorType: 'oauth2', description: 'Le code a expiré, recommence.' };
}

async function login() {
  const r = await askCode();
  if (!r) return false;
  if (r.error) return { error: r.error, errorType: 'oauth2', description: r.description };
  const oauth2 = await tokenRequest({ grant_type: 'authorization_code', code: r.code, redirect_uri: redirectUri, code_verifier: r.verifier });
  if (oauth2.error) return oauth2;
  return toMinecraft(oauth2);
}

// Garde la session valide : re-demande des jetons si celui de Minecraft expire bientôt
async function refresh(acc) {
  if (!acc || !acc.refresh_token) return { error: 'no_account', errorType: 'oauth2' };
  const stillValid = Date.now() < (acc.meta && acc.meta.access_token_expires_in) - 2 * 3600 * 1000;
  if (stillValid) {
    const profile = await new Microsoft(clientId).getProfile({ access_token: acc.access_token }).catch((e) => ({ error: e.message }));
    if (profile && !profile.error) acc.profile = { skins: profile.skins, capes: profile.capes };
    return acc;
  }
  const oauth2 = await tokenRequest({ grant_type: 'refresh_token', refresh_token: acc.refresh_token });
  if (oauth2.error) return oauth2;
  return toMinecraft(oauth2);
}

module.exports = { login, refresh, startDeviceLogin, finishDeviceLogin, cancelDeviceLogin };
