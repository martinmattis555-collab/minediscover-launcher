// Contenu ajouté par le joueur, depuis Modrinth :
//   - packs de ressources (resourcepacks/, activés dans options.txt)
//   - shaders (shaderpacks/, un seul actif, via le mod Iris)
//   - mods « côté joueur » (mods/, chargés par Fabric) : compatibles avec un serveur vanilla
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const API = 'https://api.modrinth.com/v2';
const HEADERS = { 'User-Agent': 'martinmattis555-collab/minediscover-launcher (MineDiscover)' };
const IRIS = 'YL57xq9U'; // projet Modrinth « Iris Shaders » (nécessaire pour les shaders)
const MC = config.minecraftVersion;

const KINDS = {
  resourcepack: { dir: 'resourcepacks', ext: /\.zip$/i, label: 'pack',
    facets: [['project_type:resourcepack'], [`versions:${MC}`]] },
  shader: { dir: 'shaderpacks', ext: /\.zip$/i, label: 'shader',
    facets: [['project_type:shader'], [`versions:${MC}`], ['categories:iris']] },
  // Mods Fabric qui tournent côté joueur et n'ont pas besoin d'être installés sur le serveur
  mod: { dir: 'mods', ext: /\.jar$/i, label: 'mod', loaders: ['fabric'],
    facets: [['project_type:mod'], ['categories:fabric'], [`versions:${MC}`],
      ['client_side:required', 'client_side:optional'], ['server_side:optional', 'server_side:unsupported']] }
};

module.exports = function createPacks({ gameDir, userDir }) {
  const dirOf = (kind) => path.join(gameDir, KINDS[kind].dir);
  const optionsFile = path.join(gameDir, 'options.txt');
  const irisFile = path.join(gameDir, 'config', 'iris.properties');
  const metaFile = path.join(userDir, 'packs.json');

  // Métadonnées : { resourcepack: {fichier: {...}}, shader: {...}, mod: {...} }
  function readMeta() {
    let m = {};
    try { m = JSON.parse(fs.readFileSync(metaFile, 'utf8')) || {}; } catch {}
    if (!m.resourcepack && !m.shader && !m.mod) m = { resourcepack: m }; // ancien format
    for (const k of Object.keys(KINDS)) m[k] = m[k] || {};
    return m;
  }
  const writeMeta = (m) => { fs.mkdirSync(userDir, { recursive: true }); fs.writeFileSync(metaFile, JSON.stringify(m, null, 2)); };

  // Un nom de fichier sûr, sans dossier ni caractères bizarres
  const safeName = (name) => {
    const base = path.basename(String(name || '')).replace(/[^\w.\- ()+[\]]/g, '_');
    return base && base !== '.' && base !== '..' ? base : null;
  };
  const kindOk = (kind) => Object.prototype.hasOwnProperty.call(KINDS, kind);

  // ── Packs de ressources : options.txt → resourcePacks:["vanilla","file/xxx.zip"] ──
  function readActive() {
    try {
      const line = fs.readFileSync(optionsFile, 'utf8').split(/\r?\n/).find((l) => l.startsWith('resourcePacks:'));
      return line ? JSON.parse(line.slice('resourcePacks:'.length)) : ['vanilla'];
    } catch { return ['vanilla']; }
  }
  function writeActive(list) {
    let lines = [];
    try { lines = fs.readFileSync(optionsFile, 'utf8').split(/\r?\n/); } catch {}
    const value = 'resourcePacks:' + JSON.stringify(list);
    const i = lines.findIndex((l) => l.startsWith('resourcePacks:'));
    if (i >= 0) lines[i] = value; else lines.unshift(value);
    if (lines.findIndex((l) => l.startsWith('incompatibleResourcePacks:')) < 0) lines.splice(1, 0, 'incompatibleResourcePacks:[]');
    fs.mkdirSync(gameDir, { recursive: true });
    fs.writeFileSync(optionsFile, lines.filter((l, k) => l !== '' || k < lines.length - 1).join('\n') + '\n');
  }
  function setPackActive(file, on) {
    const id = 'file/' + file;
    const list = readActive().filter((p) => p !== id);
    if (!list.includes('vanilla')) list.unshift('vanilla');
    if (on) list.push(id); // en dernier = priorité la plus haute
    writeActive(list);
  }

  // ── Shaders : config/iris.properties → shaderPack=xxx.zip + enableShaders=true ──
  function readIris() {
    const o = {};
    try {
      for (const l of fs.readFileSync(irisFile, 'utf8').split(/\r?\n/)) {
        const i = l.indexOf('=');
        if (i > 0 && !l.startsWith('#')) o[l.slice(0, i).trim()] = l.slice(i + 1).trim();
      }
    } catch {}
    return o;
  }
  function setShader(file) { // file = null → shaders désactivés
    const o = readIris();
    if (file) o.shaderPack = file;
    o.enableShaders = file ? 'true' : 'false';
    fs.mkdirSync(path.dirname(irisFile), { recursive: true });
    fs.writeFileSync(irisFile, Object.entries(o).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
  }
  const activeShader = () => { const o = readIris(); return o.enableShaders === 'true' ? o.shaderPack || null : null; };

  // ── Mods : activé = xxx.jar, désactivé = xxx.jar.disabled ──
  function modFiles() {
    let files = [];
    try { files = fs.readdirSync(dirOf('mod')); } catch {}
    return files.filter((f) => /\.jar(\.disabled)?$/i.test(f));
  }
  /** Le jeu doit-il être lancé avec Fabric ? (au moins un mod activé) */
  const needsFabric = () => modFiles().some((f) => /\.jar$/i.test(f));

  // ── Recherche ──
  async function search({ kind = 'resourcepack', query = '', offset = 0 } = {}) {
    if (!kindOk(kind)) return { error: 'Type inconnu.' };
    const params = new URLSearchParams({
      query: String(query).slice(0, 100),
      facets: JSON.stringify(KINDS[kind].facets),
      index: query ? 'relevance' : 'downloads',
      offset: String(Math.max(0, offset | 0)),
      limit: '24'
    });
    try {
      const res = await fetch(`${API}/search?${params}`, { headers: HEADERS });
      if (!res.ok) return { error: `Modrinth a répondu ${res.status}` };
      const json = await res.json();
      const installed = new Set(Object.values(readMeta()[kind]).map((m) => m.projectId));
      return {
        total: json.total_hits,
        offset: json.offset,
        hits: json.hits.map((h) => ({
          id: h.project_id, slug: h.slug, title: h.title, description: h.description,
          author: h.author, downloads: h.downloads, icon: h.icon_url || null,
          installed: installed.has(h.project_id)
        }))
      };
    } catch { return { error: 'Impossible de joindre Modrinth. Vérifie ta connexion internet.' }; }
  }

  // ── Téléchargement d'un projet (dernière version compatible) ──
  async function fetchVersion(kind, id) {
    const q = new URLSearchParams({ game_versions: JSON.stringify([MC]), include_changelog: 'false' });
    if (KINDS[kind].loaders) q.set('loaders', JSON.stringify(KINDS[kind].loaders));
    const res = await fetch(`${API}/project/${id}/version?${q}`, { headers: HEADERS });
    if (!res.ok) throw new Error(`Modrinth a répondu ${res.status}`);
    const versions = await res.json();
    return versions.find((v) => v.version_type === 'release') || versions[0] || null;
  }

  async function download(kind, id, info, meta, seen) {
    if (!/^[A-Za-z0-9]+$/.test(id) || seen.has(id)) return null;
    seen.add(id);
    const K = KINDS[kind];
    const version = await fetchVersion(kind, id);
    if (!version) throw new Error(`Pas de version de ce ${K.label} pour Minecraft ${MC}.`);
    const file = version.files.find((f) => f.primary) || version.files[0];
    if (!file || !/^https:\/\/cdn\.modrinth\.com\//.test(file.url)) throw new Error('Fichier introuvable.');
    const name = safeName(file.filename);
    if (!name || !K.ext.test(name)) throw new Error(`Ce ${K.label} n'a pas le bon format de fichier.`);

    const dl = await fetch(file.url, { headers: HEADERS });
    if (!dl.ok) throw new Error('Téléchargement impossible.');
    const buf = Buffer.from(await dl.arrayBuffer());
    const sha1 = crypto.createHash('sha1').update(buf).digest('hex');
    if (file.hashes && file.hashes.sha1 && file.hashes.sha1 !== sha1) throw new Error('Fichier corrompu, réessaie.');

    const dir = dirOf(kind);
    fs.mkdirSync(dir, { recursive: true });
    // Remplace une ancienne version du même projet
    for (const [f, m] of Object.entries(meta[kind])) {
      if (m.projectId === id && f !== name) {
        for (const old of [f, f + '.disabled']) { try { fs.unlinkSync(path.join(dir, old)); } catch {} }
        if (kind === 'resourcepack') setPackActive(f, false);
        delete meta[kind][f];
      }
    }
    try { fs.unlinkSync(path.join(dir, name + '.disabled')); } catch {}
    fs.writeFileSync(path.join(dir, name), buf);

    // Titre et icône : ceux de la recherche, sinon ceux du projet (dépendances)
    if (!info) {
      try {
        const p = await (await fetch(`${API}/project/${id}`, { headers: HEADERS })).json();
        info = { title: p.title, icon: p.icon_url, author: '', dep: true };
      } catch { info = { title: name, dep: true }; }
    }
    meta[kind][name] = { projectId: id, title: String(info.title || name).slice(0, 120), icon: info.icon || null,
      author: String(info.author || '').slice(0, 60), dep: !!info.dep };

    // Mods : installe aussi les mods obligatoires dont il dépend (Fabric API, Sodium…)
    if (kind === 'mod') {
      const have = new Set(Object.values(meta.mod).map((m) => m.projectId));
      for (const d of version.dependencies || []) {
        if (d.dependency_type === 'required' && d.project_id && !have.has(d.project_id)) await download('mod', d.project_id, null, meta, seen);
      }
    }
    return name;
  }

  // ── Installation ──
  async function install({ kind = 'resourcepack', hit } = {}) {
    if (!kindOk(kind)) return { error: 'Type inconnu.' };
    const id = String((hit && hit.id) || '');
    if (!/^[A-Za-z0-9]+$/.test(id)) return { error: 'Élément invalide.' };
    const meta = readMeta();
    try {
      const name = await download(kind, id, { title: hit.title, icon: hit.icon, author: hit.author }, meta, new Set());
      if (kind === 'resourcepack') setPackActive(name, true);
      if (kind === 'shader') {
        // Les shaders ont besoin du mod Iris (et de Sodium, installé avec lui)
        const haveIris = Object.values(meta.mod).some((m) => m.projectId === IRIS);
        if (!haveIris) await download('mod', IRIS, null, meta, new Set());
        setShader(name);
      }
      writeMeta(meta);
      return { ok: true, list: list(kind), fabric: needsFabric() };
    } catch (e) {
      writeMeta(meta);
      const msg = String((e && e.message) || '');
      return { error: /Modrinth|version|Fichier|format|Téléchargement/.test(msg) ? msg : 'Impossible de joindre Modrinth. Vérifie ta connexion internet.' };
    }
  }

  // ── Liste de ce qui est installé ──
  function list(kind = 'resourcepack') {
    if (!kindOk(kind)) return [];
    const meta = readMeta()[kind];
    const dir = dirOf(kind);
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch {}
    const item = (file, active, order = 0) => {
      const m = meta[file] || {};
      return { file, title: m.title || file.replace(/\.(zip|jar)$/i, ''), icon: m.icon || null, author: m.author || '', dep: !!m.dep, active, order };
    };
    let out;
    if (kind === 'mod') {
      out = modFiles().map((f) => item(f.replace(/\.disabled$/i, ''), !/\.disabled$/i.test(f)));
    } else if (kind === 'shader') {
      const cur = activeShader();
      out = entries.filter((d) => (d.isFile() && /\.zip$/i.test(d.name)) || d.isDirectory()).map((d) => item(d.name, d.name === cur));
    } else {
      const active = readActive();
      out = entries.filter((d) => (d.isFile() && /\.zip$/i.test(d.name)) || d.isDirectory())
        .map((d) => { const pos = active.indexOf('file/' + d.name); return item(d.name, pos >= 0, pos); });
    }
    return out.sort((a, b) => (b.active - a.active) || (b.order - a.order) || a.title.localeCompare(b.title));
  }

  function toggle({ kind = 'resourcepack', file, on } = {}) {
    if (!kindOk(kind)) return { error: 'Type inconnu.' };
    const name = safeName(file);
    const dir = dirOf(kind);
    if (!name) return { error: 'Introuvable.' };
    if (kind === 'mod') {
      const a = path.join(dir, name), b = a + '.disabled';
      try { if (on && fs.existsSync(b)) fs.renameSync(b, a); else if (!on && fs.existsSync(a)) fs.renameSync(a, b); }
      catch { return { error: 'Impossible de modifier ce mod (le jeu est peut-être ouvert).' }; }
    } else {
      if (!fs.existsSync(path.join(dir, name))) return { error: 'Introuvable.' };
      if (kind === 'shader') setShader(on ? name : null); else setPackActive(name, !!on);
    }
    return { ok: true, list: list(kind), fabric: needsFabric() };
  }

  function remove({ kind = 'resourcepack', file } = {}) {
    if (!kindOk(kind)) return { error: 'Type inconnu.' };
    const name = safeName(file);
    if (!name) return { error: 'Introuvable.' };
    const dir = dirOf(kind);
    for (const f of [name, name + '.disabled']) { try { fs.rmSync(path.join(dir, f), { recursive: true, force: true }); } catch {} }
    if (kind === 'resourcepack') setPackActive(name, false);
    if (kind === 'shader' && activeShader() === name) setShader(null);
    const meta = readMeta(); delete meta[kind][name]; writeMeta(meta);
    return { ok: true, list: list(kind), fabric: needsFabric() };
  }

  return { search, install, list, toggle, remove, needsFabric, dirOf, kindOk };
};
