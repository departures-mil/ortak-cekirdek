/* FC.updater — GitHub Releases latest.json ile tek tuşla güncelleme (SPEC "Güncelleme manifesti" / "Yama kuralları").
     FC.updater.start({repo:'falcon-ofis', app:'falcon-ofis', version:'1.56.0'})   // açılışta + 6 saatte bir denetler
     FC.updater.run()        // "Güncelle": indir → SHA-256 doğrula → kabuğa ver (yama hata verirse kendiliğinden tam dosya)
     FC.updater.subscribe(state => ...)
   Kanal: cfg.channel || FC.host.update.channel (electron: win-app, android: android). "Atla" yoktur; yeni sürüm hep önerilir.
   Kabuk dosyayı değiştirir: FC.host.update.applyPatch(bytes, meta) / installFull(bytes, meta); meta.targetSha256 = tam dosyanın SHA'sı.
   Ya da kabuk hepsini kendisi yapar: FC.host.update.run(plan, ilerleme) (Android Java; bkz. run()). */
(function (g) {
  'use strict';
  var FC = g.FC = g.FC || {};
  var OWNER = 'departures-mil';
  var cfg = {}, timer = null, subs = [], running = false;
  var state = { status: 'idle', current: '', plan: null, progress: null, mode: null, error: null, checkedAt: null };

  /* ---------- saf yardımcılar (test edilir) ---------- */
  function parse(v) {
    var m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(String(v || '').trim());
    return m ? { n: [+m[1], +m[2], +m[3]], pre: m[4] || '' } : null;
  }
  function cmp(a, b) {
    var x = parse(a), y = parse(b);
    if (!x || !y) throw new Error('BAD_VERSION');
    for (var i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] < y.n[i] ? -1 : 1;
    if (x.pre === y.pre) return 0;
    if (!x.pre) return 1; if (!y.pre) return -1;
    return x.pre < y.pre ? -1 : 1;
  }
  function legacyAssetUrl(o, version, file) { return 'https://github.com/' + (o.owner || OWNER) + '/' + o.repo + '/releases/download/v' + version + '/' + encodeURIComponent(file); }
  function assetUrl(o, version, file, asset) {
    if (asset && typeof asset.url === 'string') {
      var url;
      try { url = new URL(asset.url); }
      catch (_) { throw Object.assign(new Error('BAD_ASSET_URL'), { code: 'BAD_ASSET_URL' }); }
      var pathPrefix = '/' + OWNER + '/uygulama-guncellemeleri/releases/download/' + encodeURIComponent(o.app || o.repo) + '-v';
      var pathSuffix = url.pathname.slice(pathPrefix.length);
      if (url.protocol !== 'https:' || url.origin !== 'https://github.com' || url.username || url.password || url.search || url.hash ||
          !url.pathname.startsWith(pathPrefix) || !/^\d+\.\d+\.\d+\/[^/]+$/.test(pathSuffix)) {
        throw Object.assign(new Error('BAD_ASSET_URL'), { code: 'BAD_ASSET_URL' });
      }
      return url.href;
    }
    return legacyAssetUrl(o, version, file);
  }
  function legacyManifestUrl(o) { return 'https://github.com/' + (o.owner || OWNER) + '/' + o.repo + '/releases/latest/download/latest.json'; }
  function manifestUrl(o) { return o.manifestUrl || 'https://raw.githubusercontent.com/' + OWNER + '/uygulama-guncellemeleri/main/feeds/' + encodeURIComponent(o.app || o.repo) + '/latest.json'; }
  function goodAsset(a) { return a && typeof a.file === 'string' && a.file && /^[0-9a-f]{64}$/i.test(a.sha256 || '') && +a.size > 0; }

  /** Manifestten ne indirileceğini seçer. Döner: null (güncel) ya da {version, notes, channel, mode:'patch'|'full', file, size, sha256, url, full:{...}} */
  function plan(man, o) {
    if (!man || man.schema !== 1 || !parse(man.version)) throw Object.assign(new Error('BAD_MANIFEST'), { code: 'BAD_MANIFEST' });
    if (o.app && man.app && man.app !== o.app) throw Object.assign(new Error('WRONG_APP'), { code: 'WRONG_APP' });
    if (cmp(man.version, o.version) <= 0) return null;
    var assets = man.assets || {}, ch = o.channel, belowMin = !!(man.minVersion && parse(man.minVersion) && cmp(o.version, man.minVersion) < 0);
    if (belowMin && o.setupChannel && goodAsset(assets[o.setupChannel])) ch = o.setupChannel;
    var a = assets[ch];
    if (!goodAsset(a)) throw Object.assign(new Error('NO_CHANNEL'), { code: 'NO_CHANNEL', channel: ch });
    var full = { file: a.file, size: +a.size, sha256: a.sha256.toLowerCase(), url: assetUrl(o, man.version, a.file, a) };
    var p = !belowMin && a.patches && a.patches[normVer(o.version)];
    var r = { version: normVer(man.version), notes: man.notes || {}, published: man.published || '', channel: ch, belowMin: belowMin, full: full, targetSha256: full.sha256, targetSize: full.size };
    if (goodAsset(p) && +p.size < full.size) {
      r.mode = 'patch'; r.file = p.file; r.size = +p.size; r.sha256 = p.sha256.toLowerCase(); r.url = assetUrl(o, man.version, p.file, p);
    } else { r.mode = 'full'; r.file = full.file; r.size = full.size; r.sha256 = full.sha256; r.url = full.url; }
    return r;
  }
  function normVer(v) { return String(v).replace(/^v/, ''); }
  async function sha256(bytes) {
    var c = g.crypto && g.crypto.subtle;
    if (!c) throw Object.assign(new Error('NO_CRYPTO'), { code: 'NO_CRYPTO' });
    var h = new Uint8Array(await c.digest('SHA-256', bytes));
    var s = ''; for (var i = 0; i < h.length; i++) s += (h[i] < 16 ? '0' : '') + h[i].toString(16);
    return s;
  }

  /* ---------- durum ---------- */
  function set(p) { for (var k in p) state[k] = p[k]; var s = snapshot(); subs.slice().forEach(function (f) { try { f(s); } catch (e) {} }); }
  function snapshot() { var o = {}; for (var k in state) o[k] = state[k]; return o; }
  function subscribe(f) { subs.push(f); try { f(snapshot()); } catch (e) {} return function () { subs = subs.filter(function (x) { return x !== f; }); }; }
  function host() { return FC.host || { kind: 'browser', can: {}, update: {} }; }
  function opts() {
    var h = host();
    return { repo: cfg.repo, owner: cfg.owner, app: cfg.app || cfg.repo, version: normVer(cfg.version || (h.version && h.version()) || '0.0.0'), channel: cfg.channel || (h.update && h.update.channel) || 'win-app', setupChannel: cfg.setupChannel, manifestUrl: cfg.manifestUrl };
  }
  function fetchFn() { return cfg.fetch || g.fetch; }
  function online() { return !(g.navigator && g.navigator.onLine === false); }
  async function getBytes(url, o) {
    var h = host();
    if (!cfg.fetch && h.net && h.net.download && !(h.net.maxBytes && o.total > h.net.maxBytes)) {
      var tr = FC.progress.tracker(o.total);
      var b = await h.net.download(url, function (d) { if (o.onProgress) o.onProgress(tr.update(d.done != null ? d.done : d, d.finished)); });
      return b instanceof Uint8Array ? b : new Uint8Array(b);
    }
    return FC.progress.download(url, { total: o.total, onProgress: o.onProgress, fetch: fetchFn() });
  }
  async function loadManifestAt(url) {
    if (!cfg.fetch && host().net && host().net.download) {
      /* Kabuk indirmesinde de 404 (henüz yayın yok) "güncel" sayılır. Electron IPC hata kodunu iletide taşır
         ("Error invoking remote method 'fc:net:download': Error: HTTP_404"); kod iletiden çıkarılır. */
      var b;
      try { b = await host().net.download(url, function () {}); }
      catch (e) {
        var txt = String((e && (e.code || '')) || '') + ' ' + String((e && e.message) || e || '');
        if (/HTTP_404\b/.test(txt)) return null;
        var m = /(HTTP_\d+|URL_NOT_ALLOWED)/.exec(txt);
        if (m && !(e && e.code)) throw Object.assign(new Error(m[1]), { code: m[1] });
        throw e;
      }
      return JSON.parse(new TextDecoder().decode(b));
    }
    var r = await fetchFn()(url, { cache: 'no-store' });
    if (r.status === 404) return null;   // henüz yayın yok
    if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { code: 'HTTP_' + r.status });
    return r.json();
  }
  async function loadManifest() {
    var o = opts(), centralUrl = manifestUrl(o);
    var manifest = await loadManifestAt(centralUrl);
    if (manifest || o.manifestUrl) return manifest;
    return loadManifestAt(legacyManifestUrl(o));
  }

  /** Denetle. {silent:true} arka plan denetimi: hata kullanıcıya gösterilmez. */
  async function check(o) {
    o = o || {};
    if (running || state.status === 'checking' || state.status === 'queued' || state.status === 'ready') return state.plan;
    if (!cfg.repo && !cfg.manifestUrl) return null;
    if (!online()) { if (!o.silent) set({ error: 'OFFLINE' }); return state.plan; }
    var prev = state.status;
    if (!o.silent) set({ status: 'checking', error: null });
    try {
      var man = await loadManifest(), op = opts();
      var p = man ? plan(man, op) : null;
      if (p && FC.storage) FC.storage.set('whatsnew.pending', { version: p.version, notes: p.notes });
      var bgOk = p && !g.document && canBackground();
      set({ status: p ? (bgOk ? 'queued' : 'available') : 'none', plan: p, current: op.version, checkedAt: new Date().toISOString(), error: null });
      if (bgOk) setTimeout(function () { background(p); }, 0);
      return p;
    } catch (e) {
      set({ status: o.silent ? (prev === 'checking' ? 'idle' : prev) : 'error', error: e.code || e.message || 'ERR' });
      return null;
    } finally { if (state.status === 'checking') set({ status: 'idle' }); }
  }

  async function fetchVerified(item, mode) {
    set({ status: 'downloading', mode: mode, progress: { done: 0, total: item.size, pct: 0, remaining: item.size, speed: 0 } });
    var cache = null, key = item.url + (item.url.indexOf('?') < 0 ? '?' : '&') + 'fc_sha256=' + item.sha256;
    var bytes;
    try {
      if (g.caches) {
        cache = await g.caches.open('falcon-update-v1');
        var saved = await cache.match(key);
        if (saved) {
          var candidate = new Uint8Array(await saved.arrayBuffer());
          if (candidate.length === item.size && (await sha256(candidate)) === item.sha256) bytes = candidate;
          else await cache.delete(key);
        }
      }
    } catch (_) {}   // Storage may be disabled by the native web view.
    if (!bytes) {
      bytes = await getBytes(item.url, { total: item.size, onProgress: function (p) { set({ progress: p }); } });
      set({ status: 'verifying' });
      if (bytes.length !== item.size || (await sha256(bytes)) !== item.sha256) throw Object.assign(new Error('BAD_HASH'), { code: 'BAD_HASH' });
      try { if (cache) await cache.put(key, new Response(bytes)); } catch (_) {}
    } else {
      set({ status: 'verifying' });
    }
    return bytes;
  }
  /* ---------- otomatik (arka plan) güncelleme ----------
     Kabuk "hazırla, kapanınca kur" destekliyorsa (FC.host.update.deferred: Electron) ve cfg.autoInstall === true:
     yeni sürüm bulununca kullanıcıya hiçbir şey sorulmadan arka planda indirilir, doğrulanır ve hazırlanır (status 'ready').
     Program kapanınca kabuk pencere açmadan kurar; bir sonraki açılışta yeni sürüm gelir ("neler yeni" gösterilir).
     Güncelle düğmesi o an basılırsa hazır güncelleme hemen kurulur ve program yeniden açılır. Hata olursa sessizce 'available'a döner. */
  function canBackground() {
    var h = host(), hu = h.update || {};
    return cfg.autoInstall === true && !!(h.can && h.can.update && hu.deferred && hu.applyStaged && hu.applyPatch && hu.installFull);
  }
  var applyRequested = false;
  async function background(p) {
    if (running || state.status === 'ready') return;
    running = true; set({ bg: true, error: null, fallback: false, patchError: null });
    var h = host(), meta = { version: p.version, channel: p.channel, targetSha256: p.targetSha256, targetSize: p.targetSize, file: p.full.file, deferred: true };
    try {
      var r = null;
      if (p.mode === 'patch') {
        try { var pb = await fetchVerified(p, 'patch'); set({ status: 'installing' }); r = await h.update.applyPatch(pb, Object.assign({ patchSha256: p.sha256 }, meta)); }
        catch (e) { set({ fallback: true, patchError: e.code || e.message }); r = null; }
      }
      if (r !== 'staged') { var fb = await fetchVerified(p.full, 'full'); set({ status: 'installing' }); r = await h.update.installFull(fb, meta); }
      if (r !== 'staged') throw Object.assign(new Error('NOT_STAGED'), { code: 'NOT_STAGED' });
      set({ status: 'ready', plan: p, progress: null });
    } catch (e) {
      set({ status: 'available', error: null, bgError: e.code || e.message || 'ERR' });
    } finally {
      running = false; set({ bg: false });
      var apply = applyRequested; applyRequested = false;
      if (apply && state.status === 'ready') run().catch(function () {});
    }
  }
  /** Tek tuş: her şeyi yapar. Yama yolunda herhangi bir hata → tam dosya. Hazırlanmış güncelleme varsa hemen kurar. */
  async function run() {
    if (running) { if (state.bg) applyRequested = true; return; }
    var h = host();
    if (state.status === 'ready' && h.update && h.update.applyStaged) {
      try { set({ status: 'restarting' }); await h.update.applyStaged(); return 'staged'; }
      catch (e) { set({ status: 'available' }); }
    }
    var p = state.plan || (await check());
    if (!p) return;
    if (state.status === 'ready') return run();
    if (!h.can || !h.can.update) {
      set({ status: 'error', error: 'NOT_PACKAGED' });
      return;
    }
    running = true; set({ error: null, fallback: false, patchError: null });
    var meta = { version: p.version, channel: p.channel, targetSha256: p.targetSha256, targetSize: p.targetSize, file: p.full.file };
    if (FC.storage) FC.storage.set('whatsnew.pending', { version: p.version, notes: p.notes });
    /* Yerel kabuk indirme + yama + kurulumu kendisi yapabiliyorsa (Android Java: WebView'de CORS yok, büyük APK JS'ye taşınmaz;
       ortak ApkPatchInstaller: kurulu APK + yama → yeni APK, hata olursa tam APK): FC.host.update.run(plan, ilerleme).
       ilerleme olayları: {patch:bool, done, total, finished} | {patchFailed:true, error} | {installing:true}.
       Döner: 'restarting' | 'done' | 'patch' | 'full' (ya da Promise). Hata → durum 'error'. */
    if (h.update && typeof h.update.run === 'function') {
      try {
        var tr = null, curMode = null;
        set({ status: 'downloading', mode: p.mode, progress: { done: 0, total: p.size, pct: 0, remaining: p.size, speed: 0 } });
        var rn = await h.update.run(p, function (ev) {
          if (!ev) return;
          if (ev.patchFailed) { set({ fallback: true, patchError: ev.error || 'PATCH' }); return; }
          if (ev.installing) { set({ status: 'installing' }); return; }
          var m = ev.patch ? 'patch' : 'full';
          if (!tr || m !== curMode) { tr = FC.progress.tracker(ev.total || (m === 'patch' ? p.size : p.full.size)); curMode = m; }
          set({ status: 'downloading', mode: m, progress: tr.update(ev.done || 0, ev.finished) });
        });
        set({ status: rn === 'restarting' ? 'restarting' : 'done' });
        return rn || 'native';
      } catch (e) {
        set({ status: 'error', error: e.code || e.message || 'ERR' });
        throw e;
      } finally { running = false; }
    }
    try {
      if (p.mode === 'patch') {
        try {
          var pb = await fetchVerified(p, 'patch');
          set({ status: 'installing' });
          var r1 = await h.update.applyPatch(pb, Object.assign({ patchSha256: p.sha256 }, meta));
          set({ status: r1 === 'restarting' ? 'restarting' : 'done' });
          return 'patch';
        } catch (e) {
          set({ fallback: true, patchError: e.code || e.message });
        }
      }
      var fb = await fetchVerified(p.full, 'full');
      set({ status: 'installing' });
      var r2 = await h.update.installFull(fb, meta);
      set({ status: r2 === 'restarting' ? 'restarting' : 'done' });
      return 'full';
    } catch (e) {
      set({ status: 'error', error: e.code || e.message || 'ERR' });
      throw e;
    } finally { running = false; }
  }

  function start(c) {
    cfg = c || {};
    if (timer) clearInterval(timer);
    var ms = Math.max(1, cfg.intervalHours || 6) * 3600000;
    set({ current: opts().version });
    if (cfg.autoCheck !== false) {
      setTimeout(function () { check({ silent: true }); }, cfg.firstDelayMs == null ? 6000 : cfg.firstDelayMs);
      timer = setInterval(function () { check({ silent: true }); }, ms);
      if (g.addEventListener) g.addEventListener('online', function () { if (state.status !== 'available') check({ silent: true }); });
    }
    return api;
  }
  function errorText(code) {
    var t = FC.t || function (k) { return k; };
    if (code === 'BAD_HASH') return t('fc.update.bad');
    if (code === 'OFFLINE') return t('fc.update.offline');
    if (code === 'NOT_PACKAGED') return t('fc.update.nativeRequired');
    if (code === 'IZIN' || code === 'PERMISSION') return t('fc.update.permission');
    if (code === 'NETWORK' || code === 'TIMEOUT' || /failed to fetch/i.test(String(code))) return t('fc.update.network');
    return t('fc.update.failed', { e: code });
  }
  var api = { start: start, check: check, run: run, subscribe: subscribe, state: snapshot, errorText: errorText, plan: plan, cmp: cmp, parse: parse, sha256: sha256, manifestUrl: manifestUrl, assetUrl: assetUrl, _reset: function () { cfg = {}; subs = []; running = false; applyRequested = false; state = { status: 'idle', current: '', plan: null, progress: null, mode: null, error: null, checkedAt: null }; if (timer) clearInterval(timer); timer = null; }, _config: function (c) { cfg = c; } };
function makeUpdateNotice(language, install) {
  const seen = new Set();
  let dialog, banner, version;
  function clear() {
    if (dialog) dialog.remove();
    if (banner) banner.remove();
    dialog = banner = version = null;
  }
  return function present(next) {
    if (!next) { clear(); return; }
    if (!document.body || version === next) return;
    clear();
    version = next;
    const labels = ({
      en: ['Update available', 'Update now', 'Later'],
      ar: ['يتوفر تحديث', 'حدّث الآن', 'لاحقًا']
    })[language()] || ['Güncelleme var', 'Şimdi güncelle', 'Daha sonra'];
    const title = labels[0] + ' · v' + next;
    function button(label, action) {
      const element = document.createElement('button');
      element.type = 'button';
      element.textContent = label;
      element.onclick = action;
      return element;
    }
    function apply() {
      if (dialog && dialog.open) dialog.close();
      install();
    }
    banner = button(title + ' · ' + labels[1], apply);
    banner.style.cssText = 'position:fixed;inset-block-start:env(safe-area-inset-top,0px);inset-inline-start:50%;transform:translateX(-50%);z-index:2147483646;max-width:90vw;background:#153052;color:white;border:1px solid #9ab7d9;border-radius:6px;padding:6px 12px;cursor:pointer;-webkit-app-region:no-drag';
    banner.dir = 'auto';
    document.body.appendChild(banner);
    if (seen.has(next)) return;
    dialog = document.createElement('dialog');
    dialog.style.cssText = 'position:fixed;inset:0;margin:auto;width:max-content;height:max-content;max-width:90vw;border-radius:12px;padding:20px;z-index:2147483647;-webkit-app-region:no-drag';
    dialog.setAttribute('aria-label', title);
    const heading = document.createElement('h2');
    heading.textContent = title;
    dialog.append(heading, button(labels[1], apply), button(labels[2], () => dialog.close()));
    document.body.appendChild(dialog);
    dialog.showModal();
    seen.add(next);
  };
}
  FC.updater = api;

  if (g.document) {
    api.showsUpdateNotice = true;
    const present = makeUpdateNotice(() => FC.i18n ? FC.i18n.lang() : 'tr', () => api.run().catch(() => {}));
    function reflect(s) {
      if (!g.document.body) return;
      if (s.status === 'none' || s.status === 'done') present(null);
      else if (s.plan && ['available', 'queued', 'ready'].includes(s.status)) present(s.plan.version);
    }
    subscribe(reflect);
    if (!g.document.body) g.document.addEventListener('DOMContentLoaded', () => reflect(snapshot()), {once:true});
  }

  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
