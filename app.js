(function () {
  "use strict";
  var CFG = window.UC_CONFIG;
  var AYLAR = ["Ocak","Şubat","Mart","Nisan","Mayıs","Haziran","Temmuz","Ağustos","Eylül","Ekim","Kasım","Aralık"];
  var GUNLER = ["Pazar","Pazartesi","Salı","Çarşamba","Perşembe","Cuma","Cumartesi"];
  var C = null, MONTHS = [], DAYS = [], ALL_KEYS = [], TASK_LABEL = {};

  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function key(day, t) { return day.id + "-" + ((C && C.alias && C.alias[t]) || t); }
  function buildCalendar(content) {
    C = content; TASK_LABEL = C.tasks || {}; MONTHS = []; DAYS = []; ALL_KEYS = [];
    (C.months || []).forEach(function (src) {
      var p = src.start.split("-").map(Number), kind = (C.kinds || {})[src.kind] || {};
      var m = { key: src.key, title: src.title, emoji: src.emoji || "", ay: src.short, n: src.days, kind: kind, c1: src.c1, c2: src.c2, text: src.text, bar: src.bar };
      MONTHS.push(m);
      for (var i = 0; i < m.n; i++) {
        var d = new Date(p[0], p[1] - 1, p[2] + i, 12), wd = d.getDay(), id = iso(d), tasks = [];
        if (kind.weekly && kind.weekly[wd]) tasks.push(kind.weekly[wd]);
        (kind.daily || []).forEach(function (t) { tasks.push(t); });
        DAYS.push({ id: id, d: d, wd: wd, m: m, hijri: m.ay + " " + (i + 1), tasks: tasks, note: (C.special || {})[id] || "" });
      }
    });
    DAYS.forEach(function (day) { day.tasks.forEach(function (t) { ALL_KEYS.push(key(day, t)); }); });
    COLS = C.columns || [];
    applyLook();
  }
  function applyLook() { if (C) document.title = C.pageTitle || "Üç Aylar Takip"; }
  var COLS = [];
  function T(t) { return TASK_LABEL[t] || [t, ""]; }
  function isTri(k) { return !!C && (C.tri || []).indexOf(k.slice(11)) >= 0; }
  function ramStats(i, tIso) {
    var c = S.prog[i] || {}, r = { tut: 0, maz: 0, bos: 0, kalan: 0, tot: 0, first: null, last: null, mk: null };
    DAYS.forEach(function (day) {
      day.tasks.forEach(function (t) {
        if ((C.tri || []).indexOf(t) < 0) return;
        var v = c[key(day, t)]; r.tot++; if (!r.first) { r.first = day.id; r.mk = day.m.key; } r.last = day.id;
        if (v === 2) r.maz++; else if (v) r.tut++; else if (day.id < tIso) r.bos++; else r.kalan++;
      });
    });
    return r;
  }
  function fill(str, n) { return String(str || "").replace("{n}", n); }
  function todayIso() { return iso(new Date()); }
  function dayIndexFor(isoStr) {
    for (var i = 0; i < DAYS.length; i++) if (DAYS[i].id === isoStr) return i;
    return isoStr < DAYS[0].id ? -1 : DAYS.length;
  }
  function fmtDate(day) { return day.d.getDate() + " " + AYLAR[day.d.getMonth()] + " " + day.d.getFullYear(); }

  // ---------- Durum ----------
  function lsGet(k, def) { try { var v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  var KEYS = lsGet("uc_keys", null);
  var S = {
    keys: KEYS,
    me: KEYS ? KEYS.i : null,
    people: lsGet("uc_people", ["Kişi 1", "Kişi 2", "Kişi 3", "Kişi 4"]),
    prog: lsGet("uc_prog", [{}, {}, {}, {}]),
    updated: lsGet("uc_upd", [null, null, null, null]),
    pending: lsGet("uc_pending", []),
    content: lsGet("uc_content", null),
    view: "bugun",
    dayIdx: null,
    calWho: null,
    online: null,
    lastSync: null,
    rev: 0,
    fail: 0
  };
  function persist() {
    lsSet("uc_people", S.people); lsSet("uc_prog", S.prog); lsSet("uc_upd", S.updated); lsSet("uc_pending", S.pending);
  }

  // ---------- GitHub ----------
  function b64enc(s) { return btoa(unescape(encodeURIComponent(s))); }
  function b64dec(s) { return decodeURIComponent(escape(atob(s.replace(/\s/g, "")))); }
  function api(repo, path, token, opts) {
    opts = opts || {};
    var url = "https://api.github.com/repos/" + CFG.owner + "/" + repo + "/contents/" + path;
    if (!opts.method) url += "?ref=" + encodeURIComponent(CFG.branch) + "&t=" + Date.now();
    return fetch(url, {
      method: opts.method || "GET",
      cache: "no-store",
      headers: { "Authorization": "Bearer " + token, "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
  }
  function GhError(status, msg, kind) { this.status = status; this.message = msg; this.kind = kind || ""; }
  function failFrom(r) {
    if (r.headers && r.headers.get("x-ratelimit-remaining") === "0") return new GhError(r.status, "GitHub istek sınırı doldu. Biraz sonra kendiliğinden yeniden denenecek.", "rate");
    if (r.status === 401) return new GhError(401, "Eşleşme kodunun süresi dolmuş ya da iptal edilmiş. Grubu kuran kişiden yeni kod iste.", "auth");
    if (r.status === 403 || r.status === 404) return new GhError(r.status, "Verilere erişilemedi. Eşleşme kodu bu veriler için yetkili değil.", "auth");
    return new GhError(r.status, "GitHub hatası (" + r.status + ").");
  }
  var OFFLINE = "İnternet bağlantısı yok. İşaretler telefonda saklanıyor, bağlanınca gönderilecek.";
  async function getJson(repo, path, token, missingOk) {
    var r;
    try { r = await api(repo, path, token); } catch (e) { throw new GhError(0, OFFLINE); }
    if (r.status === 404 && missingOk) return { json: null, sha: null };
    if (!r.ok) throw failFrom(r);
    var j = await r.json();
    return { json: JSON.parse(b64dec(j.content || "") || "null"), sha: j.sha };
  }
  async function putJson(repo, path, token, obj, sha, msg) {
    var body = { message: msg, content: b64enc(JSON.stringify(obj, null, 1) + "\n"), branch: CFG.branch };
    if (sha) body.sha = sha;
    var r;
    try { r = await api(repo, path, token, { method: "PUT", body: body }); } catch (e) { throw new GhError(0, OFFLINE); }
    if (r.status === 409 || r.status === 422) throw new GhError(409, "conflict");
    if (!r.ok) throw failFrom(r);
    return (await r.json()).content.sha;
  }
  function RD() { return S.keys.r; }
  function WR() { return S.keys.w; }
  var MYREPO = function () { return CFG.personRepos[S.me]; };
  async function loadContent(readToken) {
    var cj = await getJson(CFG.contentRepo, CFG.dataDir + "/icerik.json", readToken || RD());
    if (!cj.json || !cj.json.months) throw new GhError(404, "İçerik bulunamadı.", "auth");
    S.content = cj.json; lsSet("uc_content", S.content);
    buildCalendar(S.content);
  }

  var pulling = false;
  async function pullAll(silent) {
    if (!S.keys || pulling) return;
    pulling = true;
    var rev0 = S.rev;
    if (!S.pending.length) setSync("Eşitleniyor…");
    try {
      await loadContent();
      var res = await Promise.all([getJson(CFG.contentRepo, CFG.dataDir + "/kisiler.json", RD(), true)].concat(CFG.personRepos.map(function (repo) { return getJson(repo, CFG.personFile, RD(), true); })));
      if (res[0].json && Array.isArray(res[0].json.people)) S.people = res[0].json.people.slice(0, 4);
      for (var i = 0; i < 4; i++) {
        var j = res[i + 1].json;
        // Kendi verimde: yenileme sürerken işaret ya da kayıt olduysa telefondaki hâl daha güncel
        if (i === S.me && (S.rev !== rev0 || saving || S.pending.length)) continue;
        S.prog[i] = (j && j.checked) || {};
        S.updated[i] = (j && j.updated) || null;
      }
      S.online = true; S.lastSync = new Date();
      persist(); render();
      setSync();
    } catch (e) {
      S.online = e.status === 0 ? false : S.online;
      setSync(e.message || "Eşitlenemedi");
      if (!silent && e.status !== 0) toast(e.message);
    } finally { pulling = false; }
  }
  function applyOps(checked, ops) {
    ops.forEach(function (o) { if (o.v) checked[o.id] = o.v; else delete checked[o.id]; });
    return checked;
  }
  var saveTimer = null, saving = false;
  function scheduleSave(ms) { clearTimeout(saveTimer); saveTimer = setTimeout(saveMine, ms == null ? 1200 : ms); }
  async function saveMine() {
    if (S.me == null || !S.keys || !S.pending.length) return;
    if (saving) { scheduleSave(800); return; }
    saving = true; setSync("Kaydediliyor…");
    var ops = S.pending.slice(), ok = false, err = null;
    try {
      for (var attempt = 0; attempt < 3 && !ok; attempt++) {
        var cur = await getJson(MYREPO(), CFG.personFile, WR(), true);
        var checked = applyOps(Object.assign({}, (cur.json && cur.json.checked) || {}), ops);
        var now = new Date().toISOString();
        try {
          await putJson(MYREPO(), CFG.personFile, WR(), { checked: sortObj(checked), updated: now }, cur.sha, describe(ops));
          S.pending = S.pending.slice(ops.length);
          S.prog[S.me] = applyOps(Object.assign({}, checked), S.pending);
          S.updated[S.me] = now; S.online = true; S.lastSync = new Date(); S.rev++; S.fail = 0;
          ok = true;
        } catch (e) { if (e.status !== 409 || attempt === 2) throw e; }
      }
    } catch (e) { err = e; }
    saving = false;
    persist();
    if (ok) { setSync(); render(); if (S.pending.length) scheduleSave(300); return; }
    // Hata: art arda denemek yerine giderek uzayan aralıklarla bekle
    S.fail++;
    if (err.status === 0) S.online = false;
    var wait = err.kind === "auth" ? 300000 : Math.min(300000, 10000 * Math.pow(2, S.fail - 1));
    setSync(err.message);
    if (S.fail === 1 && err.status !== 0) toast(err.message);
    scheduleSave(wait);
  }
  function sortObj(o) { var r = {}; Object.keys(o).sort().forEach(function (k) { r[k] = o[k]; }); return r; }
  function describe(ops) {
    var last = ops[ops.length - 1];
    return ops.length === 1 ? (last.v === 2 ? "mazeretli " : last.v ? "işaretlendi " : "kaldırıldı ") + last.id : ops.length + " değişiklik";
  }

  function toggle(k) {
    if (S.me == null) return;
    var mine = S.prog[S.me] || (S.prog[S.me] = {});
    var cur = mine[k] || 0, v = isTri(k) ? (cur + 1) % 3 : (cur ? 0 : 1);
    if (v) mine[k] = v; else delete mine[k];
    S.pending.push({ id: k, v: v });
    S.rev++;
    persist(); render(); scheduleSave();
    if (navigator.vibrate) try { navigator.vibrate(12); } catch (e) {}
  }

  // ---------- Eşleşme kodu ----------
  var ALPHA = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
  function normCode(s) { return String(s || "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1"); }
  function fromB64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  async function deriveKey(code, salt, iter) {
    var base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt: salt, iterations: iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  }
  async function unlock(code) {
    var r;
    try { r = await fetch(CFG.keysFile + "?t=" + Date.now(), { cache: "no-store" }); } catch (e) { throw new Error("İnternet bağlantısı yok."); }
    if (!r.ok) throw new Error("Uygulama henüz kurulmamış. Grubu kuran kişiye haber ver.");
    var kf = await r.json(), c = normCode(code);
    if (c.length < 8) throw new Error("Kod eksik görünüyor.");
    for (var n = 0; n < kf.items.length; n++) {
      var it = kf.items[n];
      try {
        var key = await deriveKey(c, fromB64(it.s), kf.iter);
        var plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(it.iv) }, key, fromB64(it.c));
        return JSON.parse(new TextDecoder().decode(plain));
      } catch (e) { /* bu kişiye ait değil */ }
    }
    throw new Error("Kod tanınmadı. Harfleri kontrol edip yeniden dene.");
  }

  // ---------- Yardımcılar ----------
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function rel(isoStr) {
    if (!isoStr) return "henüz işaret yok";
    var s = (Date.now() - new Date(isoStr).getTime()) / 1000;
    if (s < 90) return "az önce";
    if (s < 3600) return Math.round(s / 60) + " dk önce";
    if (s < 86400) return Math.round(s / 3600) + " sa önce";
    var d = new Date(isoStr); return d.getDate() + " " + AYLAR[d.getMonth()];
  }
  var toastT;
  function toast(msg) { var t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove("show"); }, 3200); }
  function $(s) { return document.querySelector(s); }
  var syncMsg = "";
  function setSync(msg) {
    syncMsg = msg || "";
    var el = document.getElementById("hs-dot"); if (el) el.outerHTML = syncLine();
  }
  function syncLine() {
    var cls = S.online === false ? "off" : (S.pending.length || syncMsg ? "wait" : "");
    var txt = syncMsg || (S.pending.length ? S.pending.length + " işaret gönderilecek" : (S.lastSync ? "Eşitlendi" : "Bağlanıyor…"));
    return '<span id="hs-dot" style="display:inline-flex;align-items:center;gap:6px"><i class="dot ' + cls + '"></i>' + esc(txt) + "</span>";
  }
  function stats(i, uptoIso) {
    var c = S.prog[i] || {}, done = 0, tot = 0, doneUp = 0, totUp = 0, per = {};
    DAYS.forEach(function (day) {
      day.tasks.forEach(function (t) {
        var k = key(day, t); if (c[k] === 2) return; var ok = !!c[k];
        tot++; if (ok) done++;
        if (day.id <= uptoIso) { totUp++; if (ok) doneUp++; }
        var p = per[day.m.key] || (per[day.m.key] = { d: 0, t: 0 }); p.t++; if (ok) p.d++;
      });
    });
    // Seri: bugünden geriye, tüm görevleri tamam olan ardışık günler (bugün eksikse dünden başlar)
    var streak = 0, idx = dayIndexFor(uptoIso);
    if (idx >= DAYS.length) idx = DAYS.length - 1;
    for (var j = idx; j >= 0; j--) {
      var day = DAYS[j]; if (!day.tasks.length) continue;
      var all = day.tasks.every(function (t) { return c[key(day, t)]; });
      if (all) streak++; else if (j === idx) continue; else break;
    }
    return { done: done, tot: tot, doneUp: doneUp, totUp: totUp, per: per, streak: streak };
  }
  function pct(a, b) { return b ? Math.round(a * 100 / b) : 0; }


  // ---------- Görünümler ----------
  var AVC = ["#cdeedb", "#f6d9f0", "#ffe6b5", "#d6ecff"];
  var WDS = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
  var CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  var HOUR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9"/></svg>';
  var CHEV = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
  var LEFT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>';
  var RIGHT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
  var PEOPLE_I = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="8" r="3.6"/><path d="M2.5 19.5c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6v.5h-13z"/><circle cx="17" cy="9" r="2.8" opacity=".55"/><path d="M15.8 13.6c3.3.2 5.7 2.4 5.7 5.6v.8h-4.6c0-2.6-.4-4.6-1.1-6.4z" opacity=".55"/></svg>';
  function ini(nm) { return esc(String(nm || "?").trim().charAt(0).toLocaleUpperCase("tr")); }
  function tile(i, cls) { return '<span class="tile ' + (cls || "") + '" style="background:' + AVC[i % 4] + '">' + ini(S.people[i]) + "</span>"; }
  function dayDone(i, day) { var c = S.prog[i] || {}; return day.tasks.filter(function (t) { return c[key(day, t)]; }).length; }

  function render() {
    if (!S.keys || !C) {
      if (S.keys && S.content) { buildCalendar(S.content); }
      else { show("kurulum"); if (S.keys) $("#v-kurulum").innerHTML = '<div class="welcome"><div class="help">Yükleniyor…</div></div>'; else renderSetup(); return; }
    }
    ({ bugun: renderToday, takvim: renderCal, grup: renderGroup, ayar: renderSettings })[S.view]();
    show(S.view);
  }
  function show(v) {
    document.querySelectorAll(".view").forEach(function (el) { el.hidden = el.id !== "v-" + v; });
    $("#tabs").hidden = v === "kurulum";
    $("#hd").hidden = v === "kurulum";
    markTab(v);
  }
  function header(small, big, sub) {
    $("#hd").innerHTML = '<div><small>' + small + "</small><h1>" + big + '</h1><div class="sub2" id="hs">' + (sub != null ? sub : syncLine()) + '</div></div><button class="me-btn" data-v="ayar" aria-label="Ayarlar">' + tile(S.me) + "</button>";
  }

  function gaugeSvg(p) {
    var n = 22, on = Math.round(n * p / 100), cx = 160, cy = 150, r1 = 92, r2 = 128, h = "";
    for (var i = 0; i < n; i++) {
      var a = Math.PI - (i + 0.5) * Math.PI / n, c = Math.cos(a), s = Math.sin(a);
      var col = i < on ? (i < on * 0.5 ? "#7fd3f0" : "#9fe0f6") : "#ececf0";
      h += '<line x1="' + (cx + r1 * c).toFixed(1) + '" y1="' + (cy - r1 * s).toFixed(1) + '" x2="' + (cx + r2 * c).toFixed(1) + '" y2="' + (cy - r2 * s).toFixed(1) + '" stroke="' + col + '" stroke-width="15" stroke-linecap="round"/>';
    }
    return '<svg viewBox="0 0 320 160" aria-hidden="true">' + h + "</svg>";
  }

  function renderToday() {
    var tIso = todayIso(), ti = dayIndexFor(tIso);
    if (S.dayIdx == null) S.dayIdx = Math.max(0, Math.min(DAYS.length - 1, ti));
    var day = DAYS[S.dayIdx], mine = S.prog[S.me] || {}, h = "";
    var big = esc(day.hijri);
    header("Merhaba, " + esc(S.people[S.me]), big, (day.id === tIso ? "Bugün, " : "") + day.d.getDate() + " " + AYLAR[day.d.getMonth()] + " " + GUNLER[day.wd] + ' <span style="opacity:.4">·</span> ' + syncLine());

    if (ti < 0) h += '<div class="note">⏳ ' + esc(fill(C.beforeText, Math.ceil((DAYS[0].d - new Date()) / 86400000))) + "</div>";

    // Gösterge: içinde bulunulan ayın bugüne kadarki ilerlemesi
    var m = day.m;
    if (!DAYS.some(function (d) { return d.m === m && d.tasks.length; })) { for (var q = S.dayIdx; q >= 0; q--) if (DAYS[q].tasks.length) { m = DAYS[q].m; break; } }
    var st = stats(S.me, tIso), mp = periodStats(S.me, m.key, tIso);
    var rankList = S.people.map(function (_, i) { return { i: i, p: periodStats(i, "all", tIso).p }; }).sort(function (a, b) { return b.p - a.p; });
    var myRank = rankList.findIndex(function (x) { return x.i === S.me; }) + 1;
    var dn = dayDone(S.me, day);
    h += '<div class="card"><div class="ch"><div><h2>' + esc(m.ay) + ' ilerlemesi</h2><div class="s">Bugüne kadarki görevler</div></div><span class="r">' + mp.d + " / " + mp.t + "</span></div>";
    h += '<div class="gauge">' + gaugeSvg(mp.p) + '<div class="mid"><div class="e">' + esc(m.emoji) + "</div><b>%" + mp.p + "</b><span>tamamlandı</span></div></div>";
    h += '<div class="trio"><div><span class="e">✅</span><span><small>Bugün</small><b>' + (day.tasks.length ? dn + "/" + day.tasks.length : "Bayram") + '</b></span></div><div><span class="e">🔥</span><span><small>Seri</small><b>' + st.streak + ' gün</b></span></div><div><span class="e">🏅</span><span><small>Grupta</small><b>' + myRank + ". sıra</b></span></div></div>";

    // Haftalık seri
    var mon = new Date(day.d); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
    var first = DAYS[0].id, last = DAYS[DAYS.length - 1].id;
    h += '<div class="week">';
    for (var k = 0; k < 7; k++) {
      var dd = new Date(mon); dd.setDate(mon.getDate() + k);
      var id = iso(dd), idx = dayIndexFor(id), cls = "", inner = "";
      if (id < first || id > last) cls = " out";
      else {
        var D = DAYS[idx], n = dayDone(S.me, D), tot = D.tasks.length;
        if (!tot) cls = "";
        else if (n === tot) { cls = " full"; inner = CHECK; }
        else if (id < tIso && n === 0) { cls = " miss"; inner = "!"; }
        else if (n > 0 || id === tIso) { cls = " part"; }
        if (idx === S.dayIdx) cls += " on";
        if (id === tIso) cls += " today";
      }
      var pp = cls.indexOf("part") >= 0 ? Math.round(dayDone(S.me, DAYS[idx]) * 100 / DAYS[idx].tasks.length) : 0;
      h += '<button class="wd' + cls + '"' + (idx >= 0 && idx < DAYS.length ? ' data-day="' + idx + '"' : "") + ' style="--p:' + pp + '%"><span class="c">' + inner + '</span><span class="l">' + WDS[dd.getDay()] + '</span><span class="n">' + dd.getDate() + "</span></button>";
    }
    h += "</div></div>";

    // Görevler
    var left = day.tasks.length - dn;
    h += '<div class="card"><div class="ch"><div><h2>' + (day.id === tIso ? "Bugünün görevleri" : "Görevler") + '</h2><div class="s">' + (day.tasks.length ? dn + " tamam, " + left + " bekliyor" : "Görev yok") + '</div></div><div class="hdr-btns"><button class="chip-btn" data-nav="-1" aria-label="Önceki gün"' + (S.dayIdx === 0 ? " disabled" : "") + ">" + LEFT + '</button><button class="chip-btn" data-nav="1" aria-label="Sonraki gün"' + (S.dayIdx === DAYS.length - 1 ? " disabled" : "") + ">" + RIGHT + "</button></div></div>";
    if (day.note) h += '<div class="note">✨ ' + esc(day.note) + "</div>";
    if (day.tasks.length) {
      var firstOpen = true;
      day.tasks.forEach(function (t) {
        var k2 = key(day, t), on = !!mine[k2], ex = mine[k2] === 2, L = T(t), cls2 = ex ? " on ex" : on ? " on" : (firstOpen ? " next" : "");
        if (!on) firstOpen = false;
        h += '<button class="act' + cls2 + '" data-k="' + k2 + '" aria-pressed="' + on + '"><span class="ic">' + esc(L[2] || "•") + '</span><span class="nm">' + esc(L[0]) + (isTri(k2) ? '<i class="hint">' + (ex ? "Mazeretli, tutulmadı" : on ? "Tutuldu" : "1 dokunuş: tuttum · 2: mazeretli") + "</i>" : "") + '</span><span class="tg">' + esc(L[1]) + '</span><span class="st">' + (ex ? "M" : cls2 === " next" ? HOUR : CHECK) + "</span></button>";
      });
    } else h += '<div class="rest">' + esc(day.m.emoji + " " + (C.restText || "")) + "</div>";
    h += "</div>";
    if (day.id !== tIso && ti >= 0 && ti < DAYS.length) h += '<button class="back" data-nav="today">Bugüne dön</button>';

    // Ramazan orucu ve kaza borcu
    var rs = ramStats(S.me, tIso);
    if (rs.tot && (day.m.key === rs.mk || tIso >= rs.first)) {
      h += '<div class="card"><div class="ch"><div><h2>Ramazan orucu</h2><div class="s">' + (tIso > rs.last ? "Ramazan tamamlandı" : "Bugüne kadar") + '</div></div><span class="r">Borç: ' + rs.maz + " gün</span></div>";
      h += '<div class="trio"><div><span class="e">✅</span><span><small>Tutulan</small><b>' + rs.tut + ' gün</b></span></div><div><span class="e">📌</span><span><small>Kaza borcu</small><b>' + rs.maz + ' gün</b></span></div><div><span class="e">⏳</span><span><small>Kalan</small><b>' + rs.kalan + " gün</b></span></div></div>";
      if (rs.bos) h += '<div class="note">' + rs.bos + " geçmiş gün işaretlenmemiş. Tutmadıysan iki kez dokunup mazeretli işaretle, borca eklensin.</div>";
      h += "</div>";
    }

    // Aylar
    h += '<div class="sh">Aylar</div><div class="pastel">';
    MONTHS.filter(function (x) { return x.bar; }).forEach(function (x) {
      var s = periodStats(S.me, x.key, "9999");
      h += '<div class="pc" style="--c2:' + x.c2 + ";--tx:" + (x.text || "#1d1d1f") + '"><div class="ico">' + esc(x.emoji) + '</div><div class="k">' + esc(x.ay) + '</div><div class="v">' + s.d + "<small>/ " + s.t + " · %" + s.p + "</small></div></div>";
    });
    h += "</div>";
    $("#v-bugun").innerHTML = h;
  }

  function renderCal() {
    var who = S.calWho == null ? S.me : S.calWho, c = S.prog[who] || {}, tIso = todayIso(), editable = who === S.me;
    header("Takvim", esc(C.pageTitle || ""));
    var h = '<div class="seg">';
    S.people.forEach(function (nm, i) { h += '<button class="' + (i === who ? "on" : "") + '" data-who="' + i + '">' + esc(nm) + "</button>"; });
    h += "</div>" + (editable ? "" : '<div class="help" style="margin:-4px 6px 12px">' + esc(S.people[who]) + "'in takvimi. Buradan işaret değiştirilemez.</div>");
    var per = stats(who, "9999").per;
    MONTHS.forEach(function (m) {
      var st = per[m.key];
      h += '<div class="card"><div class="ch"><h2>' + esc(m.emoji) + " " + esc(m.title) + '</h2><span class="r">' + (st ? st.d + " / " + st.t : "") + "</span></div>";
      var rsm = ramStats(who, tIso);
      if (rsm.mk === m.key) h += '<div class="borc">Tutulan ' + rsm.tut + ' gün · Kaza borcu <b>' + rsm.maz + " gün</b><br><span>Oruç: 1 dokunuş tutuldu, 2 dokunuş mazeretli (M)</span></div>";
      if (!m.kind.rest) {
        h += '<div class="mrow hd2"><div></div>';
        COLS.forEach(function (col) { var hd = m.kind.heads && m.kind.heads[col.key] != null ? m.kind.heads[col.key] : col.head; h += "<div>" + hd + "</div>"; });
        h += "</div>";
      }
      DAYS.filter(function (d) { return d.m === m; }).forEach(function (day) {
        h += '<div class="mrow' + (day.id === tIso ? " today" : "") + '" id="d-' + day.id + '"><div class="dt">' + day.d.getDate() + " " + AYLAR[day.d.getMonth()] + "<i>" + GUNLER[day.wd] + " · " + esc(day.hijri) + "</i>" + (day.note ? "<em>✦ " + esc(day.note) + "</em>" : "") + "</div>";
        COLS.forEach(function (colDef) {
          var col = colDef.key, t = null;
          day.tasks.forEach(function (x) { if (x === col || (C.alias && C.alias[x] === col) || (C.colOf && C.colOf[x] === col)) t = x; });
          if (!t) { h += m.kind.rest ? "<div></div>" : '<div class="na"></div>'; return; }
          var k = key(day, t), on = !!c[k], ex = c[k] === 2;
          h += '<button class="cb' + (ex ? " on ex" : on ? " on" : "") + '" data-k="' + k + '"' + (editable ? "" : " disabled") + ' aria-label="' + fmtDate(day) + " " + esc(T(t)[0]) + '" aria-pressed="' + on + '"><span>' + (ex ? "M" : CHECK) + "</span></button>";
        });
        h += "</div>";
      });
      h += "</div>";
    });
    $("#v-takvim").innerHTML = h;
  }

  function periodStats(i, mk, tIso) {
    var c = S.prog[i] || {}, d = 0, t = 0;
    DAYS.forEach(function (day) {
      if (mk !== "all" && day.m.key !== mk) return;
      if (day.id > tIso) return;
      day.tasks.forEach(function (x) { var v = c[key(day, x)]; if (v === 2) return; t++; if (v) d++; });
    });
    return { d: d, t: t, p: pct(d, t) };
  }
  function renderGroup() {
    var tIso = todayIso(), mk = S.period || "all";
    header("Grup", esc(C.groupTitle || "Sıralama"));
    var h = '<div class="seg"><button class="' + (mk === "all" ? "on" : "") + '" data-period="all">Tümü</button>';
    MONTHS.filter(function (m) { return m.bar; }).forEach(function (m) { h += '<button class="' + (mk === m.key ? "on" : "") + '" data-period="' + m.key + '">' + esc(m.ay) + "</button>"; });
    h += "</div>";
    var tday = DAYS[dayIndexFor(tIso)];
    var doneToday = tday && tday.tasks.length ? S.people.filter(function (_, i) { return dayDone(i, tday) === tday.tasks.length; }).length : 0;
    h += '<div class="card"><div class="crew"><span class="ico">' + PEOPLE_I + '</span><div><h2>' + S.people.length + ' kişi</h2><div class="s">' + (tday && tday.tasks.length ? "Bugün " + doneToday + " kişi tüm görevleri tamamladı" : "Bugün görev yok") + '</div><div class="tiles">';
    S.people.forEach(function (_, i) { h += tile(i); });
    h += "</div></div></div></div>";

    var list = S.people.map(function (nm, i) { var p = periodStats(i, mk, tIso); return { i: i, nm: nm, p: p, st: stats(i, tIso) }; });
    var sorted = list.slice().sort(function (a, b) { return b.p.p - a.p.p || b.p.d - a.p.d; });
    var started = list.some(function (x) { return x.p.t; });
    var mine = sorted.findIndex(function (x) { return x.i === S.me; }) + 1;
    h += '<div class="card"><div class="ch"><div><h2>Sıralama</h2><div class="s">' + (!started ? "Bu dönem henüz başlamadı" : mine === 1 ? "Harika gidiyorsun, zirvedesin" : "Şu an " + mine + ". sıradasın") + "</div></div></div>";
    var order = [sorted[1], sorted[0], sorted[2]], cls = ["g2", "g1", "g3"], hts = [62, 82, 50];
    h += '<div class="pod">';
    order.forEach(function (x, j) {
      if (!x) { h += "<div></div>"; return; }
      h += '<div class="col ' + cls[j] + '"><div class="who">' + tile(x.i) + '<b class="' + (x.i === S.me ? "me" : "") + '">' + (x.i === S.me ? "Sen" : esc(x.nm)) + "</b><span>" + x.p.d + ' görev</span></div><div class="blk" style="height:' + hts[j] + '%"><span class="e">🔥</span>%' + x.p.p + "</div></div>";
    });
    h += "</div>";
    sorted.forEach(function (x, r) {
      h += '<div class="rank"><span class="n">' + (r + 1) + "</span>" + tile(x.i) + '<div class="x"><b>' + esc(x.nm) + (x.i === S.me ? '<span class="tagme">sen</span>' : "") + "</b><small>" + rel(S.updated[x.i]) + (x.st.streak > 1 ? " · 🔥 " + x.st.streak + " gün seri" : "") + "</small>";
      if (tday && tday.tasks.length) { h += '<div class="mini">'; tday.tasks.forEach(function (t) { h += "<i" + ((S.prog[x.i] || {})[key(tday, t)] ? ' class="on"' : "") + "></i>"; }); h += "</div>"; }
      h += '</div><span class="v">%' + x.p.p + "</span></div>";
    });
    h += "</div>";
    $("#v-grup").innerHTML = h;
  }

  function renderSettings() {
    var o = S.open || "";
    header("Ayarlar", "Profil ve uygulama");
    var h = '<div class="li">' + tile(S.me) + '<span class="lt">' + esc(S.people[S.me]) + '</span><span class="lv">Bu telefon</span></div>';
    h += '<button class="li" data-act="sync"><span class="lt">Şimdi eşitle</span><span class="lv">' + (S.lastSync ? rel(S.lastSync.toISOString()) : "henüz yok") + (S.pending.length ? " · " + S.pending.length + " bekliyor" : "") + "</span>" + CHEV + "</button>";
    h += ntfSection();
    h += '<button class="li" data-open="home"><span class="lt">Ana ekrana ekle</span><span class="lv">Nasıl?</span>' + CHEV + "</button>";
    if (o === "home") h += '<div class="panel help" style="padding-top:16px">iPhone: Safari\'de Paylaş düğmesi › Ana Ekrana Ekle.<br>Android: Chrome menüsü (⋮) › Ana ekrana ekle.</div>';
    h += '<button class="li" data-open="out"><span class="lt">Eşleşme kodu</span><span class="lv">Bu telefonda kayıtlı</span>' + CHEV + "</button>";
    if (o === "out") h += '<div class="panel"><div class="help" style="padding-top:12px">Kodu bu telefondan silersen yeniden girmen gerekir. Gönderilmiş işaretlerin kaybolmaz.' + (S.pending.length ? " <b>Henüz gönderilmemiş " + S.pending.length + " işaretin var, önce internete bağlanıp eşitle.</b>" : "") + '</div><button class="btn sec" data-act="logout">Kodu bu telefondan sil</button></div>';
    $("#v-ayar").innerHTML = h;
  }

  // ---------- Bildirimler ----------
  // Ayarlar kişinin kendi deposunda notify.json içinde durur; gönderimi GitHub'daki zamanlı görev yapar.
  var NTF_DEF = { aksam: { on: true, saat: 20 }, ozel: { on: true, saat: 18 } };
  S.ntf = lsGet("uc_ntf", null); S.ntfBusy = false; S.ntfErr = ""; S.thisSub = null;
  function pushOk() { return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window; }
  function cfgOf(o) { o = o || {}; return { aksam: Object.assign({}, NTF_DEF.aksam, o.aksam), ozel: Object.assign({}, NTF_DEF.ozel, o.ozel), subs: Array.isArray(o.subs) ? o.subs.slice() : [] }; }
  function b64u(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  async function mySub() { if (!pushOk()) return null; try { var reg = await navigator.serviceWorker.ready; return await reg.pushManager.getSubscription(); } catch (e) { return null; } }
  async function loadNtf() {
    if (S.me == null || !S.keys) return;
    try { var r = await getJson(MYREPO(), "notify.json", WR(), true); S.ntf = cfgOf(r.json); lsSet("uc_ntf", S.ntf); } catch (e) {}
    S.thisSub = await mySub();
    if (S.view === "ayar") render();
  }
  async function saveNtf(mut) {
    for (var a = 0; a < 3; a++) {
      var cur = await getJson(MYREPO(), "notify.json", WR(), true), n = cfgOf(cur.json);
      mut(n);
      try { await putJson(MYREPO(), "notify.json", WR(), n, cur.sha, "bildirim ayarı"); S.ntf = n; lsSet("uc_ntf", n); return; }
      catch (e) { if (e.status !== 409 || a === 2) throw e; }
    }
  }
  async function enableNtf() {
    if (!pushOk() || S.ntfBusy) return;
    S.ntfBusy = true; S.ntfErr = "";
    try {
      var p = await Notification.requestPermission();
      if (p !== "granted") throw new Error(p === "denied" ? "Bildirim izni kapalı. Telefonun Ayarlar › Bildirimler bölümünden Üç Aylar Takip için izin ver." : "İzin verilmedi.");
      render();
      var reg = await navigator.serviceWorker.ready;
      var sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(CFG.vapidPublic) }));
      var js = sub.toJSON();
      await saveNtf(function (n) { n.subs = n.subs.filter(function (s) { return s.endpoint !== js.endpoint; }); n.subs.push({ endpoint: js.endpoint, keys: js.keys, at: todayIso() }); n.subs = n.subs.slice(-3); });
      S.thisSub = sub; toast("Bildirimler açıldı");
    } catch (e) { S.ntfErr = e.message || "Bildirimler açılamadı."; }
    S.ntfBusy = false; render();
  }
  async function disableNtf() {
    S.ntfBusy = true; S.ntfErr = ""; render();
    try {
      var sub = await mySub(), ep = sub && sub.endpoint;
      if (sub) await sub.unsubscribe();
      if (ep) await saveNtf(function (n) { n.subs = n.subs.filter(function (s) { return s.endpoint !== ep; }); });
      S.thisSub = null; toast("Bu telefonda bildirimler kapandı");
    } catch (e) { S.ntfErr = e.message || "Kapatılamadı."; }
    S.ntfBusy = false; render();
  }
  async function testNtf() {
    try { var reg = await navigator.serviceWorker.ready; await reg.showNotification("Deneme bildirimi", { body: "Hatırlatmalar böyle görünecek.", icon: "assets/icon-192.png?v=10", tag: "deneme" }); }
    catch (e) { toast("Bildirim gösterilemedi"); }
  }
  function ntfSection() {
    var n = cfgOf(S.ntf), sup = pushOk(), ios = isIOS(), stand = isStandalone();
    var on = sup && !!S.thisSub && Notification.permission === "granted";
    var h = '<div class="sh2">Bildirimler</div><div class="panel np">';
    if (!sup || (ios && !stand)) return h + '<div class="help" style="padding-top:14px">' + (ios && !stand ? "iPhone'da bildirim almak için uygulamayı ana ekrana ekleyip oradan açman gerekiyor (iOS 16.4 ve üstü)." : "Bu tarayıcı bildirimleri desteklemiyor.") + "</div></div>";
    if (!on) h += '<div class="help" style="padding-top:14px">Akşam hatırlatması ve kandil haberleri için bu telefonda bir kez izin vermen yeterli. Saatleri izin verdikten sonra seçebilirsin.</div><button class="btn" data-act="ntf-on"' + (S.ntfBusy ? " disabled" : "") + ">" + (S.ntfBusy ? "Açılıyor…" : "Bu telefonda bildirimleri aç") + "</button>";
    if (S.ntfErr) h += '<div class="err">' + esc(S.ntfErr) + "</div>";
    if (!on) return h + "</div>";
    h += '<div style="height:8px"></div>' + nrow("aksam", "Akşam hatırlatması", "O gün eksik görev varsa", n.aksam) + nrow("ozel", "Kandil ve özel günler", "Bir gün önceden haber verir", n.ozel);
    h += '<div class="help" style="padding-top:10px">İkisine aynı saati seçersen tek bildirimde birleşir. Bildirim seçtiğin saatten birkaç dakika sonra gelebilir.</div>';
    if (on) h += '<div class="nbtns"><button class="btn sec" data-act="ntf-test">Deneme</button><button class="btn sec" data-act="ntf-off"' + (S.ntfBusy ? " disabled" : "") + ">Bu telefonda kapat</button></div>";
    return h + "</div>";
  }
  function nrow(k, t, s, c) {
    var opts = "";
    for (var hh = 7; hh <= 23; hh++) opts += '<option value="' + hh + '"' + (hh === Number(c.saat) ? " selected" : "") + ">" + String(hh).padStart(2, "0") + ":00</option>";
    return '<div class="nrow"><span class="t">' + t + "<small>" + s + '</small></span><select class="hsel" data-ntf="' + k + '" data-f="saat" aria-label="' + t + ' saati"' + (c.on ? "" : " disabled") + ">" + opts + '</select><input type="checkbox" class="sw" data-ntf="' + k + '" data-f="on" aria-label="' + t + '"' + (c.on ? " checked" : "") + "></div>";
  }
  document.addEventListener("change", function (ev) {
    var el = ev.target; if (!el || !el.dataset || !el.dataset.ntf) return;
    var k = el.dataset.ntf, f = el.dataset.f, val = f === "on" ? el.checked : Number(el.value);
    var n = cfgOf(S.ntf); n[k][f] = val; S.ntf = n; lsSet("uc_ntf", n); render();
    saveNtf(function (m) { m[k][f] = val; }).catch(function (e) { toast(e.message || "Ayar kaydedilemedi"); });
  });

  var setupState = { code: "", err: "", busy: false };
  var installEvt = null, installed = false;
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); installEvt = e; if (!S.keys) render(); });
  window.addEventListener("appinstalled", function () { installed = true; installEvt = null; if (!S.keys) render(); });
  function isStandalone() { try { return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true; } catch (e) { return false; } }
  function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
  var SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
  var PLUSQ = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';
  var MENU3 = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
  var DOTS = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
  var DOTSV = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';
  function step(n, title, text, icon) { return '<div class="istep"><span class="n">' + n + '</span><span><b>' + title + "</b><small>" + text + "</small></span>" + (icon ? '<span class="ii">' + icon + "</span>" : "") + "</div>"; }
  function renderInstall() {
    var ua = navigator.userAgent, ios = isIOS(), br = ios ? (/CriOS/.test(ua) ? "Chrome" : /FxiOS/.test(ua) ? "Firefox" : /EdgiOS/.test(ua) ? "Edge" : "Safari") : (/SamsungBrowser/.test(ua) ? "Samsung İnternet" : /Chrome/.test(ua) ? "Chrome" : "tarayıcı");
    var h = '<div class="welcome"><small>Hoş geldin,</small><h1>Uygulamayı telefonuna ekle</h1><div class="help">Üç Aylar Takip, App Store ya da Play Store\'dan indirilen bir uygulama değil. Bu sayfayı ana ekranına eklediğinde normal bir uygulama gibi açılır. Bir kez yapman yeterli, 1 dakika sürer.</div></div>';
    if (installed) {
      h += '<div class="card pad">' + step("✓", "Eklendi", "Şimdi bu sayfayı kapat ve ana ekranındaki <b>Üç Aylar Takip</b> simgesine dokun.") + "</div>";
    } else if (installEvt) {
      h += '<button class="btn" data-act="install">Ana ekrana ekle</button><div class="help" style="text-align:center;margin-top:10px">Telefon onay isteyecek, <b>Yükle</b> ya da <b>Ekle</b>\'ye dokun.</div>';
    } else if (ios) {
      h += '<div class="brchip">Şu an <b>' + br + "</b> kullanıyorsun</div>";
      h += '<div class="card pad">';
      if (br === "Safari") {
        h += step(1, "Paylaş düğmesine dokun", "Ekranın altındaki, kareden yukarı ok çıkan simge. Göremiyorsan adres çubuğundaki <b>•••</b> simgesine dokun, sonra <b>Paylaş</b>.", SHARE);
      } else {
        h += step(1, "Menüyü aç", "Adres çubuğu alttaysa solundaki <b>üç çizgi</b> simgesine dokun. Adres çubuğu üstteyse sağ alttaki <b>•••</b> simgesine dokun.", MENU3);
        h += step(2, "Paylaş'a dokun", "Açılan menüde <b>Paylaş</b> seçeneği var.", SHARE);
      }
      var o = br === "Safari" ? 1 : 2;
      h += step(o + 1, "Ana Ekrana Ekle'yi seç", "Paylaş ekranında listeyi yukarı kaydır, <b>Ana Ekrana Ekle</b> satırını bul.", PLUSQ);
      h += step(o + 2, "Ekle'ye dokun", "Sağ üstteki <b>Ekle</b>. Ad olarak <b>Üç Aylar Takip</b> yazılı gelir, değiştirme.");
      h += "</div>";
      h += '<div class="help" style="margin:0 6px 12px">Link WhatsApp içinde açıldıysa ve bu düğmeleri göremiyorsan, sağ üstteki Safari pusulasına dokunup linki Safari\'de aç.</div>';
    } else {
      h += '<div class="brchip">Şu an <b>' + br + "</b> kullanıyorsun</div>";
      h += '<div class="card pad">';
      h += step(1, "Menüyü aç", "Sağ üstteki <b>⋮</b> (üç nokta) simgesine dokun. Link WhatsApp içinde açıldıysa önce <b>Chrome'da aç</b>'ı seç.", DOTSV);
      h += step(2, "Ana ekrana ekle'ye dokun", "Bazı telefonlarda <b>Uygulamayı yükle</b> yazar.", PLUSQ);
      h += step(3, "Onayla", "<b>Ekle</b> ya da <b>Yükle</b>'ye dokun.");
      h += "</div>";
    }
    h += '<div class="card pad then"><img src="assets/icon-180.png?v=10" alt=""><span><b>Sonra</b><small>Ana ekranındaki <b>Üç Aylar Takip</b> simgesinden aç ve sana gönderilen eşleşme kodunu gir.</small></span></div>';
    h += '<button class="btn sec" data-act="skipinstall">Şimdilik tarayıcıda devam et</button>';
    $("#v-kurulum").innerHTML = h;
  }
  function renderSetup() {
    if (!isStandalone() && !setupState.skip) { renderInstall(); return; }
    var st = setupState, h = '<div class="welcome"><small>Hoş geldin,</small><h1>Birlikte takip edelim</h1><div class="help">Sana gönderilen eşleşme kodunu gir. Bir kez girmen yeterli, bu telefonda saklanır.</div></div>';
    h += '<div class="card pad"><label class="f" style="margin-top:0">Eşleşme kodu</label><div class="codebox"><input class="in" id="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XX" value="' + esc(st.code) + '" style="font-size:20px;letter-spacing:2px;text-transform:uppercase"><button class="paste" data-act="paste" type="button">Yapıştır</button></div>';
    if (st.err) h += '<div class="err">' + esc(st.err) + "</div>";
    h += '<button class="btn" data-act="code"' + (st.busy ? " disabled" : "") + ">" + (st.busy ? "Kontrol ediliyor…" : "Devam") + "</button></div>";
    $("#v-kurulum").innerHTML = h;
  }

  // ---------- Olaylar ----------
  document.addEventListener("click", async function (ev) {
    var b = ev.target.closest("button"); if (!b) return;
    if (b.dataset.v) { var nv = b.dataset.v; if (nv === S.view) { window.scrollTo({ top: 0, behavior: "smooth" }); return; } markTab(nv); vt("tab", function () { S.view = nv; S.open = ""; render(); window.scrollTo(0, 0); if (S.view === "takvim") jumpToday(); }); if (nv === "grup") pullAll(true); if (nv === "ayar") loadNtf(); return; }
    if (b.dataset.k && !b.disabled) { toggle(b.dataset.k); return; }
    if (b.dataset.day != null) { var nd = Number(b.dataset.day); if (nd === S.dayIdx) return; vt(nd > S.dayIdx ? "next" : "prev", function () { S.dayIdx = nd; render(); }); return; }
    if (b.dataset.nav === "today") { vt("tab", function () { S.dayIdx = null; render(); }); return; }
    if (b.dataset.nav) { var stp = Number(b.dataset.nav); vt(stp > 0 ? "next" : "prev", function () { S.dayIdx = Math.max(0, Math.min(DAYS.length - 1, S.dayIdx + stp)); render(); }); return; }
    if (b.dataset.who != null) { S.calWho = Number(b.dataset.who); render(); return; }
    if (b.dataset.period) { S.period = b.dataset.period; render(); return; }
    if (b.dataset.open) { S.open = S.open === b.dataset.open ? "" : b.dataset.open; render(); return; }
    var act = b.dataset.act;
    if (act === "install" && installEvt) { var ev2 = installEvt; installEvt = null; ev2.prompt(); try { var ch = await ev2.userChoice; if (ch && ch.outcome === "accepted") installed = true; } catch (e) {} render(); return; }
    if (act === "skipinstall") { setupState.skip = true; renderSetup(); return; }
    if (act === "paste") { try { var tx = await navigator.clipboard.readText(); var m = String(tx || "").toUpperCase().match(/[0-9A-Z]{4}-?[0-9A-Z]{4}-?[0-9A-Z]{2}/); $("#code").value = m ? m[0] : String(tx || "").trim(); } catch (e) { toast("Yapıştırılamadı. Kutuya uzun basıp Yapıştır'ı seç."); } return; }
    if (act === "code") {
      var code = ($("#code").value || "").trim();
      setupState.code = code; setupState.err = ""; setupState.busy = true; renderSetup();
      try {
        var k = await unlock(code);
        await loadContent(k.r);
        S.keys = k; S.me = k.i; lsSet("uc_keys", k);
        if (k.n) S.people[k.i] = k.n;
        S.view = "bugun"; setupState = { code: "", err: "", busy: false };
        render(); pullAll();
      } catch (e) { setupState.err = e.message; setupState.busy = false; renderSetup(); }
      return;
    }
    if (act === "ntf-on") { enableNtf(); return; }
    if (act === "ntf-off") { disableNtf(); return; }
    if (act === "ntf-test") { testNtf(); return; }
    if (act === "sync") { S.fail = 0; await saveMine(); await pullAll(); toast("Güncellendi"); return; }
    if (act === "logout") { try { ["uc_keys", "uc_content", "uc_people", "uc_prog", "uc_upd", "uc_pending", "uc_token", "uc_me", "uc_images"].forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {} location.reload(); return; }
  });
  document.addEventListener("keydown", function (ev) { if (ev.key === "Enter" && ev.target.id === "code") { var b = document.querySelector('[data-act="code"]'); if (b) b.click(); } });
  // Apple tarzı geçiş: destekleyen tarayıcıda yumuşak geçiş, diğerlerinde anında
  function vt(dir, fn) {
    var reduce = false; try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
    if (!document.startViewTransition || reduce) { fn(); return; }
    var root = document.documentElement; root.dataset.dir = dir;
    try { var t = document.startViewTransition(fn); t.finished.then(function () { delete root.dataset.dir; }, function () { delete root.dataset.dir; }); }
    catch (e) { delete root.dataset.dir; fn(); }
  }
  // Alt menü: seçili sekmenin arkasındaki kapsül kayarak yeni sekmeye geçer
  function markTab(v) {
    document.querySelectorAll("#tabs button").forEach(function (b) { b.classList.toggle("on", b.dataset.v === v); });
    movePill(true);
  }
  function movePill(anim) {
    var nav = document.getElementById("tabs"); if (!nav || nav.hidden) return;
    var pill = nav.querySelector(".pill");
    if (!pill) { pill = document.createElement("span"); pill.className = "pill"; pill.setAttribute("aria-hidden", "true"); nav.insertBefore(pill, nav.firstChild); }
    var b = nav.querySelector("button.on"); if (!b) return;
    var x = b.offsetLeft, w = b.offsetWidth;
    if (pill._x === x && pill._w === w) return;
    var jump = !anim || pill._x == null;
    if (jump) pill.style.transition = "none";
    pill.style.translate = x + "px 0"; pill.style.width = w + "px";
    if (jump) { void pill.offsetWidth; pill.style.transition = ""; }
    else { pill.classList.remove("go"); void pill.offsetWidth; pill.classList.add("go"); }
    pill._x = x; pill._w = w;
  }
  window.addEventListener("resize", function () { movePill(false); });
  function jumpToday() {
    var el = document.getElementById("d-" + todayIso());
    if (el) setTimeout(function () { el.scrollIntoView({ block: "center" }); }, 30);
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden && S.keys) { pullAll(true); if (S.pending.length) scheduleSave(0); } });
  window.addEventListener("online", function () { S.fail = 0; if (S.pending.length) scheduleSave(0); pullAll(true); });
  setInterval(function () { if (!document.hidden && S.keys) pullAll(true); }, 90000);

  ["gesturestart", "gesturechange"].forEach(function (t) { document.addEventListener(t, function (e) { e.preventDefault(); }, { passive: false }); });
  document.addEventListener("touchmove", function (e) { if (e.scale && e.scale !== 1) e.preventDefault(); }, { passive: false });
  try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock("portrait").catch(function () {}); } catch (e) {}
  if ("serviceWorker" in navigator) { try { navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(function () {}); } catch (e) {} }
  try { localStorage.removeItem("uc_token"); localStorage.removeItem("uc_images"); } catch (e) {}
  render();
  if (S.keys) { pullAll(true); if (S.pending.length) scheduleSave(500); }
})();
