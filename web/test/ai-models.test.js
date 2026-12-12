'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

test('belge model profili: çevrimiçi varsayılan ve platforma göre yerel OCR', async () => {
  const { aiModels } = await import('../js/fc.mjs');
  const doc = aiModels.document;
  assert.equal(doc.online.preferred, 'gemini-4-hydrogen');
  assert.deepEqual(doc.online.candidates(['gemini-4-carbon', 'gemini-4-hydrogen-image']), [
    'gemini-4-hydrogen', 'gemini-flash-latest', 'gemini-pro-latest', 'gemini-4-carbon'
  ]);
  assert.equal(doc.offline.engine, 'PP-OCRv5');
  assert.equal(doc.offline.fallback, 'Tesseract');
  assert.deepEqual(doc.offline.options('android'), { langs: ['tr', 'en', 'ar'], quality: 'hizli' });
  assert.equal(doc.offline.options('electron').quality, 'kaliteli');
  const languages = doc.offline.options('android').langs;
  languages.push('de');
  assert.deepEqual(doc.offline.options('android').langs, ['tr', 'en', 'ar']);
});
