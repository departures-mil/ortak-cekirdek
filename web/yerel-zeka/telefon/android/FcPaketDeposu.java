package com.departuresmil.ortak;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.File;
import java.io.FileInputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Ortak çevrimdışı paket deposu (telefon). Bütün APK'lar aynı klasörü kullanır:
 *   /sdcard/ClaudeCevrimdisiPaketler/yerel-zeka-telefon
 * Kullanım (her uygulamanın WebView'ında):
 *   FcPaketDeposu depo = new FcPaketDeposu(context);
 *   webView.addJavascriptInterface(depo, "FcPaketDeposu");
 *   WebViewClient.shouldInterceptRequest EN BAŞINDA: WebResourceResponse r = depo.intercept(request); if (r != null) return r;
 * AndroidManifest: MANAGE_EXTERNAL_STORAGE (Android 11+) ve WRITE_EXTERNAL_STORAGE maxSdkVersion=29.
 * Web tarafı: fc-ortak-depo-telefon.js. Köprü/izin yoksa uygulama kendi IndexedDB'sine düşer.
 */
public class FcPaketDeposu {
    public static final String KLASOR = "ClaudeCevrimdisiPaketler/yerel-zeka-telefon";
    private static final String HOST = "fc-depo.invalid";
    private static final Pattern AD = Pattern.compile("^[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}$") /* "." ile başlayamaz */;
    private static final String DURUM = "durum.json";

    private final Context ctx;
    private static volatile FcPaketDeposu son;

    public FcPaketDeposu(Context context) { this.ctx = context.getApplicationContext(); son = this; }

    /** Kaynağı elde olmayan (smali) kabuklar için: WebViewClient.shouldInterceptRequest başına tek satır
     *  invoke-static {p2}, Lcom/departuresmil/ortak/FcPaketDeposu;->kesisim(Landroid/webkit/WebResourceRequest;)Landroid/webkit/WebResourceResponse;
     *  null değilse onu döndür. Köprü henüz kurulmadıysa null. */
    public static WebResourceResponse kesisim(WebResourceRequest r) {
        FcPaketDeposu d = son;
        return d == null ? null : d.intercept(r);
    }

    private boolean izinli() {
        if (Build.VERSION.SDK_INT >= 30) return Environment.isExternalStorageManager();
        return ctx.checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    private File dizin() {
        File d = new File(Environment.getExternalStorageDirectory(), KLASOR);
        if (!d.isDirectory()) d.mkdirs();
        return d;
    }

    private File dosya(String ad) {
        if (ad == null || !AD.matcher(ad).matches()) throw new IllegalArgumentException("geçersiz ad");
        return new File(dizin(), ad);
    }

    @JavascriptInterface public String depoHazir() {
        try { return izinli() && dizin().isDirectory() ? "1" : "0"; } catch (Exception e) { return "0"; }
    }

    @JavascriptInterface public void depoIzinIste() {
        try {
            Intent i = Build.VERSION.SDK_INT >= 30
                    ? new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + ctx.getPackageName()))
                    : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
        } catch (Exception ignored) { }
    }

    /** [{"name":"...","size":123}, ...] — yalnız tamamlanmış dosyalar (.part ve durum.json hariç) */
    @JavascriptInterface public String depoListe() {
        StringBuilder sb = new StringBuilder("[");
        File[] fs = dizin().listFiles();
        boolean ilk = true;
        if (fs != null) for (File f : fs) {
            String n = f.getName();
            if (!f.isFile() || n.endsWith(".part") || n.equals(DURUM) || !AD.matcher(n).matches()) continue;
            if (!ilk) sb.append(','); ilk = false;
            sb.append("{\"name\":\"").append(n).append("\",\"size\":").append(f.length()).append('}');
        }
        return sb.append(']').toString();
    }

    /** Parçayı ".part" dosyasına konumundan yazar (aynı parça iki kez gelirse üstüne yazılır). */
    @JavascriptInterface public String depoYaz(String ad, double konum, String b64) {
        try (RandomAccessFile raf = new RandomAccessFile(new File(dizin(), dosya(ad).getName() + ".part"), "rw")) {
            raf.seek((long) konum);
            raf.write(Base64.decode(b64, Base64.DEFAULT));
            return "1";
        } catch (Exception e) { return "0"; }
    }

    /** Boyutu doğrular ve ".part" dosyasını asıl adına çevirir (yarım dosya hiçbir zaman listede görünmez). */
    @JavascriptInterface public String depoBitir(String ad, double boyut) {
        try {
            File p = new File(dizin(), dosya(ad).getName() + ".part"), h = dosya(ad);
            if (p.length() != (long) boyut) { p.delete(); return "0"; }
            if (h.exists() && !h.delete()) return "0";
            return p.renameTo(h) ? "1" : "0";
        } catch (Exception e) { return "0"; }
    }

    @JavascriptInterface public void depoSil(String ad) {
        try { dosya(ad).delete(); new File(dizin(), ad + ".part").delete(); } catch (Exception ignored) { }
    }

    @JavascriptInterface public String depoDurumOku() {
        try {
            File f = new File(dizin(), DURUM);
            if (!f.isFile()) return "{}";
            byte[] b = new byte[(int) Math.min(f.length(), 1 << 20)];
            try (FileInputStream in = new FileInputStream(f)) { int n = in.read(b); return new String(b, 0, Math.max(n, 0), StandardCharsets.UTF_8); }
        } catch (Exception e) { return "{}"; }
    }

    @JavascriptInterface public void depoDurumYaz(String json) {
        try {
            File t = new File(dizin(), DURUM + ".part"), h = new File(dizin(), DURUM);
            try (RandomAccessFile raf = new RandomAccessFile(t, "rw")) { raf.setLength(0); raf.write(json.getBytes(StandardCharsets.UTF_8)); }
            if (h.exists()) h.delete();
            t.renameTo(h);
        } catch (Exception ignored) { }
    }

    /** https://fc-depo.invalid/<ad> isteklerini depo dosyasından akıtır (büyük dosya belleğe base64 olarak yüklenmez). */
    public WebResourceResponse intercept(WebResourceRequest r) {
        Uri u = r.getUrl();
        if (u == null || !HOST.equals(u.getHost())) return null;
        try {
            if (!izinli()) return null;
            String ad = Uri.decode(u.getLastPathSegment());
            File f = dosya(ad);
            Map<String, String> h = new HashMap<>();
            h.put("Access-Control-Allow-Origin", "*");
            h.put("Cache-Control", "no-store");
            if (!f.isFile()) return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, new java.io.ByteArrayInputStream(new byte[0]));
            return new WebResourceResponse("application/octet-stream", null, 200, "OK", h, new FileInputStream(f));
        } catch (Exception e) {
            return null;
        }
    }
}
