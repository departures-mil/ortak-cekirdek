# Telefon ortak paket deposu

Aynı telefondaki bütün APK'lar çevrimdışı çeviri/OCR paketlerini (OCR ~37 MB, NLLB-200 ~900 MB) **bir kez** indirir ya da bilgisayardan USB ile
alır; hepsi aynı dosyaları kullanır. Masaüstü karşılığı: `fc-paket-deposu.js` (D: sürücüsünde tek klasör).

Klasör: `/sdcard/ClaudeCevrimdisiPaketler/yerel-zeka-telefon`
- parçalar düz dosya adıyla (`mt/nllb/x.onnx.p000` → `mt__nllb__x.onnx.p000`), `.part` yazılırken, boyut doğrulanınca asıl adına çevrilir
- `durum.json` = ortak "kurulu paket" kaydı (`{ocr:{version,bytes,at}, mt:{…}}`), `telefon.json` = manifest (internetsiz ilk açılış)

| Parça | Dosya |
|---|---|
| Web katmanı | `fc-ortak-depo-telefon.js` (`fc-yerel-zeka-web.js`'ten ÖNCE yüklenir) → `window.FCYZ_PARCA` |
| Android köprüsü | `android/FcPaketDeposu.java` (paket `com.departuresmil.ortak`) → `window.FcPaketDeposu` |

## Uygulamaya bağlama
1. `FcPaketDeposu.java`'yı projeye ekle; `webView.addJavascriptInterface(new FcPaketDeposu(ctx), "FcPaketDeposu")`.
2. WebViewClient.shouldInterceptRequest'in EN BAŞINDA: `WebResourceResponse r = depo.intercept(req); if (r != null) return r;`
   Kaynağı olmayan (smali) kabuklarda statik `FcPaketDeposu.kesisim(req)` çağrılır (köprü kurulmamışsa null).
3. AndroidManifest: `android.permission.MANAGE_EXTERNAL_STORAGE`.
4. Sayfada `fc-ortak-depo-telefon.js` sonra `fc-yerel-zeka-web.js`. CSP `connect-src`'te `https://fc-depo.invalid` (ya da `https:`).
5. İzin: kullanıcı Ayarlar → Tüm dosyalara erişim (`FCYZ_DEPO_IZIN()` ekranı açar) ya da USB'de `adb shell appops set <paket> MANAGE_EXTERNAL_STORAGE allow`.

İzin ya da köprü yoksa hiçbir şey değişmez: paketler uygulamanın kendi IndexedDB'sinde kalır (eski davranış).

Bilgisayardan doldurma: `C:\Claude Programlarım\_Telefon-Ortak-Depo\TELEFON-PAKET-YUKLE.cmd` (paketler `D:\ClaudeCevrimdisiPaketler\yerel-zeka-telefon`'a
bir kez iner, SHA-256 ile doğrulanır, adb ile telefona kopyalanır, `durum.json` + `telefon.json` yazılır).

Bağlı uygulamalar: Kitaplık 2.16.5.
## Kural: yeni APK'lar (2026-11-30)
Bu depoyu kullanan her APK (çeviri/OCR içeren bütün programlar) şunları sağlar: (1) FcPaketDeposu köprüsü + shouldInterceptRequest + MANAGE_EXTERNAL_STORAGE manifestte; (2) telefon USB'deyken `C:\Claude Programlarım\_Telefon-Ortak-Depo\TELEFON-IZIN-VER.cmd` izni bütün programlara verir, kullanıcıdan izin ekranı açması istenmez; (3) paketler yalnız ortak klasörden okunur, program başına ayrı indirme yapılmaz; (4) bu özellik eklenen her program 'Bağlı uygulamalar' listesine yazılır.
