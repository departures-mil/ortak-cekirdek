/* Ortak çevrimdışı paket deposu — bütün programlar için TEK klasör.
   Amaç: çevrimdışı paketler (yerel zekâ, ses, …) bilgisayarda bir kez iner, bütün programlar aynı dosyaları kullanır, iki kez yer kaplamaz.

   Konum sırası:
     1. FC_PAKET_DEPOSU ortam değişkeni
     2. %APPDATA%\FalconCekirdek\paket-deposu.json içindeki kök (klasör/sürücü duruyorsa)
     3. Herhangi bir sürücüde daha önce kurulmuş depo (X:\ClaudeCevrimdisiPaketler\.depo) — yeni bilgisayara disk/klasör taşındıysa
        hiçbir şey yeniden inmez
     4. Sistem sürücüsü OLMAYAN sabit disk (D:, E:, …; en çok boş yer olan, en az 30 GB boş)
     5. Yedek: %LOCALAPPDATA%\ClaudeCevrimdisiPaketler
   Klasör adı yalnız ASCII: yerel çalışma zamanı (DLL) Türkçe karakterli yollarda yüklenemeyebilir.

   Kilit: aynı paketi iki program aynı anda indirmesin (kilit dosyası + 30 sn'de bir nabız; 3 dk nabızsız kilit bayat sayılır). */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const AD = 'ClaudeCevrimdisiPaketler';
const ISARET = '.depo';
const MIN_BOS = 30 * 1073741824;

function appDataDir() { return process.env.APPDATA || path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Application Support' : '.config'); }
function isaretciDosya() { return path.join(appDataDir(), 'FalconCekirdek', 'paket-deposu.json'); }
const oku = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
function yaz(f, o) { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = f + '.tmp' + process.pid; fs.writeFileSync(t, JSON.stringify(o, null, 1)); fs.renameSync(t, f); }
function bos(d) { try { const s = fs.statfsSync(d); return s.bavail * s.bsize; } catch (e) { return -1; } }
function varMi(d) { try { return fs.statSync(d).isDirectory(); } catch (e) { return false; } }

function sabitDiskler() {
  if (process.platform !== 'win32') return [];
  const sistem = (process.env.SystemDrive || 'C:').toUpperCase().slice(0, 1);
  let harfler = null;
  try { // yalnız sabit diskler (DriveType=3): USB bellek / ağ sürücüsü seçilmez
    const out = require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3").DeviceID -join ","'], { windowsHide: true, timeout: 15000, encoding: 'utf8' });
    harfler = out.trim().split(',').map((x) => x.trim().slice(0, 1).toUpperCase()).filter(Boolean);
  } catch (e) { harfler = 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter((h) => varMi(h + ':\\')); }
  return harfler.filter((h) => h !== sistem && h > 'B').map((h) => h + ':\\');
}

let _kok = null;
function kok() {
  if (_kok) return _kok;
  const sec = (d, neden) => { fs.mkdirSync(d, { recursive: true }); if (!fs.existsSync(path.join(d, ISARET))) yaz(path.join(d, ISARET), { olusturma: new Date().toISOString(), bilgisayar: os.hostname() }); yaz(isaretciDosya(), { kok: d, neden, tarih: new Date().toISOString() }); _kok = d; return d; };
  if (process.env.FC_PAKET_DEPOSU) return sec(process.env.FC_PAKET_DEPOSU, 'ortam');
  const kayit = oku(isaretciDosya());
  if (kayit && kayit.kok && (varMi(kayit.kok) || (kayit.neden === 'kullanici' && varMi(path.parse(kayit.kok).root)))) { try { return sec(kayit.kok, kayit.neden || 'kayit'); } catch (e) { /* sürücü yok: yeniden seç */ } }
  const diskler = sabitDiskler();
  for (const d of diskler) { const k = path.join(d, AD); if (fs.existsSync(path.join(k, ISARET))) return sec(k, 'bulundu'); }
  const uygun = diskler.map((d) => ({ d, b: bos(d) })).filter((x) => x.b >= MIN_BOS).sort((a, b) => b.b - a.b)[0];
  if (uygun) { try { return sec(path.join(uygun.d, AD), 'ikinci-disk'); } catch (e) { /* yazılamadı */ } }
  const yedek = path.join(process.env.LOCALAPPDATA || appDataDir(), AD);
  return sec(yedek, 'yedek');
}
/** Kullanıcı Ayarlar'dan başka klasör seçerse (paketleri taşıma çağıran taraf yapar) */
function kokAyarla(d) { _kok = null; yaz(isaretciDosya(), { kok: d, neden: 'kullanici', tarih: new Date().toISOString() }); return kok(); }
function alt(ad) { const d = path.join(kok(), ad); fs.mkdirSync(d, { recursive: true }); return d; }

// ---- Kilit ----
function kilit(dir, ad) {
  const f = path.join(dir, '.kilit-' + ad);
  const al = () => {
    try { const fd = fs.openSync(f, 'wx'); fs.writeSync(fd, JSON.stringify({ pid: process.pid, program: process.title, t: Date.now() })); fs.closeSync(fd); return true; }
    catch (e) {
      try { if (Date.now() - fs.statSync(f).mtimeMs > 180000) { fs.unlinkSync(f); return al(); } } catch (e2) { /* yarış */ }
      return false;
    }
  };
  if (!al()) return null;
  const nabiz = setInterval(() => { try { const t = new Date(); fs.utimesSync(f, t, t); } catch (e) { /* */ } }, 30000);
  if (nabiz.unref) nabiz.unref();
  return { birak() { clearInterval(nabiz); try { fs.unlinkSync(f); } catch (e) { /* */ } } };
}
async function kilitBekle(dir, ad, iptal) {
  for (;;) { const k = kilit(dir, ad); if (k) return k; if (iptal && iptal()) return null; await new Promise((r) => setTimeout(r, 5000)); }
}

// ---- Taşıma: eski klasördeki paketi depoya al (aynı diskse taşı, değilse kopyala + boyut doğrula, sonra eskiyi sil) ----
function boyutlar(d, on = '', acc = {}) {
  for (const a of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, a.name), r = on ? on + '/' + a.name : a.name;
    if (a.isDirectory()) boyutlar(p, r, acc); else if (a.isFile()) acc[r] = fs.statSync(p).size;
  }
  return acc;
}
async function kopyala(k, h) {
  const st = await fs.promises.stat(k);
  if (st.isDirectory()) { await fs.promises.mkdir(h, { recursive: true }); for (const a of await fs.promises.readdir(k)) await kopyala(path.join(k, a), path.join(h, a)); return; }
  try { if ((await fs.promises.stat(h)).size === st.size) return; } catch (e) { /* yok */ } // yarım kalan aktarım kaldığı yerden
  await fs.promises.copyFile(k, h + '.aktariliyor'); await fs.promises.rename(h + '.aktariliyor', h);
}
/** kaynak klasörü hedefe aktarır (eşzamansız; program donmaz). silKaynak=true ise doğrulamadan sonra kaynağı siler.
    Aynı disk + silKaynak: anında taşır. Hata atarsa hiçbir şey kaybolmaz. */
async function aktar(kaynak, hedef, silKaynak) {
  const gecici = hedef + '.aktarim';
  await fs.promises.mkdir(path.dirname(hedef), { recursive: true });
  if (silKaynak && !fs.existsSync(gecici)) {
    try { await fs.promises.rename(kaynak, gecici); await fs.promises.rm(hedef, { recursive: true, force: true }); await fs.promises.rename(gecici, hedef); return 'tasindi'; }
    catch (e) { if (!fs.existsSync(kaynak) && fs.existsSync(gecici)) { await fs.promises.rm(hedef, { recursive: true, force: true }); await fs.promises.rename(gecici, hedef); return 'tasindi'; } }
  }
  await kopyala(kaynak, gecici);
  const a = boyutlar(kaynak), b = boyutlar(gecici);
  for (const [r, s] of Object.entries(a)) if (b[r] !== s) throw new Error('aktarım doğrulanamadı: ' + r);
  await fs.promises.rm(hedef, { recursive: true, force: true }); await fs.promises.rename(gecici, hedef);
  if (silKaynak) await fs.promises.rm(kaynak, { recursive: true, force: true });
  return 'kopyalandi';
}

module.exports = { kok, kokAyarla, alt, kilit, kilitBekle, aktar, boyutlar, isaretciDosya, AD };
