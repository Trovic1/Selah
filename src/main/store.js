// Saves settings, themes and songs to a JSON file in the user's app-data folder.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const uid = () => Math.random().toString(36).slice(2, 10);

const DEFAULT_THEMES = [
  {
    id: 'classic', name: 'Classic Navy', layout: 'full',
    bgType: 'gradient', bgColor: '#0b1a3a', bgColor2: '#1d3b75', bgMedia: '', bgDim: 0,
    fontFamily: 'Segoe UI, Arial, sans-serif', fontWeight: 600, textColor: '#ffffff', maxFontSize: 84,
    align: 'center', shadow: true, refColor: '#f3c969', refSize: 48, refPosition: 'bottom',
    padding: 110, boxColor: '#000000', boxOpacity: 0,
  },
  {
    id: 'sunrise', name: 'Warm Sunrise', layout: 'full',
    bgType: 'gradient', bgColor: '#3a1010', bgColor2: '#c25a1d', bgMedia: '', bgDim: 0,
    fontFamily: 'Georgia, serif', fontWeight: 500, textColor: '#fff8ec', maxFontSize: 84,
    align: 'center', shadow: true, refColor: '#ffe2a8', refSize: 46, refPosition: 'bottom',
    padding: 110, boxColor: '#000000', boxOpacity: 0,
  },
  {
    id: 'plain', name: 'Plain Black', layout: 'full',
    bgType: 'color', bgColor: '#000000', bgColor2: '#000000', bgMedia: '', bgDim: 0,
    fontFamily: 'Arial, sans-serif', fontWeight: 700, textColor: '#ffffff', maxFontSize: 90,
    align: 'center', shadow: false, refColor: '#bbbbbb', refSize: 46, refPosition: 'bottom',
    padding: 100, boxColor: '#000000', boxOpacity: 0,
  },
  {
    id: 'lower-green', name: 'Lower Third (green screen)', layout: 'lower',
    bgType: 'color', bgColor: '#00b140', bgColor2: '#00b140', bgMedia: '', bgDim: 0,
    fontFamily: 'Segoe UI, Arial, sans-serif', fontWeight: 600, textColor: '#ffffff', maxFontSize: 54,
    align: 'left', shadow: false, refColor: '#f3c969', refSize: 36, refPosition: 'top',
    padding: 60, boxColor: '#101820', boxOpacity: 0.92,
  },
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
    scriptureTheme: 'classic',
    songTheme: 'classic',
    combineShortRanges: true,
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
    this.file = path.join(app.getPath('userData'), 'scripture-live.json');
    this.data = JSON.parse(JSON.stringify(DEFAULTS));
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = { ...this.data, ...saved, settings: { ...DEFAULTS.settings, ...(saved.settings || {}) } };
    } catch {}
    this.timer = null;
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

module.exports = { Store, DEFAULT_THEMES, uid };
