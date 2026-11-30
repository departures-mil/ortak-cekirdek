/* Telefon ortak paket deposu (Android) — bütün APK'lar aynı çevrimdışı çeviri/OCR parçalarını TEK klasörden kullanır.
   Klasör: /sdcard/ClaudeCevrimdisiPaketler/yerel-zeka-telefon  (köprü: FcPaketDeposu.java → window.FcPaketDeposu)
   fc-yerel-zeka-web.js'ten ÖNCE yüklenir. Köprü yoksa ya da "tüm dosyalara erişim" izni verilmemişse hiçbir şey yapmaz;
   o zaman eski davranış (uygulamanın kendi IndexedDB'si) sürer.
   Arayüz: window.FCYZ_PARCA {get, put, del, keys, durumOku, durumYaz}; window.FCYZ_DEPO_IZIN() izin ekranını açar. */
(function () {
  'use strict';
  var B = window.FcPaketDeposu || window.AndroidBridge;
  if (!B || typeof B.depoHazir !== 'function') return;
  window.FCYZ_DEPO_IZIN = function () { try { B.depoIzinIste(); } catch (e) { /* */ } };
  window.FCYZ_DEPO_DURUM = function () { try { return B.depoHazir() === '1'; } catch (e) { return false; } };
  if (!window.FCYZ_DEPO_DURUM()) return;

  var URL_TABAN = 'https://fc-depo.invalid/';
  var DILIM = 786432; // 768 KB (base64 ile ~1 MB köprü çağrısı)
  var AD = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}$/; // "." ile başlayamaz (".." yok)
  /* Parça adları alt klasörlü ("mt/nllb.../x.onnx.p000"); depoda düz dosya adı: "/" → "__" */
  var enc = function (n) { var d = String(n).replace(/\//g, '__'); if (!AD.test(d)) throw new Error('geçersiz dosya adı'); return d; };
  var dec = function (d) { return d.replace(/__/g, '/'); };

  function b64(blob) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { var s = String(r.result); res(s.slice(s.indexOf(',') + 1)); };
      r.onerror = function () { rej(r.error); };
      r.readAsDataURL(blob);
    });
  }
  function liste() { try { return JSON.parse(B.depoListe() || '[]'); } catch (e) { return []; } }

  window.FCYZ_PARCA = {
    keys: function () { return Promise.resolve(liste().filter(function (x) { return x.name.indexOf('__') > 0; }).map(function (x) { return dec(x.name); })); }, // yalnız paket parçaları (telefon.json vb. değil)
    get: function (name) {
      var d = enc(name);
      var var_ = liste().some(function (x) { return x.name === d; });
      if (!var_) return Promise.resolve(undefined);
      return fetch(URL_TABAN + encodeURIComponent(d), { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('depo okuma ' + r.status); return r.blob(); });
    },
    put: function (name, blob) {
      name = enc(name);
      var off = 0;
      var adim = function () {
        if (off >= blob.size) { return Promise.resolve(B.depoBitir(name, blob.size)).then(function (s) { if (s !== '1') throw new Error('depo yazma doğrulanamadı: ' + name); }); }
        var son = Math.min(off + DILIM, blob.size);
        return b64(blob.slice(off, son)).then(function (d) {
          if (B.depoYaz(name, off, d) !== '1') throw new Error('depo yazma hatası: ' + name);
          off = son; return adim();
        });
      };
      return adim();
    },
    del: function (name) { name = enc(name); try { B.depoSil(name); } catch (e) { /* */ } return Promise.resolve(); },
    /* Kurulu paket kaydı da ortak: başka uygulama aynı paketi "kurulu" görür. { ocr:{version,bytes,at}, mt:{...} } */
    durumOku: function () { try { return JSON.parse(B.depoDurumOku() || '{}'); } catch (e) { return {}; } },
    durumYaz: function (packs) { try { B.depoDurumYaz(JSON.stringify(packs || {})); } catch (e) { /* */ } },
  };
})();
