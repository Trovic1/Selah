const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const orig = Module._load;
Module._load = function (r, ...a) { return r === 'electron' ? { net: {} } : orig.call(this, r, ...a); };
const { splitNumbered, USFM } = require('../src/main/online.js');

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
