// Son d'ouverture du launcher (réglable dans Paramètres → Launcher)
const q = new URLSearchParams(location.search);
if (q.get('sound') !== '0') {
  const a = document.getElementById('chime');
  a.volume = Math.min(1, Math.max(0, parseFloat(q.get('vol')) || 0.6));
  setTimeout(() => a.play().catch(() => {}), 250); // en même temps que l'apparition du logo
}
