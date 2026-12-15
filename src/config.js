// ─────────────────────────────────────────────────────────────
//  Réglages du launcher MineDiscover
//  C'est le seul fichier à modifier quand le serveur change.
// ─────────────────────────────────────────────────────────────
module.exports = {
  // Nom affiché et dossier du jeu (%APPDATA%\.minediscover sur Windows)
  name: 'MineDiscover',
  gameFolder: '.minediscover',

  // Serveur
  server: {
    host: 'play.minediscover.fr',
    port: 25565
  },

  // Version de Minecraft (vanilla)
  minecraftVersion: '1.21.8',

  // Application Azure « MineDiscover Launcher »
  // (ID d'application (client) — ce n'est pas un secret)
  microsoft: {
    clientId: '5790a89e-f187-4c45-8bb7-be2f874a118f',
    // Doit être enregistrée dans Azure
    // (Authentification > Applications de bureau et mobiles)
    redirectUri: 'https://login.microsoftonline.com/common/oauth2/nativeclient'
  },

  // Mémoire par défaut et limites du curseur (en Go)
  ram: { default: 4, min: 2, max: 16 },

  // Liens des boutons de l'accueil (laisse '' pour cacher un bouton)
  links: {
    website: 'https://minediscover.fr',
    discord: 'https://discord.gg/W2zH65mRYX',
    shop: 'https://minediscover.fr/boutique'
  },

  // Site du serveur (rôles et Astrals du joueur)
  site: 'https://minediscover.fr'
};
