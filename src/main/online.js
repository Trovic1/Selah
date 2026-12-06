// Online Bible versions that can't be bundled for copyright reasons:
//  - ESV via Crossway's ESV API (api.esv.org) — free non-commercial key.
//  - NIV and NKJV via API.Bible — one free non-commercial key; which versions
//    you get depends on your API.Bible plan.
//  - NLT via Tyndale's NLT API (api.nlt.to) — works without a key (50 verses per
//    request, 500 requests a day); a free key lifts those limits.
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
// API.Bible moved to rest.api.bible; the old host is kept as a fallback.
const API_BIBLE_HOSTS = ['https://rest.api.bible/v1', 'https://api.scripture.api.bible/v1'];
// How API.Bible names each version, for finding its Bible ID on the user's plan.
const API_BIBLE_MATCH = {
  NIV: { abbr: /^NIV/i, name: /new international version/i, setting: 'nivBibleId', fallback: NIV_DEFAULT_ID },
  NKJV: { abbr: /^NKJV/i, name: /new king james/i, setting: 'nkjvBibleId' },
};

// OSIS book names, which the NLT API understands (e.g. "1Sam.3", "Ps.23").
const OSIS = ['Gen', 'Exod', 'Lev', 'Num', 'Deut', 'Josh', 'Judg', 'Ruth', '1Sam', '2Sam', '1Kgs', '2Kgs', '1Chr', '2Chr', 'Ezra', 'Neh',
  'Esth', 'Job', 'Ps', 'Prov', 'Eccl', 'Song', 'Isa', 'Jer', 'Lam', 'Ezek', 'Dan', 'Hos', 'Joel', 'Amos', 'Obad', 'Jonah', 'Mic', 'Nah',
  'Hab', 'Zeph', 'Hag', 'Zech', 'Mal', 'Matt', 'Mark', 'Luke', 'John', 'Acts', 'Rom', '1Cor', '2Cor', 'Gal', 'Eph', 'Phil', 'Col', '1Thess',
  '2Thess', '1Tim', '2Tim', 'Titus', 'Phlm', 'Heb', 'Jas', '1Pet', '2Pet', '1John', '2John', '3John', 'Jude', 'Rev'];

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…' };
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1));
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Removes every element with the given class, including nested children of the same tag. */
function removeByClass(html, cls) {
  const open = new RegExp(`<(\\w+)\\b[^>]*class="[^"]*\\b${cls}\\b[^"]*"[^>]*>`, 'i');
  let m;
  while ((m = open.exec(html))) {
    const tag = m[1].toLowerCase();
    const re = new RegExp(`<${tag}\\b[^>]*>|</${tag}>`, 'gi');
    re.lastIndex = m.index + m[0].length;
    let depth = 1, t, end = html.length;
    while ((t = re.exec(html))) {
      depth += t[0][1] === '/' ? -1 : 1;
      if (!depth) { end = t.index + t[0].length; break; }
    }
    html = html.slice(0, m.index) + html.slice(end);
  }
  return html;
}

/** Parses the NLT API's HTML (<verse_export vn="16">…</verse_export>) into {verseNumber: text}. */
function parseNlt(html) {
  const out = {};
  const re = /<verse_export\b([^>]*)>([\s\S]*?)<\/verse_export>/gi;
  let m;
  while ((m = re.exec(html))) {
    const vn = +((/\bvn="(\d+)"/.exec(m[1]) || [])[1]);
    if (!vn) continue;
    let body = m[2].replace(/<h\d\b[^>]*>[\s\S]*?<\/h\d>/gi, '');
    for (const c of ['tn', 'tn-ref', 'a-tn', 'vn']) body = removeByClass(body, c);
    const text = decodeEntities(body.replace(/<[^>]+>/g, ' ')).replace(/\*/g, '').replace(/\s+/g, ' ').replace(/\s+([,.;:!?’”)])/g, '$1').trim();
    out[vn] = out[vn] ? out[vn] + ' ' + text : text;
  }
  return out;
}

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
    const ab = !!(s.apiBibleKey || '').trim();
    return { ESV: !!(s.esvKey || '').trim(), NIV: ab, NKJV: ab, NLT: true };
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
    else if (API_BIBLE_MATCH[code]) verses = await this.fetchApiBible(code, book, chapter);
    else if (code === 'NLT') verses = await this.fetchNlt(book, chapter);
    else throw new Error(`Unknown online version ${code}`);
    if (!verses.some(Boolean)) throw new Error(`${code} returned no text for ${BOOK_NAMES[book]} ${chapter}.`);
    this.remember(key, verses, code);
    return verses;
  }

  async get(url, headers, as = 'json') {
    let r;
    try {
      r = await net.fetch(url, { headers });
    } catch (e) {
      const err = new Error('No internet connection — online versions need internet. Switch to KJV, WEB or ASV.');
      err.offline = true;
      throw err;
    }
    if (r.status === 401 || r.status === 403) throw Object.assign(new Error('The API key was refused. Check it in Settings → Bible versions.'), { status: r.status });
    if (r.status === 429) throw new Error('Too many requests to the Bible service. Wait a minute and try again.');
    if (!r.ok) throw Object.assign(new Error(`Bible service error (HTTP ${r.status}).`), { status: r.status });
    return as === 'text' ? r.text() : r.json();
  }

  /** GET from API.Bible, trying the current host first and the old one if it can't be reached. */
  async apiBible(path, key) {
    let last;
    for (const host of this.apiHost ? [this.apiHost] : API_BIBLE_HOSTS) {
      try {
        const j = await this.get(host + path, { 'api-key': key });
        this.apiHost = host;
        return j;
      } catch (e) {
        last = e;
        if (!e.offline && e.status !== 404) throw e;
      }
    }
    throw last;
  }

  /** Finds the Bible ID for NIV/NKJV on the user's API.Bible plan. */
  async bibleId(code, key) {
    const s = this.getSettings();
    const want = API_BIBLE_MATCH[code];
    const custom = (s[want.setting] || '').trim();
    if (custom) return custom;
    this.ids = this.ids || {};
    if (this.ids[code]) return this.ids[code];
    let list = [];
    try {
      list = (await this.apiBible('/bibles?language=eng', key)).data || [];
    } catch (e) {
      if (!want.fallback) throw e;
    }
    const hit = list.find((b) => want.abbr.test(b.abbreviation || '') || want.abbr.test(b.abbreviationLocal || '')) ||
      list.find((b) => want.name.test(b.name || '') || want.name.test(b.nameLocal || ''));
    const id = hit ? hit.id : want.fallback;
    if (!id) throw new Error(`Your API.Bible plan doesn't include the ${code}. Add it on your plan page at api.bible, then try again.`);
    this.ids[code] = id;
    return id;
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

  async fetchApiBible(code, book, chapter) {
    const key = (this.getSettings().apiBibleKey || '').trim();
    if (!key) throw new Error('Add your free API.Bible key in Settings → Bible versions.');
    const id = await this.bibleId(code, key);
    const path = `/bibles/${id}/chapters/${USFM[book]}.${chapter}?content-type=text&include-notes=false` +
      '&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true&include-verse-spans=false';
    let j;
    try {
      j = await this.apiBible(path, key);
    } catch (e) {
      if (e.status === 403 || e.status === 404) {
        throw new Error(`Your API.Bible plan doesn't include the ${code}. Add it on your plan page at api.bible, then try again.`);
      }
      throw e;
    }
    return splitNumbered((j.data && j.data.content) || '');
  }

  async fetchNlt(book, chapter) {
    const key = (this.getSettings().nltKey || '').trim() || 'TEST';
    const ref = `${OSIS[book]}.${chapter}`;
    const url = (r) => `https://api.nlt.to/api/passages?ref=${encodeURIComponent(r)}&version=NLT&key=${encodeURIComponent(key)}`;
    const verses = [];
    const take = (html) => { const got = parseNlt(html); for (const n in got) verses[n - 1] = got[n]; return Object.keys(got).length; };
    if (key !== 'TEST') {
      take(await this.get(url(ref), {}, 'text'));
    } else {
      // Without a key the API returns at most 50 verses per request.
      for (let from = 1; from < 200; from += 50) {
        const n = take(await this.get(url(`${ref}.${from}-${from + 49}`), {}, 'text'));
        if (n < 50) break;
      }
    }
    return Array.from(verses, (v) => v || '');
  }

  async test(code) {
    const v = await this.chapter(code, 42, 3);
    return v[15] || v.find(Boolean);
  }
}

module.exports = { OnlineBibles, splitNumbered, parseNlt, removeByClass, USFM, OSIS, NIV_DEFAULT_ID };
