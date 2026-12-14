# Launcher MineDiscover

Launcher officiel du serveur Minecraft Java **MineDiscover** (`play.minediscover.fr`, Minecraft 1.21.8 vanilla).

- Connexion avec le compte Microsoft officiel du joueur
- Téléchargement automatique de Minecraft **et de Java** (rien à installer pour les joueurs)
- Connexion directe au serveur au lancement du jeu
- Statut du serveur en direct (en ligne, nombre de joueurs)
- Skin du joueur en 3D, réglage de la RAM, écran de chargement aux couleurs du serveur

---

## 1. Réglages Azure (déjà faits)

Dans https://portal.azure.com > **Inscriptions d'applications** > **MineDiscover Launcher** > **Authentification** :
- l'adresse `https://login.microsoftonline.com/common/oauth2/nativeclient` doit être dans **Applications de bureau et mobiles** ;
- **« Autoriser les flux de clients publics »** doit être sur **Oui**.

> La connexion Microsoft ne marchera qu'une fois que **Mojang aura approuvé** ta demande (formulaire aka.ms/mce-reviewappid). Avant ça, le launcher affichera : « Le launcher n'est pas encore autorisé par Mojang ».

## 2. Installer les outils sur ton PC

- **Node.js** (version LTS) : https://nodejs.org
- **Visual Studio Code** (pour modifier le code) : https://code.visualstudio.com

## 3. Lancer le launcher en mode test

1. Dézippe le dossier `minediscover-launcher` où tu veux, par exemple dans `Documents`.
2. Ouvre le dossier dans Visual Studio Code (**Fichier > Ouvrir le dossier**).
3. Ouvre un terminal (**Terminal > Nouveau terminal**) et tape :

```
npm install
npm start
```

`npm install` télécharge les bibliothèques (une seule fois, quelques minutes). `npm start` ouvre le launcher.

## 4. Créer l'installateur Windows

```
npm run dist
```

Le fichier `dist/MineDiscover-Setup-1.0.0.exe` est créé. C'est lui que les joueurs téléchargent.

> Au premier lancement, Windows peut afficher « Windows a protégé votre ordinateur » car l'application n'est pas signée (un certificat coûte cher). Les joueurs cliquent sur **Informations complémentaires > Exécuter quand même**. C'est normal pour un petit projet.

### Ou laisser GitHub construire l'installateur

Le fichier `.github/workflows/build.yml` construit et publie l'installateur sur GitHub à chaque nouveau tag de version.

## 5. Publier une nouvelle version (mise à jour automatique)

Le code est sur https://github.com/martinmattis555-collab/minediscover-launcher

1. Change `"version"` dans `package.json` (par exemple `1.0.1`).
2. Envoie le code sur GitHub, puis crée le tag `v1.0.1` (le même numéro, avec un `v` devant).
3. GitHub construit `MineDiscover-Setup-1.0.1.exe` et le publie dans **Releases**.
4. Au prochain démarrage, le launcher de chaque joueur télécharge la mise à jour tout seul et l'installe à la fermeture.

La mise à jour automatique ne marche qu'avec la version **installée** (`MineDiscover-Setup.exe`), pas avec la version zip.

Lien à donner aux joueurs : https://github.com/martinmattis555-collab/minediscover-launcher/releases/latest

## Modifier le launcher

Tous les réglages sont dans **`src/config.js`** : IP du serveur, version de Minecraft, liens du site et du Discord, RAM par défaut.

Pour une nouvelle version du launcher, change `"version"` dans `package.json`, puis relance `npm run dist`.

| Fichier | Rôle |
|---|---|
| `src/config.js` | Réglages du serveur |
| `src/main.js` | Connexion Microsoft, téléchargement et lancement du jeu |
| `src/preload.js` | Pont sécurisé entre l'interface et le reste |
| `src/renderer/` | L'interface : `index.html`, `style.css`, `app.js`, images |
| `build/icon.ico` | Icône de l'installateur |

Les données des joueurs (jeu, mondes, options) sont dans `%APPDATA%\.minediscover`.

## Crédits

- [minecraft-java-core](https://github.com/luuxis/minecraft-java-core) par **Luuxis** (Luuxis License v1.0)
- [skinview3d](https://github.com/bs-community/skinview3d) (licence MIT)
- [Electron](https://www.electronjs.org)

MineDiscover n'est pas affilié à Mojang Studios ni à Microsoft. Minecraft est une marque de Mojang Studios.
