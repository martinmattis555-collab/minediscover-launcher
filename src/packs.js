// Packs de ressources : recherche sur Modrinth, installation, liste, activation
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const API = 'https://api.modrinth.com/v2';
const HEADERS = { 'User-Agent': 'martinmattis555-collab/minediscover-launcher (MineDiscover)' };

module.exports = function createPacks({ gameDir, userDir }) {
  const packsDir = path.join(gameDir, 'resourcepacks');
  const optionsFile = path.join(gameDir, 'options.txt');
  const metaFile = path.join(userDir, 'packs.json');

  const readMeta = () => { try { return JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch { return {}; } };
  const writeMeta = (m) => { fs.mkdirSync(userDir, { recursive: true }); fs.writeFileSync(metaFile, JSON.stringify(m, null, 2)); };

  // Un nom de fichier sûr, sans dossier ni caractères bizarres
  const safeName = (name) => {
    const base = path.basename(String(name || '')).replace(/[^\w.\- ()+[\]]/g, '_');
    return base && base !== '.' && base !== '..' ? base : null;
  };

  // ── options.txt de Minecraft : ligne resourcePacks:["vanilla","file/xxx.zip"] ──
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
    // Minecraft garde aussi une liste des packs « incompatibles » acceptés
    const j = lines.findIndex((l) => l.startsWith('incompatibleResourcePacks:'));
    if (j < 0) lines.splice(1, 0, 'incompatibleResourcePacks:[]');
    fs.mkdirSync(gameDir, { recursive: true });
    fs.writeFileSync(optionsFile, lines.filter((l, k) => l !== '' || k < lines.length - 1).join('\n') + '\n');
  }
  function setActive(file, on) {
    const id = 'file/' + file;
    let list = readActive().filter((p) => p !== id);
    if (!list.includes('vanilla')) list.unshift('vanilla');
    if (on) list.push(id); // en dernier = priorité la plus haute
    writeActive(list);
  }

  // ── Recherche ──
  async function search({ query = '', offset = 0 } = {}) {
    const params = new URLSearchParams({
      query: String(query).slice(0, 100),
      facets: JSON.stringify([['project_type:resourcepack'], [`versions:${config.minecraftVersion}`]]),
      index: query ? 'relevance' : 'downloads',
      offset: String(Math.max(0, offset | 0)),
      limit: '24'
    });
    try {
      const res = await fetch(`${API}/search?${params}`, { headers: HEADERS });
      if (!res.ok) return { error: `Modrinth a répondu ${res.status}` };
      const json = await res.json();
      const installed = new Set(Object.values(readMeta()).map((m) => m.projectId));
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

  // ── Installation ──
  async function install(hit) {
    const id = String(hit && hit.id || '');
    if (!/^[A-Za-z0-9]+$/.test(id)) return { error: 'Pack invalide.' };
    try {
      const q = new URLSearchParams({ game_versions: JSON.stringify([config.minecraftVersion]), include_changelog: 'false' });
      const res = await fetch(`${API}/project/${id}/version?${q}`, { headers: HEADERS });
      if (!res.ok) return { error: `Modrinth a répondu ${res.status}` };
      const versions = await res.json();
      const version = versions.find((v) => v.version_type === 'release') || versions[0];
      if (!version) return { error: `Pas de version de ce pack pour Minecraft ${config.minecraftVersion}.` };
      const file = version.files.find((f) => f.primary) || version.files[0];
      if (!file || !/^https:\/\/cdn\.modrinth\.com\//.test(file.url)) return { error: 'Fichier introuvable.' };
      const name = safeName(file.filename);
      if (!name || !/\.zip$/i.test(name)) return { error: "Ce pack n'est pas un fichier .zip." };

      const dl = await fetch(file.url, { headers: HEADERS });
      if (!dl.ok) return { error: 'Téléchargement impossible.' };
      const buf = Buffer.from(await dl.arrayBuffer());
      const sha1 = crypto.createHash('sha1').update(buf).digest('hex');
      if (file.hashes && file.hashes.sha1 && file.hashes.sha1 !== sha1) return { error: 'Fichier corrompu, réessaie.' };

      fs.mkdirSync(packsDir, { recursive: true });
      // Remplace une ancienne version du même pack
      const meta = readMeta();
      for (const [f, m] of Object.entries(meta)) {
        if (m.projectId === id && f !== name) { try { fs.unlinkSync(path.join(packsDir, f)); } catch {} setActive(f, false); delete meta[f]; }
      }
      fs.writeFileSync(path.join(packsDir, name), buf);
      meta[name] = { projectId: id, title: String(hit.title || name).slice(0, 120), icon: hit.icon || null, author: String(hit.author || '').slice(0, 60) };
      writeMeta(meta);
      setActive(name, true);
      return { ok: true, list: list() };
    } catch { return { error: 'Impossible de joindre Modrinth. Vérifie ta connexion internet.' }; }
  }

  // ── Mes packs ──
  function list() {
    let files = [];
    try { files = fs.readdirSync(packsDir, { withFileTypes: true }); } catch {}
    const meta = readMeta();
    const active = readActive();
    return files
      .filter((d) => (d.isFile() && /\.zip$/i.test(d.name)) || d.isDirectory())
      .map((d) => {
        const m = meta[d.name] || {};
        const pos = active.indexOf('file/' + d.name);
        return { file: d.name, title: m.title || d.name.replace(/\.zip$/i, ''), icon: m.icon || null, author: m.author || '', active: pos >= 0, order: pos };
      })
      .sort((a, b) => (b.active - a.active) || (b.order - a.order) || a.title.localeCompare(b.title));
  }

  function toggle(file, on) {
    const name = safeName(file);
    if (!name || !fs.existsSync(path.join(packsDir, name))) return { error: 'Pack introuvable.' };
    setActive(name, !!on);
    return { ok: true, list: list() };
  }

  function remove(file) {
    const name = safeName(file);
    if (!name) return { error: 'Pack introuvable.' };
    const p = path.join(packsDir, name);
    try { fs.rmSync(p, { recursive: true, force: true }); } catch {}
    setActive(name, false);
    const meta = readMeta(); delete meta[name]; writeMeta(meta);
    return { ok: true, list: list() };
  }

  return { search, install, list, toggle, remove, packsDir };
};
