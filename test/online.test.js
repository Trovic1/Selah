const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const orig = Module._load;
Module._load = function (r, ...a) { return r === 'electron' ? { net: {} } : orig.call(this, r, ...a); };
const { splitNumbered, USFM, OSIS, parseNlt, OnlineBibles } = require('../src/main/online.js');

test('splits ESV-style numbered text', () => {
  const v = splitNumbered('[1] Now there was a man of the Pharisees named Nicodemus,\n a ruler of the Jews. [2] This man came to Jesus by night (ESV)');
  assert.deepStrictEqual(v, ['Now there was a man of the Pharisees named Nicodemus, a ruler of the Jews.', 'This man came to Jesus by night']);
});

test('splits API.Bible-style text and keeps gaps for missing verses', () => {
  const v = splitNumbered('     [1] First verse.  [3] Third verse.');
  assert.deepStrictEqual(v, ['First verse.', '', 'Third verse.']);
});

test('USFM table covers 66 books', () => {
  assert.strictEqual(USFM.length, 66);
  assert.strictEqual(USFM[42], 'JHN');
});

test('parses NLT API html: drops headings, footnotes and verse numbers', () => {
  const html = `<div id="bibletext"><section><h2 class="bk_ch_vs_header">Exodus 3, NLT</h2>
    <verse_export orig="exod_3_15" bk="exod" ch="3" vn="15">
      <h2 class="chapter-number"><span class="cw">Exodus</span>&nbsp;<span class="cw_ch">3</span></h2>
      <h3 class="subhead">Moses and the Burning Bush</h3>
      <p class="body-ch-hd"><span class="vn">15</span>God also said to Moses, &#8220;Say this: <span class="sc">Yahweh</span>,<a class="a-tn">*</a><span class="tn"><span class="tn-ref">3:15</span> <em>Yahweh</em> note text.</span> the God of your ancestors.&#8221;</p>
    </verse_export>
    <verse_export orig="exod_3_16" bk="exod" ch="3" vn="16"><p class="poet1"><span class="vn">16</span>First line,</p><p class="poet2">second line.</p></verse_export>
  </section></div>`;
  assert.deepStrictEqual(parseNlt(html), {
    15: 'God also said to Moses, “Say this: Yahweh, the God of your ancestors.”',
    16: 'First line, second line.',
  });
});

test('OSIS table covers all 66 books', () => {
  assert.strictEqual(OSIS.length, 66);
  assert.strictEqual(OSIS[18], 'Ps');
  assert.strictEqual(OSIS[64], 'Jude');
});

test('NLT without a key fetches in 50-verse pages', async () => {
  const ob = new OnlineBibles(() => ({}));
  const asked = [];
  ob.get = async (url) => {
    const ref = decodeURIComponent(/ref=([^&]+)/.exec(url)[1]);
    asked.push(ref);
    const [from, to] = ref.split('.')[2].split('-').map(Number);
    let h = '';
    for (let n = from; n <= Math.min(to, 70); n++) h += `<verse_export vn="${n}"><p><span class="vn">${n}</span>v${n}</p></verse_export>`;
    return h;
  };
  const v = await ob.chapter('NLT', 18, 119);
  assert.deepStrictEqual(asked, ['Ps.119.1-50', 'Ps.119.51-100']);
  assert.strictEqual(v.length, 70);
  assert.strictEqual(v[69], 'v70');
});

test('finds the NKJV Bible ID on the API.Bible plan', async () => {
  const ob = new OnlineBibles(() => ({ apiBibleKey: 'k' }));
  const paths = [];
  ob.apiBible = async (path) => {
    paths.push(path);
    if (path.startsWith('/bibles?')) return { data: [{ id: 'kjv1', abbreviation: 'engKJV', name: 'King James' }, { id: 'nk1', abbreviation: 'NKJV', name: 'New King James Version' }] };
    return { data: { content: '[1] In the beginning was the Word.' } };
  };
  const v = await ob.chapter('NKJV', 42, 1);
  assert.strictEqual(v[0], 'In the beginning was the Word.');
  assert.ok(paths[1].startsWith('/bibles/nk1/chapters/JHN.1?'));
});

test('explains when the plan has no NKJV', async () => {
  const ob = new OnlineBibles(() => ({ apiBibleKey: 'k' }));
  ob.apiBible = async () => ({ data: [{ id: 'x', abbreviation: 'engKJV', name: 'King James' }] });
  await assert.rejects(ob.chapter('NKJV', 42, 1), /plan doesn't include the NKJV/);
});
