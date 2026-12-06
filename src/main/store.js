// Saves settings, themes and songs to a JSON file in the user's app-data folder.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const uid = () => Math.random().toString(36).slice(2, 10);

const base = {
  layout: 'full', bgMedia: '', bgDim: 0, motionSpeed: 1, grain: 0.06, vignette: 0.35,
  fontWeight: 600, align: 'center', shadow: 'soft', refPosition: 'bottom', refSize: 44,
  padding: 120, boxStyle: 'none', boxColor: '#000000', boxOpacity: 0, lineHeight: 1.28,
  letterSpacing: 0, textTransform: 'none', transition: 'rise', maxFontSize: 84,
};
const T = (o) => ({ ...base, ...o, builtIn: true });

// Built-in themes. Bump THEMES_VERSION when adding presets so existing installs get them.
const THEMES_VERSION = 2;
const DEFAULT_THEMES = [
  T({ id: 'selah-aurora', name: 'Selah Aurora', bgType: 'motion', motion: 'aurora', bgColor: '#0c0720', bgColor2: '#4c1d95', accentColor: '#c026d3',
    fontFamily: 'Inter, sans-serif', textColor: '#ffffff', refColor: '#f5c66b', refStyle: 'pill' }),
  T({ id: 'sanctuary-gold', name: 'Sanctuary Gold', bgType: 'motion', motion: 'rays', bgColor: '#140d06', bgColor2: '#5a3a12', accentColor: '#f3c46b',
    fontFamily: 'Playfair Display, serif', fontWeight: 500, textColor: '#fff6e6', refColor: '#f3c46b', refStyle: 'line', lineHeight: 1.32 }),
  T({ id: 'deep-ocean', name: 'Deep Ocean', bgType: 'motion', motion: 'waves', bgColor: '#03121f', bgColor2: '#0b3b5c', accentColor: '#2dd4bf',
    fontFamily: 'Montserrat, sans-serif', textColor: '#f0fbff', refColor: '#5eead4', refStyle: 'caps', vignette: 0.25 }),
  T({ id: 'ember', name: 'Ember Glow', bgType: 'motion', motion: 'bokeh', bgColor: '#1a0805', bgColor2: '#7c2d12', accentColor: '#fb923c',
    fontFamily: 'Montserrat, sans-serif', fontWeight: 700, textColor: '#fff7ed', refColor: '#fdba74', refStyle: 'caps' }),
  T({ id: 'midnight-stars', name: 'Midnight Stars', bgType: 'motion', motion: 'stars', bgColor: '#02030a', bgColor2: '#111a3d', accentColor: '#a5b4fc',
    fontFamily: 'Inter, sans-serif', fontWeight: 500, textColor: '#eef2ff', refColor: '#c7d2fe', refStyle: 'line', shadow: 'glow' }),
  T({ id: 'morning-light', name: 'Morning Light', bgType: 'mesh', bgColor: '#fbf4e8', bgColor2: '#f6d9b0', accentColor: '#f4b6c2',
    fontFamily: 'Lora, serif', fontWeight: 500, textColor: '#2b1d12', refColor: '#9a5b17', refStyle: 'line', shadow: 'none', vignette: 0, grain: 0.05 }),
  T({ id: 'forest-calm', name: 'Forest Calm', bgType: 'mesh', bgColor: '#06140e', bgColor2: '#14532d', accentColor: '#a3e635',
    fontFamily: 'Lora, serif', fontWeight: 500, textColor: '#f0fdf4', refColor: '#bef264', refStyle: 'pill' }),
  T({ id: 'royal-glass', name: 'Royal Glass', bgType: 'motion', motion: 'aurora', bgColor: '#0a0614', bgColor2: '#312e81', accentColor: '#db2777',
    fontFamily: 'Inter, sans-serif', textColor: '#ffffff', refColor: '#fbcfe8', refStyle: 'caps', boxStyle: 'glass', boxColor: '#0b0618', boxOpacity: 0.3,
    transition: 'blur', maxFontSize: 76, padding: 150 }),
  T({ id: 'bold-impact', name: 'Bold Statement', bgType: 'color', bgColor: '#000000', bgColor2: '#000000', accentColor: '#facc15',
    fontFamily: 'Oswald, sans-serif', fontWeight: 600, textColor: '#ffffff', refColor: '#facc15', refStyle: 'caps', textTransform: 'uppercase',
    letterSpacing: 0.02, lineHeight: 1.15, vignette: 0, grain: 0, shadow: 'none', transition: 'zoom', maxFontSize: 96 }),
  T({ id: 'lower-green', name: 'Livestream Lower Third', layout: 'lower', bgType: 'color', bgColor: '#00b140', bgColor2: '#00b140',
    fontFamily: 'Inter, sans-serif', textColor: '#ffffff', refColor: '#f5c66b', refStyle: 'caps', refPosition: 'top', refSize: 30,
    maxFontSize: 52, padding: 60, boxStyle: 'solid', boxColor: '#0c0a14', boxOpacity: 0.92, grain: 0, vignette: 0, shadow: 'none',
    align: 'left', transition: 'rise' }),
];

const DEFAULTS = {
  settings: {
    version: 'KJV',
    outputDisplayId: null,
    outputEnabled: true,
    micDeviceId: '',
    model: 'small.en',
    autoVersion: true,
    autoPreview: true,
    whisperPath: '',
    threads: 0,
    sensitivity: 0.5,
    scriptureTheme: 'selah-aurora',
    songTheme: 'sanctuary-gold',
    themesVersion: THEMES_VERSION,
    combineShortRanges: true,
    esvKey: '',
    apiBibleKey: '',
    nivBibleId: '',
    nkjvBibleId: '',
    nltKey: '',
  },
  themes: DEFAULT_THEMES,
  songs: [
    {
      id: 'sample', title: 'Sample Song (edit me)', author: '', ccli: '',
      lyrics: 'Verse 1\nType your lyrics here\nA blank line starts a new slide\n\nChorus\nEach block becomes one slide\nClick a slide to preview it',
    },
  ],
};

class Store {
  constructor() {
    this.file = path.join(app.getPath('userData'), 'selah.json');
    this.data = JSON.parse(JSON.stringify(DEFAULTS));
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = { ...this.data, ...saved, settings: { ...DEFAULTS.settings, ...(saved.settings || {}) } };
      this.migrateThemes(saved);
    } catch {}
    this.timer = null;
  }
  // Adds new built-in themes to existing installs without touching the user's own.
  migrateThemes(saved) {
    const st = this.data.settings;
    if ((saved.settings && saved.settings.themesVersion || 1) >= THEMES_VERSION) return;
    const have = new Set(this.data.themes.map((t) => t.id));
    const oldDefaults = ['classic', 'sunrise', 'plain'];
    const added = DEFAULT_THEMES.filter((t) => !have.has(t.id));
    const lg = this.data.themes.findIndex((t) => t.id === 'lower-green');
    if (lg >= 0) this.data.themes[lg] = DEFAULT_THEMES.find((t) => t.id === 'lower-green');
    this.data.themes = [...added.filter((t) => t.id !== 'lower-green'), ...this.data.themes];
    if (oldDefaults.includes(st.scriptureTheme)) st.scriptureTheme = 'selah-aurora';
    if (oldDefaults.includes(st.songTheme)) st.songTheme = 'sanctuary-gold';
    st.themesVersion = THEMES_VERSION;
  }
  get() { return this.data; }
  set(key, value) {
    this.data[key] = value;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 300);
  }
  flush() {
    clearTimeout(this.timer);
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    fs.renameSync(tmp, this.file);
  }
}

module.exports = { Store, DEFAULT_THEMES, THEMES_VERSION, uid };
