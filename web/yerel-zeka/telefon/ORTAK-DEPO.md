# Telefon ortak paket deposu

Amaç: aynı telefondaki bütün APK'lar çevrimdışı çeviri/OCR paketlerini bir kez indirir, aynı dosyaları kullanır.
Klasör: /sdcard/ClaudeCevrimdisiPaketler/yerel-zeka-telefon
Parçalar: fc-ortak-depo-telefon.js (web), android/FcPaketDeposu.java (köprü).
İzin yoksa ya da köprü yoksa eski davranış (uygulamanın kendi IndexedDB'si) sürer.
