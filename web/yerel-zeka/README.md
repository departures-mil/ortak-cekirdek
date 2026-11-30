# Yerel zeka — çevrimdışı OCR + çeviri (masaüstü)

İnternet yokken en yüksek kalitede metin okuma ve tr ↔ en ↔ ar çeviri. Tüm uygulamalar aynı modülü kullanır.

| Paket | İçerik | Boyut |
|---|---|---|
| `runtime-win32-x64` | onnxruntime-node 1.30 (CPU + **DirectML** GPU), transformers.js 4.3, tesseract.js 7, node-llama-cpp 3.22 (CPU + Vulkan) | ~206 MB |
| `ocr` | PaddleOCR **PP-OCRv5** sunucu + hızlı algılama, Latin (tr/en) ve Arapça tanıma; Tesseract tur/eng | ~110 MB |
| `llm` | **TranslateGemma** (Google, Gemma 3 tabanlı çeviri modeli): 16 GB+ bellekte 12B (Q6_K), daha azında 4B (Q8_0); llama.cpp, Vulkan GPU | ~9,7 / ~4,1 GB |
| `mt` | **NLLB-200** (Meta) 600M, tam duyarlık fp32 — hızlı yedek | ~3,4 GB |

Paketler `yerel-zeka-v1` ön sürümünde (CI: `.github/workflows/yerel-zeka.yml` hazırlar, uçtan uca dener, yükler).
Paketler **ortak depoya** iner (`fc-paket-deposu.js`): sistem dışı sabit diskte `X:\ClaudeCevrimdisiPaketler\yerel-zeka` (ör. `D:`), yoksa `%LOCALAPPDATA%\ClaudeCevrimdisiPaketler`. Konum `%APPDATA%\FalconCekirdek\paket-deposu.json`'da; bütün programlar aynı dosyaları kullanır, iki kez yer kaplamaz. Eski `<userData>/yerel-zeka` klasörlerindeki paketler yeniden indirilmeden depoya alınır. Klasör başka bilgisayara taşınırsa (aynı adla herhangi bir sabit diskte) bulunur, hiçbir şey yeniden inmez.

**Arka plan bekçisi** (Ayarlar'dan kapatılabilir, `otomatik`): açılıştan ~20 sn sonra eski paketleri depoya alır, dosya listesiyle (`.dosyalar.json`) bütünlük denetler, eksik/bozuk/eski paketlerin hepsini (runtime, ocr, mt, llm) indirir; internet yoksa 10 dk'da bir, sonra 6 saatte bir denetler; bitince Windows bildirimi. Aynı anda iki program aynı paketi indirmez (kilit).
**Ortak ilerleme** (`.ilerleme.json`): indiren program saniyede bir yazar; öbür programlar kartta aynı indirmeyi «Başka programda iniyor» diye gösterir, bitince hepsinde «Kurulu». Python programları (Pixhawk Log Analiz, `app/core/yerelzeka.py`) aynı klasörü, `durum.json`'u, kilidi ve ilerleme dosyasını kullanır.
İndirme penceresinde yüzde, inen/toplam MB, kalan MB, hız ve süre görünür; yarıda kalan indirme kaldığı yerden sürer; SHA-256 doğrulanır.

## Ölçüm (temiz baskı, karakter hata oranı)
| | İngilizce | Türkçe | Arapça |
|---|---|---|---|
| Eski: Tesseract best_int | %0,0 | %0,0 | %7,8 (rakamlar yanlış: ٢٥٠٠٠٠ → 170٠0٠٠١) |
| Tesseract best (float) | %0,0 | %0,0 | %8,1 (tesseract.js 7'de çalışmıyor) |
| **Yeni: PP-OCRv5 + Tesseract** | **%0,0** | **%0,2** | **%0,0** |

Eğik + gürültülü + JPEG fotoğrafta da tutar ve işlem numarası doğru okunur (eski: `1300005`, yeni: `١٢٥٠٠٠٠`).
Yöntem: algılama (DB) → eğiklik düzeltme → aynı satırdaki kutuları birleştirme → Arapça satır üç genişlikte okunur
(yan yana aynı rakamlar CTC'de birleşmesin) → Latin satırda Paddle + Tesseract uzlaşması (Türkçe ı/İ/ş/ğ).

## Çeviri sırası
1. Uygulamanın çeviri belleği / terim sözlüğü birebir (`memory: [[tr, en, ar], …]`).
2. **TranslateGemma** (paket kuruluysa): resmî istem biçimi + havacılık yönergesi (ICAO/EASA, resmî dil) + metinde geçen terimler zorunlu.
3. Bilgisayarda **Ollama** varsa (translategemma / gemma3 / qwen …) aynı yönergeyle (Ayarlar'dan kapatılabilir).
4. NLLB-200 cümle cümle; satır yapısı korunur. Windows'ta önce DirectML (GPU), olmazsa CPU.
NLLB tek başına havacılık terimlerinde zayıf kalabiliyor (CI örneği: «pist» → «الرصيف», «askıda kalma» → «suspension»); bu yüzden
en yüksek kalite TranslateGemma'dadır, NLLB hızlı yedektir.

## Uygulamaya bağlama (Electron)
```js
// main.js
require('./cekirdek/yerel-zeka/fc-yerel-zeka-main').install({ app, ipcMain });
// preload.js
require('./cekirdek/yerel-zeka/fc-yerel-zeka-preload').expose(contextBridge, ipcRenderer);
// arayüz: <script src="fc-yerel-zeka-ui.js">  →  FCYZ.card({lang}), FCYZ.ocr(img), FCYZ.translate(t, 'tr', 'ar', {memory})
```
Ana süreç dosyaları (`fc-yerel-zeka-main.js`, `fc-yerel-zeka-preload.js`, `yz-worker.js`, `fc-ocr.js`, `fc-mt.js`, `fc-tar.js`) asar içinde
kalabilir: iş parçacığı kaynakları ana süreçte okunur; yerel çalışma zamanı (DLL) kullanıcı klasöründen yüklenir.

Lisanslar: PaddleOCR / Tesseract Apache-2.0 · TranslateGemma: Gemma Kullanım Koşulları · NLLB-200 CC-BY-NC-4.0 (ticari olmayan; uygulamalar ücretsiz dağıtılıyor) · onnxruntime MIT · transformers.js Apache-2.0.

## Telefon (Android WebView) ve tarayıcı — `telefon/`
`fc-yerel-zeka-web.js` masaüstü kabuğu yoksa aynı `window.fcYerelZeka` arayüzünü tarayıcı içinde kurar. Paketler `yerel-zeka-telefon` dalında
19 MB'lık parçalar (raw.githubusercontent.com, yedek jsDelivr; CI: `yerel-zeka-telefon.yml`, gerçek Chromium'da uçtan uca denenir),
IndexedDB `fc-yerel-zeka`'da saklanır, yarıda kalırsa inmiş parçalar yeniden inmez. İşlem Web Worker'da (`fc-yz-isci.js`):
OCR = PP-OCRv5 mobil + Tesseract tur/eng (~37 MB), çeviri = NLLB-200 8 bit (~920 MB, 4 GB+ bellekli telefon önerilir).
Uygulamaya: `telefon/*` + `fc-ocr.js` + `fc-mt.js` tek klasöre, sayfada `fc-yerel-zeka-web.js` sonra `fc-yerel-zeka-ui.js`.
CSP: `connect-src` raw.githubusercontent.com + cdn.jsdelivr.net, `script-src 'wasm-unsafe-eval'`, `worker-src 'self'`.
