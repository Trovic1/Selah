/* Captures the mixer feed (line-in / USB interface / mic), and cuts it into
 * short chunks at natural pauses in speech. Each chunk is turned into a WAV
 * file and handed to the speech engine. Silence is never sent. */
(function () {
  const RATE = 16000;
  const FRAME = 4096; // 256 ms per frame at 16 kHz

  function encodeWav(samples) {
    const buf = new ArrayBuffer(44 + samples.length * 2);
    const v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, samples.length * 2, true);
    let o = 44;
    for (let i = 0; i < samples.length; i++, o += 2) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return buf;
  }

  class Listener {
    constructor({ onLevel, onChunk, getSensitivity }) {
      this.onLevel = onLevel || (() => {});
      this.onChunk = onChunk || (() => {});
      this.getSensitivity = getSensitivity || (() => 0.5);
      this.ctx = null;
      this.stream = null;
      this.reset();
    }

    reset() {
      this.frames = [];
      this.speechFrames = 0;
      this.silentRun = 0;
      this.noise = 0.01;
    }

    static async devices() {
      try {
        // Labels are only visible after permission has been granted once.
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        s.getTracks().forEach((t) => t.stop());
      } catch {}
      const all = await navigator.mediaDevices.enumerateDevices();
      return all.filter((d) => d.kind === 'audioinput').map((d) => ({ id: d.deviceId, label: d.label || 'Audio input' }));
    }

    async start(deviceId) {
      this.stop();
      this.reset();
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true,
        },
      });
      this.ctx = new AudioContext({ sampleRate: RATE });
      const src = this.ctx.createMediaStreamSource(this.stream);
      const proc = this.ctx.createScriptProcessor(FRAME, 1, 1);
      const mute = this.ctx.createGain();
      mute.gain.value = 0;
      src.connect(proc); proc.connect(mute); mute.connect(this.ctx.destination);
      proc.onaudioprocess = (e) => this.frame(new Float32Array(e.inputBuffer.getChannelData(0)));
      this.proc = proc;
    }

    stop() {
      if (this.proc) this.proc.onaudioprocess = null;
      if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
      if (this.ctx) this.ctx.close().catch(() => {});
      this.ctx = this.stream = this.proc = null;
      this.onLevel(0, false);
    }

    get running() { return !!this.ctx; }

    frame(data) {
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      const rms = Math.sqrt(sum / data.length);
      // Track the background noise level so a noisy hall still works.
      if (rms < this.noise) this.noise = this.noise * 0.8 + rms * 0.2;
      else this.noise = this.noise * 0.995 + rms * 0.005;
      const sens = this.getSensitivity(); // 0 (strict) .. 1 (picks up quiet speech)
      const threshold = Math.max(0.003, this.noise * (3.2 - sens * 2));
      const speech = rms > threshold;
      this.onLevel(Math.min(1, rms * 6), speech);

      this.frames.push(data);
      if (speech) { this.speechFrames++; this.silentRun = 0; } else this.silentRun++;

      const secs = (this.frames.length * FRAME) / RATE;
      const pauseCut = secs >= 2.2 && this.silentRun >= 2 && this.speechFrames >= 2;
      const longCut = secs >= 8;
      if (!this.speechFrames && this.frames.length > 2) { this.frames.shift(); return; } // keep a little pre-roll
      if (pauseCut || longCut) {
        const n = this.frames.reduce((a, f) => a + f.length, 0);
        const all = new Float32Array(n);
        let o = 0;
        for (const f of this.frames) { all.set(f, o); o += f.length; }
        const keepTail = longCut && !pauseCut ? this.frames.slice(-1) : [];
        this.frames = keepTail;
        this.speechFrames = 0;
        this.silentRun = 0;
        if (secs >= 1) this.onChunk(encodeWav(all), secs);
      }
    }
  }

  window.AudioListener = Listener;
  window.encodeWav = encodeWav;
})();
