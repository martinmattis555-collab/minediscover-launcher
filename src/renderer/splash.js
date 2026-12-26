// Son d'ouverture du launcher (réglable dans Paramètres → Launcher)
const q = new URLSearchParams(location.search);
if (q.get('sound') !== '0') {
  const a = document.getElementById('chime');
  a.volume = Math.min(1, Math.max(0, parseFloat(q.get('vol')) || 0.6));
  setTimeout(() => a.play().catch(() => {}), 250); // en même temps que l'apparition du logo
}

// Le nom apparaît lettre par lettre
const nameEl = document.getElementById('name');
[...nameEl.dataset.text].forEach((ch, i) => {
  const s = document.createElement('span');
  s.textContent = ch;
  if (i >= 4) s.className = 'g';
  s.style.animationDelay = (0.9 + i * 0.055) + 's';
  nameEl.append(s);
});
