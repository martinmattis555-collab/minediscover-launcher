// Pont sécurisé entre l'interface et le processus principal
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const handler = (_e, data) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('launcher', {
  info: () => ipcRenderer.invoke('app:info'),
  minimize: () => ipcRenderer.send('win:minimize'),
  close: () => ipcRenderer.send('win:close'),
  maximize: () => ipcRenderer.send('win:maximize'),
  onWinState: on('win:state'),
  onShown: on('win:shown'),
  isShown: () => ipcRenderer.invoke('win:isShown'),
  openLink: (url) => ipcRenderer.send('open:link', url),
  openGameFolder: () => ipcRenderer.send('open:gameFolder'),

  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (s) => ipcRenderer.invoke('settings:set', s),

  restore: () => ipcRenderer.invoke('auth:restore'),
  login: () => ipcRenderer.invoke('auth:login'),
  logout: () => ipcRenderer.invoke('auth:logout'),
  cancelLogin: () => ipcRenderer.send('auth:cancel'),
  copyCode: (code) => ipcRenderer.send('auth:copy', code),
  onLoginCode: on('auth:code'),

  serverStatus: () => ipcRenderer.invoke('server:status'),
  siteProfile: (name) => ipcRenderer.invoke('site:profile', name),
  siteNews: () => ipcRenderer.invoke('site:news'),

  searchPacks: (q) => ipcRenderer.invoke('packs:search', q),
  installPack: (hit) => ipcRenderer.invoke('packs:install', hit),
  listPacks: () => ipcRenderer.invoke('packs:list'),
  togglePack: (file, on) => ipcRenderer.invoke('packs:toggle', file, on),
  removePack: (file) => ipcRenderer.invoke('packs:remove', file),
  openPacksFolder: () => ipcRenderer.send('open:packsFolder'),

  launch: () => ipcRenderer.invoke('game:launch'),
  onUpdate: on('update:status'),
  installUpdate: () => ipcRenderer.send('update:install'),
  onProgress: on('game:progress'),
  onStarted: on('game:started'),
  onClosed: on('game:closed'),
  onError: on('game:error')
});
