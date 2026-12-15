(function () {
  "use strict";
  var CFG = window.UC_CONFIG;
  var AYLAR = ["Ocak","Şubat","Mart","Nisan","Mayıs","Haziran","Temmuz","Ağustos","Eylül","Ekim","Kasım","Aralık"];
  var GUNLER = ["Pazar","Pazartesi","Salı","Çarşamba","Perşembe","Cuma","Cumartesi"];
  var COLORS = ["#1f7a64", "#d0567f", "#c9952c", "#7d5ba6"];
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
  function applyLook() { if (C) document.title = C.pageTitle || "Takip"; }
  var COLS = [];
  function T(t) { return TASK_LABEL[t] || [t, ""]; }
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
  var S = {
    token: lsGet("uc_token", ""),
    me: lsGet("uc_me", null),
    people: lsGet("uc_people", ["Kişi 1", "Kişi 2", "Kişi 3", "Kişi 4"]),
    prog: lsGet("uc_prog", [{}, {}, {}, {}]),
    updated: lsGet("uc_upd", [null, null, null, null]),
    pending: lsGet("uc_pending", []),
    content: lsGet("uc_content", null),
    images: lsGet("uc_images", {}),
    view: "bugun",
    dayIdx: null,
    calWho: null,
    online: null,
    lastSync: null
  };
  function persist() {
    lsSet("uc_people", S.people); lsSet("uc_prog", S.prog); lsSet("uc_upd", S.updated); lsSet("uc_pending", S.pending);
  }

  // ---------- GitHub ----------
  function b64enc(s) { return btoa(unescape(encodeURIComponent(s))); }
  function b64dec(s) { return decodeURIComponent(escape(atob(s.replace(/\s/g, "")))); }
  function api(path, opts) {
    opts = opts || {};
    var url = "https://api.github.com/repos/" + CFG.owner + "/" + CFG.repo + "/contents/" + path;
    if (!opts.method) url += "?ref=" + encodeURIComponent(CFG.branch) + "&t=" + Date.now();
    return fetch(url, {
      method: opts.method || "GET",
      cache: "no-store",
      headers: {
        "Authorization": "Bearer " + (opts.token || S.token),
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json"
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
  }
  function GhError(status, msg) { this.status = status; this.message = msg; }
  function explain(status) {
    if (status === 401) return "Erişim anahtarı geçersiz ya da süresi dolmuş.";
    if (status === 403 || status === 404) return "Veri deposuna erişilemedi. Anahtarın " + CFG.owner + "/" + CFG.repo + " deposunda okuma ve yazma izni olmalı.";
    if (status === 0) return "İnternet bağlantısı yok. İşaretler telefonda saklanıyor, bağlanınca gönderilecek.";
    return "GitHub hatası (" + status + ").";
  }
  async function getJson(path, token) {
    var r;
    try { r = await api(path, { token: token }); } catch (e) { throw new GhError(0, explain(0)); }
    if (r.status === 404) {
      // Dosya yok mu, yoksa depo mu yok? Depo varsa dosya yeni oluşturulacak.
      var rr = await fetch("https://api.github.com/repos/" + CFG.owner + "/" + CFG.repo, { cache: "no-store", headers: { "Authorization": "Bearer " + (token || S.token), "Accept": "application/vnd.github+json" } }).catch(function () { return { status: 0 }; });
      if (rr.status === 200) return { json: null, sha: null };
      throw new GhError(rr.status === 200 ? 404 : (rr.status || 0), explain(rr.status === 0 ? 0 : 404));
    }
    if (!r.ok) throw new GhError(r.status, explain(r.status));
    var j = await r.json();
    return { json: JSON.parse(b64dec(j.content || "") || "null"), sha: j.sha };
  }
  async function putJson(path, obj, sha, msg) {
    var body = { message: msg, content: b64enc(JSON.stringify(obj, null, 1) + "\n"), branch: CFG.branch };
    if (sha) body.sha = sha;
    var r;
    try { r = await api(path, { method: "PUT", body: body }); } catch (e) { throw new GhError(0, explain(0)); }
    if (r.status === 409 || r.status === 422) throw new GhError(409, "conflict");
    if (!r.ok) throw new GhError(r.status, explain(r.status));
    var j = await r.json();
    return j.content.sha;
  }
  var P = function (i) { return CFG.dataDir + "/kisi" + (i + 1) + ".json"; };
  var PEOPLE = function () { return CFG.dataDir + "/kisiler.json"; };
  var CONTENT = function () { return CFG.dataDir + "/icerik.json"; };
  async function loadContent(token) {
    var cj = await getJson(CONTENT(), token);
    if (!cj.json || !cj.json.months) throw new GhError(404, "Veri deposunda içerik dosyası bulunamadı.");
    var imgs = {}, want = cj.json.images || {};
    await Promise.all(Object.keys(want).map(async function (k) {
      if (imgs[k] && imgs["_" + k] === want[k]) return;
      try {
        var r = await api(CFG.dataDir + "/" + want[k], { token: token });
        if (!r.ok) return;
        var j = await r.json();
        imgs[k] = "data:image/png;base64," + (j.content || "").replace(/\s/g, ""); imgs["_" + k] = want[k];
      } catch (e) {}
    }));
    S.content = cj.json; S.images = imgs;
    lsSet("uc_content", S.content); lsSet("uc_images", S.images);
    buildCalendar(S.content);
  }

  async function pullAll(silent) {
    if (!S.token) return;
    setSync("Eşitleniyor…");
    try {
      await loadContent();
      var res = await Promise.all([getJson(PEOPLE())].concat([0, 1, 2, 3].map(function (i) { return getJson(P(i)); })));
      if (res[0].json && Array.isArray(res[0].json.people)) S.people = res[0].json.people.slice(0, 4);
      for (var i = 0; i < 4; i++) {
        var j = res[i + 1].json;
        var checked = (j && j.checked) || {};
        if (i === S.me) checked = applyOps(Object.assign({}, checked), S.pending);
        S.prog[i] = checked;
        S.updated[i] = j && j.updated || null;
      }
      S.online = true; S.lastSync = new Date();
      persist(); if (!(S.view === "ayar" && S.open === "names")) render();
      if (S.pending.length) scheduleSave(200);
      setSync();
    } catch (e) {
      S.online = false; setSync(e.message || "Eşitlenemedi");
      if (!silent && e.status !== 0) toast(e.message);
    }
  }
  function applyOps(checked, ops) {
    ops.forEach(function (o) { if (o.v) checked[o.id] = 1; else delete checked[o.id]; });
    return checked;
  }
  var saveTimer = null, saving = false;
  function scheduleSave(ms) { clearTimeout(saveTimer); saveTimer = setTimeout(saveMine, ms == null ? 1200 : ms); }
  async function saveMine() {
    if (S.me == null || !S.token || !S.pending.length) return;
    if (saving) { scheduleSave(800); return; }
    saving = true; setSync("Kaydediliyor…");
    var ops = S.pending.slice();
    try {
      for (var attempt = 0; attempt < 3; attempt++) {
        var cur = await getJson(P(S.me));
        var checked = applyOps(Object.assign({}, (cur.json && cur.json.checked) || {}), ops);
        var now = new Date().toISOString();
        var obj = { name: S.people[S.me], checked: sortObj(checked), updated: now };
        try {
          await putJson(P(S.me), obj, cur.sha, S.people[S.me] + ": " + describe(ops));
          S.pending = S.pending.slice(ops.length);
          S.prog[S.me] = applyOps(Object.assign({}, checked), S.pending);
          S.updated[S.me] = now; S.online = true; S.lastSync = new Date();
          persist(); setSync(); render();
          break;
        } catch (e) {
          if (e.status !== 409 || attempt === 2) throw e;
        }
      }
    } catch (e) {
      S.online = false; setSync(e.status === 0 ? "Çevrimdışı: işaretler telefonda bekliyor" : e.message);
      if (e.status !== 0) toast(e.message);
      setTimeout(function () { if (S.pending.length) scheduleSave(0); }, 30000);
    } finally { saving = false; }
    if (S.pending.length) scheduleSave(500);
  }
  function sortObj(o) { var r = {}; Object.keys(o).sort().forEach(function (k) { r[k] = o[k]; }); return r; }
  function describe(ops) {
    var last = ops[ops.length - 1];
    return ops.length === 1 ? (last.v ? "işaretledi " : "kaldırdı ") + last.id : ops.length + " değişiklik";
  }

  function toggle(k) {
    if (S.me == null) return;
    var mine = S.prog[S.me] || (S.prog[S.me] = {});
    var v = !mine[k];
    if (v) mine[k] = 1; else delete mine[k];
    S.pending.push({ id: k, v: v ? 1 : 0 });
    persist(); render(); scheduleSave();
    if (navigator.vibrate) try { navigator.vibrate(12); } catch (e) {}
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
        var k = key(day, t), ok = !!c[k];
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
    if (!S.token || S.me == null || !C) {
      if (S.token && S.me != null && S.content) { buildCalendar(S.content); }
      else { show("kurulum"); if (S.token && S.me != null) $("#v-kurulum").innerHTML = '<div class="welcome"><div class="help">Yükleniyor…</div></div>'; else renderSetup(); return; }
    }
    ({ bugun: renderToday, takvim: renderCal, grup: renderGroup, ayar: renderSettings })[S.view]();
    show(S.view);
  }
  function show(v) {
    document.querySelectorAll(".view").forEach(function (el) { el.hidden = el.id !== "v-" + v; });
    $("#tabs").hidden = v === "kurulum";
    $("#hd").hidden = v === "kurulum";
    document.querySelectorAll("#tabs button").forEach(function (b) { b.classList.toggle("on", b.dataset.v === v); });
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
    var big = day.id === tIso ? esc(day.hijri) : esc(day.hijri);
    header("Merhaba, " + esc(S.people[S.me]), big, (day.id === tIso ? "Bugün, " : "") + day.d.getDate() + " " + AYLAR[day.d.getMonth()] + " " + GUNLER[day.wd] + ' <span style="opacity:.4">·</span> ' + syncLine());

    if (ti < 0) h += '<div class="note">⏳ ' + esc(fill(C.beforeText, Math.ceil((DAYS[0].d - new Date()) / 86400000))) + "</div>";

    // Gösterge: içinde bulunulan ayın bugüne kadarki ilerlemesi
    var st = stats(S.me, tIso), m = day.m, mp = periodStats(S.me, m.key, tIso);
    var rankList = S.people.map(function (_, i) { return { i: i, p: periodStats(i, "all", tIso).p }; }).sort(function (a, b) { return b.p - a.p; });
    var myRank = rankList.findIndex(function (x) { return x.i === S.me; }) + 1;
    var dn = dayDone(S.me, day);
    h += '<div class="card"><div class="ch"><div><h2>' + esc(m.ay) + ' ilerlemesi</h2><div class="s">Bugüne kadarki görevler</div></div><span class="r">' + mp.d + " / " + mp.t + "</span></div>";
    h += '<div class="gauge">' + gaugeSvg(mp.p) + '<div class="mid"><div class="e">' + esc(m.emoji) + "</div><b>%" + mp.p + "</b><span>tamamlandı</span></div></div>";
    h += '<div class="trio"><div><span class="e">✅</span><span><small>Bugün</small><b>' + dn + "/" + day.tasks.length + '</b></span></div><div><span class="e">🔥</span><span><small>Seri</small><b>' + st.streak + ' gün</b></span></div><div><span class="e">🏅</span><span><small>Grupta</small><b>' + myRank + ". sıra</b></span></div></div>";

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
        var k2 = key(day, t), on = !!mine[k2], L = T(t), cls2 = on ? " on" : (firstOpen ? " next" : "");
        if (!on) firstOpen = false;
        h += '<button class="act' + cls2 + '" data-k="' + k2 + '" aria-pressed="' + on + '"><span class="ic">' + esc(L[2] || "•") + '</span><span class="nm">' + esc(L[0]) + '</span><span class="tg">' + esc(L[1]) + '</span><span class="st">' + (cls2 === " next" ? HOUR : CHECK) + "</span></button>";
      });
    } else h += '<div class="rest">' + esc(day.m.emoji + " " + (C.restText || "")) + "</div>";
    h += "</div>";
    if (day.id !== tIso && ti >= 0 && ti < DAYS.length) h += '<button class="back" data-nav="today">Bugüne dön</button>';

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
      if (!m.kind.rest) {
        h += '<div class="mrow hd2"><div></div>';
        COLS.forEach(function (col) { var hd = m.kind.heads && m.kind.heads[col.key] != null ? m.kind.heads[col.key] : col.head; h += "<div>" + hd + "</div>"; });
        h += "</div>";
      }
      DAYS.filter(function (d) { return d.m === m; }).forEach(function (day) {
        h += '<div class="mrow' + (day.id === tIso ? " today" : "") + '" id="d-' + day.id + '"><div class="dt">' + day.d.getDate() + " " + AYLAR[day.d.getMonth()] + "<i>" + GUNLER[day.wd] + " · " + esc(day.hijri) + "</i>" + (day.note ? "<em>✦ " + esc(day.note) + "</em>" : "") + "</div>";
        COLS.forEach(function (colDef) {
          var col = colDef.key, t = null;
          day.tasks.forEach(function (x) { if (x === col || (C.alias && C.alias[x] === col)) t = x; });
          if (!t) { h += m.kind.rest ? "<div></div>" : '<div class="na"></div>'; return; }
          var k = key(day, t), on = !!c[k];
          h += '<button class="cb' + (on ? " on" : "") + '" data-k="' + k + '"' + (editable ? "" : " disabled") + ' aria-label="' + fmtDate(day) + " " + esc(T(t)[0]) + '" aria-pressed="' + on + '"><span>' + CHECK + "</span></button>";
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
      day.tasks.forEach(function (x) { t++; if (c[key(day, x)]) d++; });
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
    h += '<div class="card"><div class="ch"><div><h2>Sıralama</h2><div class="s">' + (started ? "Harika gidiyorsun, " + mine + ". sıradasın" : "Bu dönem henüz başlamadı") + "</div></div></div>";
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
    var h = '<button class="li" data-open="me">' + tile(S.me) + '<span class="lt">Ben kimim</span><span class="lv">' + esc(S.people[S.me]) + "</span>" + CHEV + "</button>";
    if (o === "me") {
      h += '<div class="panel"><label class="f">Bu telefonda işaretleyen kişi</label><div class="pick">';
      S.people.forEach(function (nm, i) { h += '<button data-me="' + i + '" class="' + (i === S.me ? "on" : "") + '">' + tile(i) + esc(nm) + "</button>"; });
      h += "</div></div>";
    }
    h += '<button class="li" data-open="names"><span class="lt">Kişiler</span><span class="lv">' + S.people.map(esc).join(", ") + "</span>" + CHEV + "</button>";
    if (o === "names") {
      h += '<div class="panel">';
      S.people.forEach(function (nm, i) { h += '<label class="f">Kişi ' + (i + 1) + '</label><input class="in" maxlength="24" data-name="' + i + '" value="' + esc(nm) + '">'; });
      h += '<button class="btn" data-act="names">Adları kaydet</button></div>';
    }
    h += '<button class="li" data-act="sync"><span class="lt">Şimdi eşitle</span><span class="lv">' + (S.lastSync ? rel(S.lastSync.toISOString()) : "henüz yok") + (S.pending.length ? " · " + S.pending.length + " bekliyor" : "") + "</span>" + CHEV + "</button>";
    h += '<button class="li" data-open="home"><span class="lt">Ana ekrana ekle</span><span class="lv">Nasıl?</span>' + CHEV + "</button>";
    if (o === "home") h += '<div class="panel help" style="padding-top:16px">iPhone: Safari\'de Paylaş düğmesi › Ana Ekrana Ekle.<br>Android: Chrome menüsü (⋮) › Ana ekrana ekle.</div>';
    h += '<button class="li" data-open="out"><span class="lt">Erişim anahtarı</span><span class="lv">Kayıtlı</span>' + CHEV + "</button>";
    if (o === "out") h += '<div class="panel"><div class="help" style="padding-top:12px">Anahtarı silersen bu telefondaki işaretler ve ayarlar da silinir. Gönderilmiş işaretler depoda kalır.</div><button class="btn sec" data-act="logout">Anahtarı bu telefondan sil</button></div>';
    $("#v-ayar").innerHTML = h;
  }

  var setupState = { token: "", step: 1, err: "", busy: false, pick: null };
  function renderSetup() {
    var st = setupState, h = '<div class="welcome">';
    if (st.step === 1) {
      h += '<small>Hoş geldin,</small><h1>Birlikte takip edelim</h1><div class="help">Devam etmek için sana gönderilen erişim anahtarını gir. Bir kez girmen yeterli, sadece bu telefonda saklanır.</div></div>';
      h += '<div class="card pad"><label class="f" style="margin-top:0">Erişim anahtarı</label><input class="in" id="tok" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…" value="' + esc(st.token) + '">';
      if (st.err) h += '<div class="err">' + esc(st.err) + "</div>";
      h += '<button class="btn" data-act="tok"' + (st.busy ? " disabled" : "") + ">" + (st.busy ? "Kontrol ediliyor…" : "Devam") + "</button></div>";
    } else {
      h += '<small>Son adım,</small><h1>Sen kimsin?</h1><div class="help">' + esc(C && C.intro || "") + "</div></div>";
      h += '<div class="card pad"><div class="pick">';
      S.people.forEach(function (nm, i) { h += '<button data-pick="' + i + '" class="' + (st.pick === i ? "on" : "") + '">' + tile(i) + esc(nm) + "</button>"; });
      h += '</div><button class="btn" data-act="start"' + (st.pick == null ? " disabled" : "") + ">Başla</button></div>";
    }
    $("#v-kurulum").innerHTML = h;
  }

  // ---------- Olaylar ----------
  document.addEventListener("click", async function (ev) {
    var b = ev.target.closest("button"); if (!b) return;
    if (b.dataset.v) { S.view = b.dataset.v; S.open = ""; render(); window.scrollTo(0, 0); if (S.view === "takvim") jumpToday(); if (S.view === "grup") pullAll(true); return; }
    if (b.dataset.k && !b.disabled) { toggle(b.dataset.k); return; }
    if (b.dataset.day != null) { S.dayIdx = Number(b.dataset.day); render(); return; }
    if (b.dataset.nav === "today") { S.dayIdx = null; render(); return; }
    if (b.dataset.nav) { S.dayIdx = Math.max(0, Math.min(DAYS.length - 1, S.dayIdx + Number(b.dataset.nav))); render(); return; }
    if (b.dataset.who != null) { S.calWho = Number(b.dataset.who); render(); return; }
    if (b.dataset.period) { S.period = b.dataset.period; render(); return; }
    if (b.dataset.open) { S.open = S.open === b.dataset.open ? "" : b.dataset.open; render(); return; }
    if (b.dataset.me != null) { S.me = Number(b.dataset.me); S.pending = []; S.open = ""; lsSet("uc_me", S.me); persist(); toast(S.people[S.me] + " olarak işaretliyorsun"); render(); pullAll(); return; }
    if (b.dataset.pick != null) { setupState.pick = Number(b.dataset.pick); renderSetup(); return; }
    var act = b.dataset.act;
    if (act === "tok") {
      var tok = ($("#tok").value || "").trim();
      setupState.token = tok; setupState.err = "";
      if (!tok) { setupState.err = "Anahtarı yapıştır."; renderSetup(); return; }
      setupState.busy = true; renderSetup();
      try {
        await loadContent(tok);
        var pj = await getJson(PEOPLE(), tok);
        S.token = tok;
        if (pj.json && Array.isArray(pj.json.people)) S.people = pj.json.people.slice(0, 4);
        else await putJson(PEOPLE(), { people: S.people }, null, "Kişi listesi oluşturuldu");
        lsSet("uc_token", tok); persist();
        setupState.step = 2;
      } catch (e) { setupState.err = e.message; }
      setupState.busy = false; renderSetup(); return;
    }
    if (act === "start") { S.me = setupState.pick; lsSet("uc_me", S.me); S.view = "bugun"; render(); pullAll(); return; }
    if (act === "sync") { await saveMine(); await pullAll(); toast("Güncellendi"); return; }
    if (act === "logout") { try { ["uc_token", "uc_me", "uc_content", "uc_images", "uc_people", "uc_prog", "uc_upd", "uc_pending"].forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {} location.reload(); return; }
    if (act === "names") {
      var names = [0, 1, 2, 3].map(function (i) { var v = ($('[data-name="' + i + '"]').value || "").trim(); return v || ("Kişi " + (i + 1)); });
      b.disabled = true;
      try {
        for (var a = 0; a < 3; a++) {
          var cur = await getJson(PEOPLE());
          try { await putJson(PEOPLE(), { people: names }, cur.sha, "Kişi adları güncellendi"); break; }
          catch (e) { if (e.status !== 409 || a === 2) throw e; }
        }
        S.people = names; S.open = ""; persist(); toast("Adlar kaydedildi"); render();
      } catch (e) { toast(e.message); b.disabled = false; }
    }
  });
  function jumpToday() {
    var el = document.getElementById("d-" + todayIso());
    if (el) setTimeout(function () { el.scrollIntoView({ block: "center" }); }, 30);
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) pullAll(true); });
  window.addEventListener("online", function () { if (S.pending.length) scheduleSave(0); pullAll(true); });
  setInterval(function () { if (!document.hidden && S.token && S.me != null) pullAll(true); }, 60000);

  render();
  if (S.token && S.me != null) pullAll(true);
})();
