const test = require('node:test');
const assert = require('node:assert');
const { parse, parseTyped, normalize } = require('../src/shared/refparser.js');
const kjv = require('../data/bibles/kjv.json');

const validate = (b, c, v) => {
  const ch = kjv.books[b] && kjv.books[b][c - 1];
  return !!ch && (v == null || (v >= 1 && v <= ch.length));
};
const labels = (text, opts = {}) => parse(text, { validate, ...opts }).refs.map((r) => r.label);

const CASES = [
  ['Turn with me to John chapter three verse sixteen', ['John 3:16']],
  ['John 3:16 says for God so loved the world', ['John 3:16']],
  ['John 3.16', ['John 3:16']],
  ['Romans 8, 28', ['Romans 8:28']],
  ['Romans chapter 8 and verse 28', ['Romans 8:28']],
  ['romans eight twenty eight', ['Romans 8:28']],
  ['First Corinthians thirteen verses four to seven', ['1 Corinthians 13:4-7']],
  ['1st Corinthians 13:4-7', ['1 Corinthians 13:4-7']],
  ['second Timothy two fifteen', ['2 Timothy 2:15']],
  ['Psalm 23', ['Psalms 23']],
  ['psalms one hundred and nineteen verse one hundred and five', ['Psalms 119:105']],
  ['Psalm a hundred and twenty one', ['Psalms 121']],
  ['Genesis chapter 1 verse 1 to 3', ['Genesis 1:1-3']],
  ['first John 1 9', ['1 John 1:9']],
  ['1 John chapter 4 verse 8', ['1 John 4:8']],
  ['third John verse 2', []], // no chapter -> not a reference (single-chapter books need "chapter 1")
  ['the book of Revelation chapter 21 verse 4', ['Revelation 21:4']],
  ['Revelations 3 20', ['Revelation 3:20']],
  ['Philippians four thirteen', ['Philippians 4:13']],
  ['Phillipians 4:13', ['Philippians 4:13']],
  ['Song of Solomon 2 4', ['Song of Solomon 2:4']],
  ['Isaiah forty verse thirty one', ['Isaiah 40:31']],
  ['Hebrews eleven one and verse six', ['Hebrews 11:1', 'Hebrews 11:6']],
  ['Jeremiah twenty-nine eleven', ['Jeremiah 29:11']],
  ['Proverbs 3 verses 5 and 6', ['Proverbs 3:5-6']],
  ['let us read Matthew 6 33 and then Romans 12 2', ['Matthew 6:33', 'Romans 12:2']],
  // ambiguous names
  ['Mark 2 things I want you to know', []],
  ['I want to mark two points', []],
  ['turn to Mark 2', ['Mark 2']],
  ['Mark chapter 2', ['Mark 2']],
  ['Mark 2 verse 17', ['Mark 2:17']],
  ['my friend John said 3 things', []],
  ['James 1 2', ['James 1:2']],
  ['in Acts 2', ['Acts 2']],
  ['the acts of the apostles chapter 2 verse 38', ['Acts 2:38']],
  ['Job 19 25', ['Job 19:25']],
  ['he lost his job 2 years ago', []],
  // invalid chapters/verses
  ['John 30:1', []],
  ['John 3:99', ['John 3']],
];

for (const [input, want] of CASES) {
  test(input, () => assert.deepStrictEqual(labels(input), want));
}

test('contextual verse after a reference in the same text', () => {
  assert.deepStrictEqual(labels('John 3:16 and then look at verse 18'), ['John 3:16', 'John 3:18']);
});

test('contextual verse uses previous context', () => {
  const r = parse('now look at verse eighteen', { validate, context: { book: 42, chapter: 3 } });
  assert.deepStrictEqual(r.refs.map((x) => x.label), ['John 3:18']);
  assert.strictEqual(r.refs[0].contextual, true);
});

test('contextual chapter and verse', () => {
  const r = parse('chapter four verse two', { validate, context: { book: 42, chapter: 3 } });
  assert.deepStrictEqual(r.refs.map((x) => x.label), ['John 4:2']);
});

test('versions', () => {
  const v = (t) => parse(t, { validate }).versions.map((x) => x.code);
  assert.deepStrictEqual(v('read it in the King James'), ['KJV']);
  assert.deepStrictEqual(v('the New King James says'), ['NKJV']);
  assert.deepStrictEqual(v('ESV renders it'), ['ESV']);
  assert.deepStrictEqual(v('American Standard Version'), ['ASV']);
  assert.deepStrictEqual(v('World English Bible'), ['WEB']);
  assert.deepStrictEqual(v('amplified version please'), ['AMP']);
  assert.deepStrictEqual(v('NIV, then KJV'), ['NIV', 'KJV']);
  assert.deepStrictEqual(v('the Berean Standard Bible says'), ['BSB']);
  assert.deepStrictEqual(v("Young's Literal has it"), ['YLT']);
  assert.deepStrictEqual(v('in the Darby translation'), ['DBY']);
});

test('number normalization', () => {
  assert.strictEqual(normalize('one hundred and nineteen'), '119');
  assert.strictEqual(normalize('three sixteen'), '3 16');
  assert.strictEqual(normalize('twenty three'), '23');
  assert.strictEqual(normalize('eleven five'), '11 5');
  assert.strictEqual(normalize('a hundred and five'), '105');
  assert.strictEqual(normalize('the third verse'), 'verse 3');
});

test('typed search', () => {
  const t = (s) => (parseTyped(s, validate) || {}).label;
  assert.strictEqual(t('jn 3 16'), 'John 3:16');
  assert.strictEqual(t('john 3:16-18'), 'John 3:16-18');
  assert.strictEqual(t('1 cor 13'), '1 Corinthians 13');
  assert.strictEqual(t('1co 13 4'), '1 Corinthians 13:4');
  assert.strictEqual(t('ps23'), 'Psalms 23');
  assert.strictEqual(t('phil 4 13'), 'Philippians 4:13');
  assert.strictEqual(t('rev'), 'Revelation 1');
  assert.strictEqual(t('first john 4 8'), '1 John 4:8');
  assert.strictEqual(t('zzz 1'), undefined);
});
