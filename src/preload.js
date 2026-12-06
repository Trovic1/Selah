const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const h = (e, payload) => cb(payload);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
};

contextBridge.exposeInMainWorld('api', {
  store: {
    get: () => ipcRenderer.invoke('store:get'),
    set: (key, value) => ipcRenderer.invoke('store:set', key, value),
  },
  output: {
    show: (slide) => ipcRenderer.invoke('output:show', slide),
    state: () => ipcRenderer.invoke('output:state'),
    reopen: () => ipcRenderer.invoke('output:reopen'),
    onState: on('output:state'),
    onSlide: on('slide'),
  },
  bible: {
    online: (code, book, chapter) => ipcRenderer.invoke('bible:online', code, book, chapter),
    test: (code) => ipcRenderer.invoke('bible:onlineTest', code),
  },
  displays: { list: () => ipcRenderer.invoke('displays:list'), onChanged: on('displays:changed') },
  media: { pick: () => ipcRenderer.invoke('media:pick') },
  songs: { importFiles: () => ipcRenderer.invoke('songs:import') },
  whisper: {
    models: () => ipcRenderer.invoke('whisper:models'),
    status: () => ipcRenderer.invoke('whisper:status'),
    download: (name) => ipcRenderer.invoke('whisper:download', name),
    importModel: (name) => ipcRenderer.invoke('whisper:import', name),
    pickBinary: () => ipcRenderer.invoke('whisper:pickBinary'),
    start: (name) => ipcRenderer.invoke('whisper:start', name),
    stop: () => ipcRenderer.invoke('whisper:stop'),
    transcribe: (wav, prev) => ipcRenderer.invoke('whisper:transcribe', wav, prev),
    log: () => ipcRenderer.invoke('whisper:log'),
    onEvent: on('whisper:event'),
  },
});
