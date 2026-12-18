// Surveille la connexion de Minecraft au serveur.
// Quand le joueur clique sur « Déconnexion » en jeu, Minecraft coupe sa connexion au serveur :
// on le détecte et on ferme le jeu, ce qui fait réapparaître le launcher.
const { execFile } = require('child_process');
const dns = require('dns').promises;

// Toutes les adresses IP possibles du serveur (enregistrement SRV compris)
async function serverIps(host, port) {
  const ips = new Set();
  const targets = [{ name: host, port }];
  try {
    const srv = await dns.resolveSrv(`_minecraft._tcp.${host}`);
    srv.forEach((r) => targets.push({ name: r.name, port: r.port }));
  } catch {}
  for (const t of targets) {
    try { (await dns.lookup(t.name, { all: true })).forEach((a) => ips.add(a.address.replace(/^::ffff:/, ''))); } catch {}
  }
  return ips;
}

// Connexions TCP établies d'un processus (Windows : netstat -ano)
function connections(pid) {
  return new Promise((resolve) => {
    execFile('netstat', ['-ano', '-p', 'TCP'], { windowsHide: true, timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
      if (err) return resolve(null);
      const list = [];
      for (const line of String(out).split(/\r?\n/)) {
        const p = line.trim().split(/\s+/);
        if (p.length < 5 || p[0] !== 'TCP' || p[3] !== 'ESTABLISHED' || p[4] !== String(pid)) continue;
        const remote = p[2];
        const ip = remote.slice(0, remote.lastIndexOf(':')).replace(/^\[|\]$/g, '').replace(/^::ffff:/, '');
        list.push(ip);
      }
      resolve(list);
    });
  });
}

/**
 * Lance la surveillance. onLeave() est appelé quand le joueur a quitté le serveur
 * (après y avoir été connecté). Renvoie une fonction pour arrêter la surveillance.
 */
function watchServer({ pid, host, port, onLeave }) {
  if (process.platform !== 'win32' || !pid) return () => {};
  let stopped = false, wasConnected = false, misses = 0, ips = new Set(), timer;
  const tick = async () => {
    if (stopped) return;
    if (!ips.size) ips = await serverIps(host, port);
    const list = await connections(pid);
    if (stopped) return;
    if (list) {
      const onServer = list.some((ip) => ips.has(ip));
      if (onServer) { wasConnected = true; misses = 0; }
      else if (wasConnected && ++misses >= 2) { stopped = true; onLeave(); return; }  // ~4 s sans connexion
    }
    timer = setTimeout(tick, 2000);
  };
  timer = setTimeout(tick, 5000);
  return () => { stopped = true; clearTimeout(timer); };
}

module.exports = { watchServer };
