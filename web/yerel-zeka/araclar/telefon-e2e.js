#!/usr/bin/env node
/* Telefon (WebView / tarayıcı) yerel zekâ uçtan uca: uygulama klasörü + parça deposu (CORS) yerel sunucularla, gerçek Chromium.
   node telefon-e2e.js <parça-klasörü> [ocr] [mt]   (PLAYWRIGHT_CORE ve CHROMIUM ortam değişkenleri isteğe bağlı) */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const RAW = path.resolve(process.argv[2]), want = process.argv.slice(3).length ? process.argv.slice(3) : ['ocr', 'mt'];
const Y = path.join(__dirname, '..'), APP = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-tel-'));
fs.cpSync(path.join(Y, 'telefon'), path.join(APP, 'yz'), { recursive: true });
for (const f of ['fc-ocr.js', 'fc-mt.js', 'fc-yerel-zeka-ui.js']) fs.copyFileSync(path.join(Y, f), path.join(APP, 'yz', f));
fs.copyFileSync(path.join(Y, 'test', 'belge-zor.jpg'), path.join(APP, 'belge-zor.jpg'));
const serve = (dir, cors) => new Promise((res) => { const s = http.createServer((q, r) => {
  const f = path.join(dir, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  const ct = /\.m?js$/.test(f) ? 'text/javascript' : /\.html$/.test(f) ? 'text/html' : 'application/octet-stream';
  r.writeHead(200, Object.assign({ 'content-type': ct }, cors ? { 'access-control-allow-origin': '*' } : {})); fs.createReadStream(f).pipe(r);
}).listen(0, () => res(s)); });
let fail = 0; const check = (ok, m) => { console.log((ok ? '  ✓ ' : '  ✗ ') + m); if (!ok) fail++; };
(async () => {
  const a = await serve(APP, false), r = await serve(RAW, true);
  fs.writeFileSync(path.join(APP, 'index.html'), `<!doctype html><html lang="tr"><head><meta charset="utf-8"><script>window.FCYZ_TELEFON_KAYNAK=['http://127.0.0.1:${r.address().port}/'];</script>` +
    '<script src="yz/fc-yerel-zeka-web.js"></script><script src="yz/fc-yerel-zeka-ui.js"></script></head><body></body></html>');
  const b = await pw.chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const p = await b.newPage(); p.on('pageerror', (e) => { console.log('SAYFA HATASI', e.message); fail++; });
  await p.goto(`http://127.0.0.1:${a.address().port}/index.html`);
  const t0 = Date.now();
  const st = await p.evaluate(async (want) => { let last = 0; fcYerelZeka.ilerleme((d) => { if (d.phase !== 'indiriliyor' || Date.now() - last > 3000) { last = Date.now(); console.log('ilerleme ' + JSON.stringify(d)); } }); await fcYerelZeka.kur(want); return FCYZ.status(); }, want);
  console.log('kurulum', ((Date.now() - t0) / 1000).toFixed(1), 'sn'); check(want.every((w) => st[w]), 'paketler kurulu: ' + want.join(', '));
  if (want.includes('ocr')) {
    const o = await p.evaluate(async () => { const img = new Image(); img.src = 'belge-zor.jpg'; await img.decode(); const t = Date.now(); const r = await FCYZ.ocr(img); return { text: r.text, ms: Date.now() - t }; });
    console.log(`OCR (${o.ms} ms):\n${o.text}`);
    for (const e of ['88213470', '١٢٥٠٠٠٠', 'Ayşe Yılmaz', 'yakıt', 'AGL']) check(o.text.includes(e), `OCR içinde "${e}"`);
  }
  if (want.includes('mt')) {
    const memory = [['iniş takımı', 'landing gear', 'جهاز الهبوط'], ['pist', 'runway', 'المدرج']];
    for (const [f, t, s] of [['tr', 'en', 'Pilot, kalkıştan önce iniş takımını kontrol etmelidir.'], ['tr', 'ar', 'Kule, uçağa 27 numaralı pistten kalkış izni verdi.'], ['en', 'tr', 'The student must complete the pre-flight checklist.'], ['ar', 'en', 'يجب على الطيار التحقق من نظام الهبوط قبل الإقلاع.'], ['tr', 'ar', 'iniş takımı']]) {
      const o = await p.evaluate(async ([s, f, t, memory]) => { const a = Date.now(); const r = await FCYZ.translate(s, f, t, { memory }); return { text: r.text, engine: r.engine, ms: Date.now() - a }; }, [s, f, t, memory]);
      console.log(`MT ${f}→${t} [${o.engine}, ${o.ms} ms]\n  ${s}\n  → ${o.text}`);
      check(o.text && o.text.trim() && o.text !== s, `${f}→${t} çevrildi`);
      if (t === 'ar') check(/[؀-ۿ]/.test(o.text), 'Arapça yazı');
    }
  }
  await p.screenshot({ path: path.join(os.tmpdir(), 'yz-telefon.png') });
  await b.close(); a.close(); r.close();
  console.log(fail ? `\n${fail} doğrulama BAŞARISIZ` : '\nTüm doğrulamalar geçti'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
