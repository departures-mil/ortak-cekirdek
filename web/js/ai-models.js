/* Belge okuma modelleri. Uygulamalar kendi sağlayıcı erişimini ve fatura kurallarını yönetir. */
(function (g) {
  'use strict';
  var FC = g.FC = g.FC || {};
  var preferred = 'gemini-4-hydrogen';
  var fallback = Object.freeze(['gemini-flash-latest', 'gemini-pro-latest']);
  var languages = Object.freeze(['tr', 'en', 'ar']);

  function geminiCandidates(available) {
    var candidates = new Set(Array.isArray(available) ? available : []);
    var selected = [preferred].concat(fallback);
    // Herhangi bir sağlayıcı modelini otomatik seçme. Bunlar PDF/görsel belge girişini destekleyen modellerdir.
    ['gemini-4-neon', 'gemini-4-carbon', 'gemini-3.8-flash'].forEach(function (name) {
      if (candidates.has(name)) selected.push(name);
    });
    return selected;
  }

  function offlineOptions(host) {
    return { langs: languages.slice(), quality: host === 'android' ? 'hizli' : 'kaliteli' };
  }

  FC.aiModels = Object.freeze({
    document: Object.freeze({
      online: Object.freeze({ provider: 'gemini', preferred: preferred, candidates: geminiCandidates }),
      offline: Object.freeze({ engine: 'PP-OCRv5', fallback: 'Tesseract', options: offlineOptions })
    })
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
