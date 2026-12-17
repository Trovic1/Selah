// Runs whisper.cpp's whisper-server as a background process and sends it audio
// chunks. Everything stays on this computer. The default model ships inside the
// installer, so listening works offline from the first launch.
const { app, net } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const netMod = require('net');

const MODELS = {
  'small.en-q5_1': { file: 'ggml-small.en-q5_1.bin', size: '181 MB', note: 'Built in. Good accuracy on most laptops', bundled: true },
  'base.en': { file: 'ggml-base.en.bin', size: '142 MB', note: 'Fastest, weakest — older/slow laptops only' },
  'small.en': { file: 'ggml-small.en.bin', size: '466 MB', note: 'Slightly more accurate than the built-in model' },
  'large-v3-turbo-q5_0': { file: 'ggml-large-v3-turbo-q5_0.bin', size: '547 MB', note: 'Most accurate — needs a strong CPU (i7/Ryzen 7)' },
  'medium.en': { file: 'ggml-medium.en.bin', size: '1.5 GB', note: 'Very accurate, slower' },
};
const MODEL_URL = (file) => `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${file}`;

// Primes Whisper with how references are written, so it outputs "John 3:16"
// rather than "John three sixteen" and spells book names correctly.
const BASE_PROMPT =
  'Sermon. Scripture readings: John 3:16, Romans 8:28, Psalm 23:1, 1 Corinthians 13:4-7, 2 Timothy 2:15, ' +
  'Philippians 4:13, Ecclesiastes, Habakkuk, Zephaniah, Thessalonians, Deuteronomy, Leviticus. King James Version.';

class Whisper {
  constructor(onEvent) {
    this.onEvent = onEvent; // (type, payload) for status updates to the UI
    this.proc = null;
    this.port = null;
    this.model = null;
    this.ready = false;
    this.log = [];
    this.downloads = new Map();
  }

  modelsDir() {
    const d = path.join(app.getPath('userData'), 'models');
    fs.mkdirSync(d, { recursive: true });
    return d;
  }

  /** Where a model that ships with the app lives, if it does. */
  bundledPath(name) {
    const m = MODELS[name];
    if (!m || !m.bundled) return null;
    const candidates = [
      path.join(process.resourcesPath || '', 'whisper', 'models', m.file),
      path.join(app.getAppPath(), 'vendor', 'whisper', 'models', m.file),
    ];
    return candidates.find((p) => fs.existsSync(p)) || null;
  }

  modelPath(name) { return this.bundledPath(name) || path.join(this.modelsDir(), MODELS[name].file); }

  listModels() {
    return Object.entries(MODELS).map(([name, m]) => ({
      name, ...m,
      installed: fs.existsSync(this.modelPath(name)),
      builtIn: !!this.bundledPath(name),
      downloading: this.downloads.has(name),
    }));
  }

  binaryPath(override) {
    if (override && fs.existsSync(override)) return override;
    const exe = process.platform === 'win32' ? 'whisper-server.exe' : 'whisper-server';
    const candidates = [
      path.join(process.resourcesPath || '', 'whisper', exe),
      path.join(app.getAppPath(), 'vendor', 'whisper', exe),
      path.join(app.getAppPath(), '..', 'vendor', 'whisper', exe),
    ];
    return candidates.find((p) => fs.existsSync(p)) || null;
  }

  status() {
    return { running: !!this.proc, ready: this.ready, model: this.model, binary: this.binaryPath(this.binaryOverride) };
  }

  async download(name) {
    if (!MODELS[name]) throw new Error('Unknown model ' + name);
    if (this.downloads.has(name)) return this.downloads.get(name);
    const dest = this.modelPath(name);
    const tmp = dest + '.part';
    const job = (async () => {
      const res = await net.fetch(MODEL_URL(MODELS[name].file));
      if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
      const total = +res.headers.get('content-length') || 0;
      const out = fs.createWriteStream(tmp);
      let got = 0, lastEmit = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        got += value.length;
        if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
        const now = Date.now();
        if (now - lastEmit > 250) { lastEmit = now; this.onEvent('download', { name, got, total }); }
      }
      await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
      fs.renameSync(tmp, dest);
      this.onEvent('download', { name, got, total, done: true });
    })();
    this.downloads.set(name, job);
    try { await job; } catch (e) {
      try { fs.unlinkSync(tmp); } catch {}
      this.onEvent('download', { name, error: e.message });
      throw e;
    } finally { this.downloads.delete(name); }
  }

  importModel(name, srcFile) {
    fs.copyFileSync(srcFile, this.modelPath(name));
  }

  async freePort(preferred = 8178) {
    const tryPort = (p) => new Promise((resolve) => {
      const s = netMod.createServer();
      s.once('error', () => resolve(null));
      s.listen(p, '127.0.0.1', () => s.close(() => resolve(p)));
    });
    return (await tryPort(preferred)) || (await tryPort(0)) || preferred;
  }

  async start(name, { binaryOverride, threads } = {}) {
    this.binaryOverride = binaryOverride;
    if (this.proc && this.model === name && this.ready) return this.status();
    this.stop();
    const bin = this.binaryPath(binaryOverride);
    if (!bin) throw new Error('Speech engine (whisper-server) not found. Reinstall the app or set its path in Settings.');
    const model = this.modelPath(name);
    if (!fs.existsSync(model)) throw new Error(`Model "${name}" is not downloaded yet.`);

    this.port = await this.freePort();
    const nThreads = threads || Math.max(2, Math.min(8, os.cpus().length - 1));
    const args = ['-m', model, '--host', '127.0.0.1', '--port', String(this.port), '-t', String(nThreads), '-l', 'en', '-nt'];
    this.log = [];
    this.model = name;
    this.ready = false;
    const proc = spawn(bin, args, { windowsHide: true, cwd: path.dirname(bin) });
    this.proc = proc;
    const capture = (d) => {
      this.log.push(...String(d).split(/\r?\n/).filter(Boolean));
      if (this.log.length > 300) this.log.splice(0, this.log.length - 300);
    };
    proc.stdout.on('data', capture);
    proc.stderr.on('data', capture);
    proc.on('exit', (code) => {
      if (this.proc !== proc) return;
      this.proc = null; this.ready = false;
      this.onEvent('engine', { state: 'stopped', code, log: this.log.slice(-15).join('\n') });
    });
    this.onEvent('engine', { state: 'loading', model: name });

    const deadline = Date.now() + 180000;
    while (Date.now() < deadline) {
      if (this.proc !== proc) throw new Error('Speech engine stopped while loading:\n' + this.log.slice(-10).join('\n'));
      try {
        const r = await fetch(`http://127.0.0.1:${this.port}/health`);
        if (r.ok) { this.ready = true; break; }
      } catch {}
      await new Promise((r) => setTimeout(r, 400));
    }
    if (!this.ready) { this.stop(); throw new Error('Speech engine took too long to load.'); }
    this.onEvent('engine', { state: 'ready', model: name });
    return this.status();
  }

  stop() {
    if (this.proc) { const p = this.proc; this.proc = null; try { p.kill(); } catch {} }
    this.ready = false;
  }

  async transcribe(wav, prevText = '') {
    if (!this.ready) throw new Error('Speech engine not running');
    const fd = new FormData();
    fd.append('file', new Blob([wav], { type: 'audio/wav' }), 'chunk.wav');
    fd.append('temperature', '0.0');
    fd.append('response_format', 'json');
    fd.append('no_timestamps', 'true');
    fd.append('prompt', (BASE_PROMPT + ' ' + prevText).slice(-600));
    const t0 = Date.now();
    const r = await fetch(`http://127.0.0.1:${this.port}/inference`, { method: 'POST', body: fd });
    if (!r.ok) throw new Error('Transcription failed: HTTP ' + r.status);
    const j = await r.json();
    return { text: String(j.text || '').trim(), ms: Date.now() - t0 };
  }
}

module.exports = { Whisper, MODELS };
