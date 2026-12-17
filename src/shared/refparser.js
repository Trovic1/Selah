/* Turns live speech transcripts into Bible references and version switches.
 *   "turn with me to John chapter three verse sixteen"  -> John 3:16
 *   "Romans 8 and verse 28 in the King James"          -> Romans 8:28 + KJV
 *   "first Corinthians thirteen verses four to seven"   -> 1 Corinthians 13:4-7
 *   "look at verse 18"  (after John 3:16)              -> John 3:18 (contextual)
 */
(function (root) {
  const { BOOKS } = typeof module !== 'undefined' && module.exports ? require('./books.js') : root.Books;

  // ---------- number words -> digits ----------
  const UNITS = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
    ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
    seventeen: 17, eighteen: 18, nineteen: 19,
  };
  const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const ORDINAL_VERSE = {
    first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  };

  function isNumWord(w) { return w in UNITS || w in TENS || w === 'hundred'; }

  function wordsToDigits(text) {
    const toks = text.split(' ');
    const out = [];
    for (let i = 0; i < toks.length; i++) {
      const w = toks[i];
      const startsNumber = isNumWord(w) && w !== 'hundred' || (w === 'a' && toks[i + 1] === 'hundred');
      if (!startsNumber) { out.push(w); continue; }
      let total = 0, cur = 0, j = i, used = false;
      while (j < toks.length) {
        const t = toks[j];
        if (t === 'a' && toks[j + 1] === 'hundred' && !used) { cur = 1; used = true; j++; continue; }
        if (t in UNITS) {
          if (used && cur % 10 !== 0) break;          // "three sixteen" = two numbers
          if (used && cur >= 10 && cur < 20) break;   // "eleven five"
          if (used && cur % 100 !== 0 && UNITS[t] >= 10) break; // "twenty twelve"
          cur += UNITS[t]; used = true; j++; continue;
        }
        if (t in TENS) {
          if (used && cur % 100 !== 0) break;
          cur += TENS[t]; used = true; j++; continue;
        }
        if (t === 'hundred' && used && cur > 0 && cur < 10) { cur *= 100; j++; continue; }
        if (t === 'and' && used && cur % 100 === 0 && cur > 0 && toks[j + 1] && (toks[j + 1] in UNITS || toks[j + 1] in TENS)) { j++; continue; }
        break;
      }
      if (!used) { out.push(w); continue; }
      total += cur;
      out.push(String(total));
      i = j - 1;
    }
    return out.join(' ');
  }

  function normalize(raw) {
    let t = ' ' + String(raw).toLowerCase() + ' ';
    t = t.replace(/[’‘`]/g, "'").replace(/[“”"]/g, ' ');
    t = t.replace(/(\d)\s*[–—-]\s*(\d)/g, '$1 to $2');          // 16-18
    t = t.replace(/(\d)\s*[:.]\s*(\d)/g, '$1 : $2');            // 3:16, 3.16
    t = t.replace(/(\d)(st|nd|rd|th)\b/g, '$1$2');
    t = t.replace(/([a-z])-([a-z])/g, '$1 $2');                  // twenty-three
    t = t.replace(/[^a-z0-9: ]+/g, ' ');
    t = t.replace(/\s+/g, ' ').trim();
    t = wordsToDigits(t);
    // "verse number 5", "the 5th verse" -> "verse 5"
    t = t.replace(/\bverse number (\d+)/g, 'verse $1');
    t = t.replace(/\bthe (\d+)(?:st|nd|rd|th) verse\b/g, 'verse $1');
    t = t.replace(/\b(?:the )?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) verse\b/g,
      (m, w) => 'verse ' + ORDINAL_VERSE[w]);
    t = t.replace(/\bverses? (?:number )?(\d+)/g, (m) => m.replace(' number', ''));
    return t;
  }

  // ---------- book regexes ----------
  const NUM_PREFIX = {
    1: '(?:1|1st|first|one|i)',
    2: '(?:2|2nd|second|two|ii)',
    3: '(?:3|3rd|third|three|iii)',
  };
  const BOOK_RES = BOOKS.map((b) => {
    const names = b.spoken.join('|');
    const core = b.num
      ? `(?:the )?${NUM_PREFIX[b.num]} (?:book of )?(?:${names})|(?:the )?(?:${['first', 'second', 'third'][b.num - 1]}) (?:epistle|letter|book) of (?:${names})`
      : `(?:the (?:book|gospel|epistle|letter) of )?(?:saint |st )?(?:${names})`;
    return new RegExp(`\\b(?:${core})\\b`, 'g');
  });

  const SEP_VERSE = '(?:\\s*:\\s*|\\s+(?:and\\s+)?(?:from\\s+)?(?:verses?|vs|v)\\s+|\\s+)';
  const RANGE = '(?:\\s+(?:(?:to|through|thru|till|until|-)\\s+(?:verses?\\s+)?|and\\s+)(\\d{1,3}))?';
  const AFTER_BOOK = new RegExp(`^\\s*(?:chapter\\s+)?(\\d{1,3})(?:${SEP_VERSE}(\\d{1,3})${RANGE})?`);
  const LEAD_IN = /(?:\b(?:(?:turn|turning|go|going|open|opened|opening|flip|look)(?: with me| back| over| your bibles?)* to(?: the book of)?|book of|gospel of|in|from|reads?|reading)\s*)$/;

  const VERSIONS = [
    { code: 'NKJV', re: /\b(?:new king james|nkjv|n k j v)\b/ },
    { code: 'KJV', re: /\b(?:king james|kjv|k j v|authori[sz]ed version)\b/ },
    { code: 'NASB', re: /\b(?:new american standard|nasb)\b/ },
    { code: 'ASV', re: /\b(?:american standard|asv|a s v)\b/ },
    { code: 'WEB', re: /\b(?:world english)\b/ },
    { code: 'BSB', re: /\b(?:berean(?: standard)?|bsb|b s b)\b/ },
    { code: 'YLT', re: /\b(?:young(?:'?s| s)? literal|ylt|y l t)\b/ },
    { code: 'DBY', re: /\b(?:darby)\b/ },
    { code: 'ESV', re: /\b(?:english standard|esv|e s v)\b/ },
    { code: 'NIV', re: /\b(?:new international|niv|n i v)\b/ },
    { code: 'NLT', re: /\b(?:new living|nlt|n l t)\b/ },
    { code: 'AMP', re: /\b(?:amplified|amp version)\b/ },
    { code: 'MSG', re: /\b(?:the message (?:bible|translation|version))\b/ },
    { code: 'GNT', re: /\b(?:good news (?:bible|translation))\b/ },
  ];

  /**
   * parse(text, opts)
   *   opts.context  {book, chapter} of the last reference, for "verse 18" style follow-ups
   *   opts.validate (book, chapter, verse) => boolean, to drop impossible references
   * returns { normalized, refs: [{book, bookName, chapter, verse, verseEnd, contextual, index, label}], versions: [{code, index}] }
   */
  function parse(text, opts = {}) {
    const t = normalize(text);
    const validate = opts.validate || (() => true);
    const found = [];

    BOOKS.forEach((b, bi) => {
      const re = BOOK_RES[bi];
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(t))) {
        const rest = t.slice(m.index + m[0].length);
        const a = AFTER_BOOK.exec(rest);
        if (!a) { re.lastIndex = m.index + 1; continue; }
        const chapter = +a[1];
        let verse = a[2] ? +a[2] : null;
        let verseEnd = a[3] ? +a[3] : null;
        const hasChapterWord = /^\s*chapter/.test(rest);
        if (b.ambiguous && verse == null && !hasChapterWord && !LEAD_IN.test(t.slice(0, m.index))) continue;
        // "Psalm 23 1 2 3" etc: a "verse" bigger than allowed drops back to chapter-only
        if (verse != null && !validate(bi, chapter, verse)) { verse = null; verseEnd = null; }
        if (!validate(bi, chapter, verse || 1)) continue;
        if (verseEnd != null && (verseEnd <= verse || !validate(bi, chapter, verseEnd))) verseEnd = null;
        found.push({
          book: bi, chapter, verse, verseEnd, contextual: false,
          index: m.index, end: m.index + m[0].length + a[0].length,
        });
      }
    });

    // Prefer the longest match when two overlap (e.g. "1 John 3" vs "John 3").
    found.sort((x, y) => x.index - y.index || (y.end - y.index) - (x.end - x.index));
    const refs = [];
    for (const f of found) {
      const last = refs[refs.length - 1];
      if (last && f.index < last.end) {
        if (f.end - f.index > last.end - last.index) refs[refs.length - 1] = f;
        continue;
      }
      refs.push(f);
    }

    // Contextual follow-ups: "verse 18", "verses 4 to 7", "chapter 4 verse 2" with no book.
    let ctx = opts.context ? { ...opts.context } : null;
    if (refs.length) ctx = { book: refs[refs.length - 1].book, chapter: refs[refs.length - 1].chapter };
    const CTX_RE = /\b(?:chapter\s+(\d{1,3})\s+(?:and\s+)?)?verses?\s+(\d{1,3})(?:\s+(?:to|through|thru|till|until|-)\s+(?:verses?\s+)?(\d{1,3}))?/g;
    let m;
    const contextual = [];
    while ((m = CTX_RE.exec(t))) {
      if (refs.some((r) => m.index >= r.index && m.index < r.end)) continue;
      // which context applies: the latest explicit ref before this point, else opts.context
      const before = refs.filter((r) => r.end <= m.index).pop();
      const c = before ? { book: before.book, chapter: before.chapter } : (opts.context || null);
      if (!c) continue;
      const chapter = m[1] ? +m[1] : c.chapter;
      const verse = +m[2];
      if (!validate(c.book, chapter, verse)) continue;
      let verseEnd = m[3] ? +m[3] : null;
      if (verseEnd != null && (verseEnd <= verse || !validate(c.book, chapter, verseEnd))) verseEnd = null;
      contextual.push({ book: c.book, chapter, verse, verseEnd, contextual: true, index: m.index, end: m.index + m[0].length });
    }

    const all = refs.concat(contextual).sort((a, b) => a.index - b.index);
    all.forEach((r) => {
      r.bookName = BOOKS[r.book].name;
      r.label = formatRef(r);
    });

    const versions = [];
    for (const v of VERSIONS) {
      const r = new RegExp(v.re.source, 'g');
      let vm;
      while ((vm = r.exec(t))) {
        if (versions.some((x) => vm.index >= x.index && vm.index < x.end)) continue;
        versions.push({ code: v.code, index: vm.index, end: vm.index + vm[0].length });
      }
    }
    versions.sort((a, b) => a.index - b.index);

    return { normalized: t, refs: all, versions, context: ctx };
  }

  function formatRef(r) {
    let s = `${BOOKS[r.book].name} ${r.chapter}`;
    if (r.verse != null) s += `:${r.verse}`;
    if (r.verseEnd != null) s += `-${r.verseEnd}`;
    return s;
  }

  // Typed search: "jn 3 16", "john 3:16-18", "1 cor 13", "ps23"
  function parseTyped(input, validate) {
    const { TYPED } = typeof module !== 'undefined' && module.exports ? require('./books.js') : root.Books;
    const s = String(input).toLowerCase().trim().replace(/\s+/g, ' ');
    const m = /^((?:[123]\s?)?[a-z][a-z ]*?)\.?\s*(\d{1,3})?(?:\s*[: .,]\s*(\d{1,3}))?(?:\s*[-–]\s*(\d{1,3}))?$/.exec(s);
    if (!m) return null;
    const key = m[1].replace(/\s+/g, '');
    let book = TYPED[key];
    if (book == null) {
      // prefix match on full names ("phili" -> Philippians, "1 jo" -> 1 John)
      const cand = BOOKS.filter((b) => b.name.toLowerCase().replace(/\s+/g, '').startsWith(key));
      if (cand.length) book = cand[0].index;
    }
    if (book == null) {
      // spoken-style names ("first john", "song of songs")
      const p = parse(`${m[1]} ${m[2] || 1}${m[3] ? ' ' + m[3] : ''}`, { validate });
      if (p.refs.length) book = p.refs[0].book;
    }
    if (book == null) return null;
    const chapter = m[2] ? +m[2] : 1;
    const verse = m[3] ? +m[3] : null;
    const verseEnd = m[4] ? +m[4] : null;
    const r = { book, chapter, verse, verseEnd };
    if (validate && !validate(book, chapter, verse || 1)) return null;
    r.label = formatRef(r);
    return r;
  }

  const api = { parse, parseTyped, normalize, formatRef, VERSIONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RefParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
