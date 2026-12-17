// Converts the downloaded public-domain Bibles into the compact format the app
// loads: { code, name, books: [ [ [verse1, verse2, ...] /*ch1*/, ... ] /*book*/ ] }
// Usage: node scripts/build-bibles.js <dir with KJV.json, ASV.json, BSB.json, YLT.json, Darby.json, web/json/*.json>
// KJV, ASV, BSB, YLT and Darby come from github.com/scrollmapper/bible_databases (formats/json).
const fs = require('fs');
const path = require('path');
const { BOOKS } = require('../src/shared/books.js');

const src = process.argv[2];
const out = path.join(__dirname, '..', 'data', 'bibles');
fs.mkdirSync(out, { recursive: true });

function fromScrollmapper(file, code, name, fix = (t) => t) {
  const d = JSON.parse(fs.readFileSync(path.join(src, file), 'utf8'));
  if (d.books.length !== 66) throw new Error(`${file}: expected 66 books`);
  const books = d.books.map((b) => b.chapters.map((c) => c.verses.map((v) => fix(v.text.replace(/\s+/g, ' ').trim()))));
  return { code, name, books };
}

function webFileName(bookName) {
  return bookName.toLowerCase().replace(/\s+/g, '') + '.json';
}

function fromWeb() {
  const books = BOOKS.map((b) => {
    const entries = JSON.parse(fs.readFileSync(path.join(src, 'web', 'json', webFileName(b.name)), 'utf8'));
    const chapters = [];
    for (const e of entries) {
      if (!e.chapterNumber || !e.verseNumber || typeof e.value !== 'string') continue;
      const ch = (chapters[e.chapterNumber - 1] ||= []);
      ch[e.verseNumber - 1] = ((ch[e.verseNumber - 1] || '') + ' ' + e.value);
    }
    return chapters.map((ch) => Array.from(ch, (v) => (v || '').replace(/\s+/g, ' ').trim()));
  });
  return { code: 'WEB', name: 'World English Bible', books };
}

const bibles = [
  fromScrollmapper('KJV.json', 'KJV', 'King James Version'),
  fromWeb(),
  fromScrollmapper('ASV.json', 'ASV', 'American Standard Version'),
  fromScrollmapper('BSB.json', 'BSB', 'Berean Standard Bible'),
  fromScrollmapper('YLT.json', 'YLT', "Young's Literal Translation"),
  // The Darby source glues "God" to the word before it ("ofGod").
  fromScrollmapper('Darby.json', 'DBY', 'Darby Translation', (t) => t.replace(/([a-z])God\b/g, '$1 God')),
];

for (const b of bibles) {
  let verses = 0;
  b.books.forEach((bk) => bk.forEach((ch) => { verses += ch.length; }));
  fs.writeFileSync(path.join(out, b.code.toLowerCase() + '.json'), JSON.stringify(b));
  console.log(b.code, verses, 'verses');
}
