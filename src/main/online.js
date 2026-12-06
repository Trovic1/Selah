// Online Bible versions that can't be bundled for copyright reasons:
//  - ESV via Crossway's ESV API (api.esv.org) — free non-commercial key.
//  - NIV via API.Bible — free non-commercial key; NIV access depends on the plan.
// Text is fetched a chapter at a time and kept in memory only. The ESV cache
// is capped at 500 verses, as Crossway's terms require.
const { net } = require('electron');

const USFM = ['GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'JOS', 'JDG', 'RUT', '1SA', '2SA', '1KI', '2KI', '1CH', '2CH', 'EZR', 'NEH',
  'EST', 'JOB', 'PSA', 'PRO', 'ECC', 'SNG', 'ISA', 'JER', 'LAM', 'EZK', 'DAN', 'HOS', 'JOL', 'AMO', 'OBA', 'JON', 'MIC', 'NAM',
  'HAB', 'ZEP', 'HAG', 'ZEC', 'MAL', 'MAT', 'MRK', 'LUK', 'JHN', 'ACT', 'ROM', '1CO', '2CO', 'GAL', 'EPH', 'PHP', 'COL', '1TH',
  '2TH', '1TI', '2TI', 'TIT', 'PHM', 'HEB', 'JAS', '1PE', '2PE', '1JN', '2JN', '3JN', 'JUD', 'REV'];

const BOOK_NAMES = ['Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges', 'Ruth', '1 Samuel', '2 Samuel',
  '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles', 'Ezra', 'Nehemiah', 'Esther', 'Job', 'Psalms', 'Proverbs', 'Ecclesiastes',
  'Song of Solomon', 'Isaiah', 'Jeremiah', 'Lamentations', 'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos', 'Obadiah', 'Jonah', 'Micah',
  'Nahum', 'Habakkuk', 'Zephaniah', 'Haggai', 'Zechariah', 'Malachi', 'Matthew', 'Mark', 'Luke', 'John', 'Acts', 'Romans',
  '1 Corinthians', '2 Corinthians', 'Galatians', 'Ephesians', 'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians',
  '1 Timothy', '2 Timothy', 'Titus', 'Philemon', 'Hebrews', 'James', '1 Peter', '2 Peter', '1 John', '2 John', '3 John', 'Jude', 'Revelation'];

const NIV_DEFAULT_ID = '78a9f6124f344018-01';
const API_BIBLE_BASE = 'https://api.scripture.api.bible/v1';

/** Splits "[1] In the beginning … [2] And the earth …" into ["In the beginning …", "And the earth …"]. */
function splitNumbered(text) {
  const out = [];
  const re = /\[(\d{1,3})\]/g;
  const marks = [];
  let m;
  while ((m = re.exec(text))) marks.push({ n: +m[1], at: m.index, end: m.index + m[0].length });
  marks.forEach((mk, i) => {
    const seg = text.slice(mk.end, i + 1 < marks.length ? marks[i + 1].at : text.length);
    out[mk.n - 1] = seg.replace(/\(ESV\)\s*$/, '').replace(/\s+/g, ' ').trim();
  });
  return Array.from(out, (v) => v || '');
}

class OnlineBibles {
  constructor(getSettings) {
    this.getSettings = getSettings;
    this.cache = new Map(); // `${code}:${book}:${chapter}` -> string[]
    this.order = [];
  }

  configured() {
    const s = this.getSettings();
    return { ESV: !!(s.esvKey || '').trim(), NIV: !!(s.apiBibleKey || '').trim() };
  }

  remember(key, verses, code) {
    this.cache.set(key, verses);
    this.order.push(key);
    if (code === 'ESV') {
      // Keep at most 500 ESV verses in memory.
      const count = () => this.order.filter((k) => k.startsWith('ESV:')).reduce((a, k) => a + (this.cache.get(k) || []).length, 0);
      while (count() > 500) {
        const i = this.order.findIndex((k) => k.startsWith('ESV:') && k !== key);
        if (i < 0) break;
        this.cache.delete(this.order[i]);
        this.order.splice(i, 1);
      }
    } else if (this.order.length > 200) {
      this.cache.delete(this.order.shift());
    }
  }

  async chapter(code, book, chapter) {
    const key = `${code}:${book}:${chapter}`;
    if (this.cache.has(key)) return this.cache.get(key);
    let verses;
    if (code === 'ESV') verses = await this.fetchEsv(book, chapter);
    else if (code === 'NIV') verses = await this.fetchApiBible(book, chapter);
    else throw new Error(`Unknown online version ${code}`);
    if (!verses.some(Boolean)) throw new Error(`${code} returned no text for ${BOOK_NAMES[book]} ${chapter}.`);
    this.remember(key, verses, code);
    return verses;
  }

  async get(url, headers) {
    let r;
    try {
      r = await net.fetch(url, { headers });
    } catch (e) {
      throw new Error('No internet connection — online versions need internet. Switch to KJV, WEB or ASV.');
    }
    if (r.status === 401 || r.status === 403) throw new Error('The API key was refused. Check it in Settings → Bible versions.');
    if (r.status === 429) throw new Error('Too many requests to the Bible service. Wait a minute and try again.');
    if (!r.ok) throw new Error(`Bible service error (HTTP ${r.status}).`);
    return r.json();
  }

  async fetchEsv(book, chapter) {
    const key = (this.getSettings().esvKey || '').trim();
    if (!key) throw new Error('Add your free ESV API key in Settings → Bible versions.');
    const q = encodeURIComponent(`${BOOK_NAMES[book]} ${chapter}`);
    const url = `https://api.esv.org/v3/passage/text/?q=${q}&include-passage-references=false&include-verse-numbers=true` +
      '&include-first-verse-numbers=true&include-footnotes=false&include-footnote-body=false&include-headings=false' +
      '&include-short-copyright=false&include-copyright=false&include-selahs=true&indent-paragraphs=0&indent-poetry=false' +
      '&indent-declares=0&indent-psalm-doxology=0&line-length=0';
    const j = await this.get(url, { Authorization: `Token ${key}` });
    return splitNumbered((j.passages || []).join(' '));
  }

  async fetchApiBible(book, chapter) {
    const s = this.getSettings();
    const key = (s.apiBibleKey || '').trim();
    if (!key) throw new Error('Add your free API.Bible key in Settings → Bible versions.');
    const id = (s.nivBibleId || NIV_DEFAULT_ID).trim();
    const url = `${API_BIBLE_BASE}/bibles/${id}/chapters/${USFM[book]}.${chapter}?content-type=text&include-notes=false` +
      '&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true&include-verse-spans=false';
    const j = await this.get(url, { 'api-key': key });
    return splitNumbered((j.data && j.data.content) || '');
  }

  async test(code) {
    const v = await this.chapter(code, 42, 3);
    return v[15] || v.find(Boolean);
  }
}

module.exports = { OnlineBibles, splitNumbered, USFM, NIV_DEFAULT_ID };
