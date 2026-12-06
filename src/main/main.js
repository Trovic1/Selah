const { app, BrowserWindow, ipcMain, screen, dialog, session, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { Store } = require('./store');
const { Whisper } = require('./whisper');
const { OnlineBibles } = require('./online');

if (!app.requestSingleInstanceLock()) app.quit();

const RENDERER = path.join(__dirname, '..', 'renderer');
let store, whisper, online, operatorWin = null, outputWin = null;
let lastSlide = null;

function sendOperator(channel, payload) {
  if (operatorWin && !operatorWin.isDestroyed()) operatorWin.webContents.send(channel, payload);
}

function displaysInfo() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id,
    label: `${d.id === primary ? 'Main screen' : `Screen ${i + 1}`} — ${d.size.width}×${d.size.height}${d.label ? ` (${d.label})` : ''}`,
    primary: d.id === primary,
  }));
}

function pickOutputDisplay() {
  const all = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const wanted = store.get().settings.outputDisplayId;
  return all.find((d) => d.id === wanted) || all.find((d) => d.id !== primary.id) || null;
}

function createOutput() {
  if (outputWin && !outputWin.isDestroyed()) outputWin.destroy();
  if (!store.get().settings.outputEnabled) { outputWin = null; sendOperator('output:state', outputState()); return; }
  const display = pickOutputDisplay();
  const common = {
    backgroundColor: '#000000',
    show: false,
    title: 'Selah — Output',
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), backgroundThrottling: false },
  };
  if (display) {
    // Full-screen, borderless on the HDMI screen.
    const b = display.bounds;
    outputWin = new BrowserWindow({
      ...common, x: b.x, y: b.y, width: b.width, height: b.height,
      frame: false, resizable: false, movable: false, skipTaskbar: true, fullscreenable: true,
      focusable: false, alwaysOnTop: false, autoHideMenuBar: true,
    });
    outputWin.once('ready-to-show', () => {
      outputWin.setBounds(b);
      if (process.platform !== 'linux') outputWin.setFullScreen(true);
      outputWin.showInactive();
    });
  } else {
    // Only one screen connected: open a normal window so you can still see the output.
    outputWin = new BrowserWindow({ ...common, width: 960, height: 540, autoHideMenuBar: true });
    outputWin.setAspectRatio(16 / 9);
    outputWin.once('ready-to-show', () => outputWin.showInactive());
  }
  outputWin.setMenu(null);
  outputWin.loadFile(path.join(RENDERER, 'output.html'));
  outputWin.webContents.on('did-finish-load', () => { if (lastSlide) outputWin.webContents.send('slide', lastSlide); });
  outputWin.on('closed', () => { outputWin = null; sendOperator('output:state', outputState()); });
  sendOperator('output:state', outputState());
}

function outputState() {
  const d = outputWin ? pickOutputDisplay() : null;
  return { open: !!outputWin, displayId: d ? d.id : null, windowed: !!outputWin && !d };
}

function createOperator() {
  operatorWin = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 680,
    backgroundColor: '#0f1115', title: 'Selah', show: false, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), backgroundThrottling: false },
  });
  const primary = screen.getPrimaryDisplay();
  operatorWin.setBounds({ ...primary.workArea });
  operatorWin.once('ready-to-show', () => { operatorWin.maximize(); operatorWin.show(); });
  operatorWin.loadFile(path.join(RENDERER, 'operator.html'));
  operatorWin.on('closed', () => { operatorWin = null; app.quit(); });
  operatorWin.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

function registerIpc() {
  ipcMain.handle('store:get', () => store.get());
  ipcMain.handle('store:set', (e, key, value) => { store.set(key, value); return true; });

  ipcMain.handle('output:show', (e, slide) => {
    lastSlide = slide;
    if (outputWin && !outputWin.isDestroyed()) outputWin.webContents.send('slide', slide);
    return true;
  });
  ipcMain.handle('output:state', () => outputState());
  ipcMain.handle('output:reopen', () => { createOutput(); return outputState(); });
  ipcMain.handle('displays:list', () => displaysInfo());

  ipcMain.handle('media:pick', async () => {
    const r = await dialog.showOpenDialog(operatorWin, {
      title: 'Choose a background image or video',
      filters: [{ name: 'Images & videos', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4', 'webm', 'mov', 'm4v'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const dir = path.join(app.getPath('userData'), 'media');
    fs.mkdirSync(dir, { recursive: true });
    const src = r.filePaths[0];
    const dest = path.join(dir, Date.now() + '-' + path.basename(src).replace(/[^\w.-]+/g, '_'));
    fs.copyFileSync(src, dest);
    const video = /\.(mp4|webm|mov|m4v)$/i.test(dest);
    return { url: pathToFileURL(dest).href, type: video ? 'video' : 'image' };
  });

  ipcMain.handle('songs:import', async () => {
    const r = await dialog.showOpenDialog(operatorWin, {
      title: 'Import songs (plain text files, one song per file)',
      filters: [{ name: 'Text files', extensions: ['txt'] }],
      properties: ['openFile', 'multiSelections'],
    });
    if (r.canceled) return [];
    return r.filePaths.map((f) => ({
      title: path.basename(f, path.extname(f)),
      lyrics: fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').trim(),
    }));
  });

  ipcMain.handle('bible:online', (e, code, book, chapter) => online.chapter(code, book, chapter));
  ipcMain.handle('bible:onlineTest', (e, code) => online.test(code));
  ipcMain.handle('whisper:models', () => whisper.listModels());
  ipcMain.handle('whisper:status', () => whisper.status());
  ipcMain.handle('whisper:download', async (e, name) => { await whisper.download(name); return whisper.listModels(); });
  ipcMain.handle('whisper:import', async (e, name) => {
    const r = await dialog.showOpenDialog(operatorWin, {
      title: `Choose the model file for ${name}`, filters: [{ name: 'Whisper model', extensions: ['bin'] }], properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return whisper.listModels();
    whisper.importModel(name, r.filePaths[0]);
    return whisper.listModels();
  });
  ipcMain.handle('whisper:pickBinary', async () => {
    const r = await dialog.showOpenDialog(operatorWin, { title: 'Locate whisper-server', properties: ['openFile'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('whisper:start', async (e, name) => {
    const s = store.get().settings;
    return whisper.start(name, { binaryOverride: s.whisperPath, threads: s.threads || 0 });
  });
  ipcMain.handle('whisper:stop', () => { whisper.stop(); return whisper.status(); });
  ipcMain.handle('whisper:transcribe', (e, wav, prev) => whisper.transcribe(Buffer.from(wav), prev));
  ipcMain.handle('whisper:log', () => whisper.log.join('\n'));
}

app.whenReady().then(() => {
  store = new Store();
  online = new OnlineBibles(() => store.get().settings);
  whisper = new Whisper((type, payload) => sendOperator('whisper:event', { type, ...payload }));

  // Allow microphone / line-in access for the operator window.
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'media'));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => perm === 'media');

  registerIpc();
  createOperator();
  createOutput();

  const onDisplaysChanged = () => {
    sendOperator('displays:changed', displaysInfo());
    createOutput();
  };
  screen.on('display-added', onDisplaysChanged);
  screen.on('display-removed', onDisplaysChanged);
});

app.on('before-quit', () => {
  if (whisper) whisper.stop();
  if (store) store.flush();
});
app.on('window-all-closed', () => app.quit());
app.on('second-instance', () => { if (operatorWin) { if (operatorWin.isMinimized()) operatorWin.restore(); operatorWin.focus(); } });
