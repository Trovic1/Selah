/* The 66 books of the Protestant canon, with the ways people say them out loud.
 * `spoken` entries are regex fragments matched against normalized (lowercase,
 * number-words-to-digits) speech. `num` marks numbered books (1 John etc.).
 * `ambiguous` books are also common words/names, so a bare "Mark 2" is not
 * enough — the parser needs a verse, the word "chapter", or a lead-in like
 * "turn to". */
(function (root) {
  const B = (name, spoken, opts = {}) => ({ name, spoken, ...opts });
  const BOOKS = [
    B('Genesis', ['genesis', 'gen']),
    B('Exodus', ['exodus', 'exod']),
    B('Leviticus', ['leviticus', 'levitikus', 'lev']),
    B('Numbers', ['numbers'], { ambiguous: true }),
    B('Deuteronomy', ['deuteronomy', 'deutoronomy', 'deut']),
    B('Joshua', ['joshua'], { ambiguous: true }),
    B('Judges', ['judges'], { ambiguous: true }),
    B('Ruth', ['ruth'], { ambiguous: true }),
    B('1 Samuel', ['samuel'], { num: 1 }),
    B('2 Samuel', ['samuel'], { num: 2 }),
    B('1 Kings', ['kings?'], { num: 1 }),
    B('2 Kings', ['kings?'], { num: 2 }),
    B('1 Chronicles', ['chronicles?'], { num: 1 }),
    B('2 Chronicles', ['chronicles?'], { num: 2 }),
    B('Ezra', ['ezra']),
    B('Nehemiah', ['nehemiah', 'nehemia']),
    B('Esther', ['esther'], { ambiguous: true }),
    B('Job', ['job'], { ambiguous: true }),
    B('Psalms', ['psalms?', 'psalm', 'psa', 'sams?']),
    B('Proverbs', ['proverbs?', 'prov']),
    B('Ecclesiastes', ['ecclesiastes', 'ecclesiastics', 'eccles']),
    B('Song of Solomon', ['songs? of solomon', 'songs? of songs', 'canticles']),
    B('Isaiah', ['isaiah', 'isaiahs', 'isaia', 'isiah']),
    B('Jeremiah', ['jeremiah', 'jeremia']),
    B('Lamentations', ['lamentations?']),
    B('Ezekiel', ['ezekiel', 'ezekial']),
    B('Daniel', ['daniel'], { ambiguous: true }),
    B('Hosea', ['hosea']),
    B('Joel', ['joel'], { ambiguous: true }),
    B('Amos', ['amos'], { ambiguous: true }),
    B('Obadiah', ['obadiah']),
    B('Jonah', ['jonah'], { ambiguous: true }),
    B('Micah', ['micah'], { ambiguous: true }),
    B('Nahum', ['nahum']),
    B('Habakkuk', ['habakkuk', 'habakuk', 'habbakuk', 'habacuc']),
    B('Zephaniah', ['zephaniah']),
    B('Haggai', ['haggai', 'hagai']),
    B('Zechariah', ['zechariah', 'zachariah', 'zacharia']),
    B('Malachi', ['malachi']),
    B('Matthew', ['matthew', 'mathew', 'matt']),
    B('Mark', ['mark'], { ambiguous: true }),
    B('Luke', ['luke'], { ambiguous: true }),
    B('John', ['john'], { ambiguous: true }),
    B('Acts', ['(?:the )?acts(?: of the apostles)?'], { ambiguous: true }),
    B('Romans', ['romans', 'roman']),
    B('1 Corinthians', ['corinthians?'], { num: 1 }),
    B('2 Corinthians', ['corinthians?'], { num: 2 }),
    B('Galatians', ['galatians', 'galatian']),
    B('Ephesians', ['ephesians', 'ephesian']),
    B('Philippians', ['philippians', 'phillipians', 'philipians', 'phillippians']),
    B('Colossians', ['colossians', 'colossian']),
    B('1 Thessalonians', ['thessalonians?'], { num: 1 }),
    B('2 Thessalonians', ['thessalonians?'], { num: 2 }),
    B('1 Timothy', ['timothy'], { num: 1 }),
    B('2 Timothy', ['timothy'], { num: 2 }),
    B('Titus', ['titus'], { ambiguous: true }),
    B('Philemon', ['philemon']),
    B('Hebrews', ['hebrews', 'hebrew']),
    B('James', ['james'], { ambiguous: true }),
    B('1 Peter', ['peter'], { num: 1 }),
    B('2 Peter', ['peter'], { num: 2 }),
    B('1 John', ['john'], { num: 1 }),
    B('2 John', ['john'], { num: 2 }),
    B('3 John', ['john'], { num: 3 }),
    B('Jude', ['jude'], { ambiguous: true }),
    B('Revelation', ['revelations?', 'revelation of (?:saint |st )?john', 'the revelation']),
  ];
  BOOKS.forEach((b, i) => { b.index = i; });

  // Short forms for typing in the search box (e.g. "jn 3 16", "1co 13").
  const TYPED = {
    gn: 0, ge: 0, ex: 1, lv: 2, nu: 3, num: 3, dt: 4, jos: 5, josh: 5, jdg: 6, judg: 6, ru: 7,
    '1sa': 8, '1sam': 8, '2sa': 9, '2sam': 9, '1ki': 10, '1kgs': 10, '2ki': 11, '2kgs': 11,
    '1ch': 12, '1chr': 12, '2ch': 13, '2chr': 13, ezr: 14, ne: 15, neh: 15, es: 16, est: 16,
    jb: 17, ps: 18, pss: 18, pr: 19, pro: 19, ec: 20, ecc: 20, so: 21, sos: 21, song: 21,
    is: 22, isa: 22, je: 23, jer: 23, la: 24, lam: 24, eze: 25, ezk: 25, ezek: 25, da: 26, dan: 26,
    ho: 27, hos: 27, jl: 28, am: 29, ob: 30, obad: 30, jon: 31, mi: 32, mic: 32, na: 33, nah: 33,
    hab: 34, zep: 35, zeph: 35, hag: 36, zec: 37, zech: 37, mal: 38, mt: 39, mat: 39, mk: 40,
    mr: 40, mar: 40, lk: 41, lu: 41, jn: 42, jhn: 42, ac: 43, act: 43, ro: 44, rom: 44, rm: 44,
    '1co': 45, '1cor': 45, '2co': 46, '2cor': 46, ga: 47, gal: 47, ep: 48, eph: 48,
    php: 49, phil: 49, col: 50, '1th': 51, '1thess': 51, '2th': 52, '2thess': 52,
    '1ti': 53, '1tim': 53, '2ti': 54, '2tim': 54, tit: 55, phm: 56, phlm: 56, heb: 57,
    jas: 58, jm: 58, '1pe': 59, '1pet': 59, '2pe': 60, '2pet': 60, '1jn': 61, '1jo': 61,
    '2jn': 62, '2jo': 62, '3jn': 63, '3jo': 63, jud: 64, re: 65, rev: 65,
  };

  const api = { BOOKS, TYPED };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Books = api;
})(typeof window !== 'undefined' ? window : globalThis);
