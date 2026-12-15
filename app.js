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
    var el = document.getElementById("hs"); if (el) el.innerHTML = syncLine();
  }
  function syncLine() {
    var cls = S.online === false ? "off" : (S.pending.length || syncMsg ? "wait" : "");
    var txt = syncMsg || (S.pending.length ? S.pending.length + " işaret gönderilecek" : (S.lastSync ? "Eşitlendi" : "Bağlanıyor…"));
    return '<i class="dot ' + cls + '"></i>' + esc(txt);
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
  var AVC = ["#cdeedb", "#ffd6e3", "#ffe3b3", "#e2d8ff"];
  var WDS = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
  var CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  var CHEV = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
  function ini(nm) { return esc(String(nm || "?").trim().charAt(0).toLocaleUpperCase("tr")); }
  function av(i, extra) { return '<span class="av"' + (extra || "") + ' style="background:' + AVC[i % 4] + '">' + ini(S.people[i]) + "</span>"; }
  function dayDone(i, day) { var c = S.prog[i] || {}; return day.tasks.filter(function (t) { return c[key(day, t)]; }).length; }

  function render() {
    if (!S.token || S.me == null || !C) {
      if (S.token && S.me != null && S.content) { buildCalendar(S.content); }
      else { show("kurulum"); if (S.token && S.me != null) $("#v-kurulum").innerHTML = '<div class="welcome"><div class="sub">Yükleniyor…</div></div>'; else renderSetup(); return; }
    }
    renderHeader();
    ({ bugun: renderToday, takvim: renderCal, grup: renderGroup, ayar: renderSettings })[S.view]();
    show(S.view);
  }
  function show(v) {
    document.querySelectorAll(".view").forEach(function (el) { el.hidden = el.id !== "v-" + v; });
    $("#tabs").hidden = v === "kurulum";
    $("#hd").hidden = v === "kurulum";
    document.querySelectorAll("#tabs button").forEach(function (b) { b.classList.toggle("on", b.dataset.v === v); });
  }
  function renderHeader() {
    var d = new Date(), btn = S.view === "bugun"
      ? '<button class="ib" data-nav="today" aria-label="Bugüne git"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/></svg></button>'
      : '<button class="ib" data-act="sync" aria-label="Yenile"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.6-4.5M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5M20 20v-4h-4"/></svg></button>';
    $("#hd").innerHTML = av(S.me) + '<div class="hx"><div class="hi">Merhaba, ' + esc(S.people[S.me]) + '</div><div class="hs" id="hs">' + syncLine() + "</div></div>" + btn;
  }

  function renderToday() {
    var tIso = todayIso(), ti = dayIndexFor(tIso);
    if (S.dayIdx == null) S.dayIdx = Math.max(0, Math.min(DAYS.length - 1, ti));
    var day = DAYS[S.dayIdx], mine = S.prog[S.me] || {}, h = "";
    if (ti < 0) h += '<div class="note"><b>⏳</b>' + esc(fill(C.beforeText, Math.ceil((DAYS[0].d - new Date()) / 86400000))) + "</div>";
    else if (ti >= DAYS.length) h += '<div class="note"><b>🎉</b>' + esc(C.afterText || "") + "</div>";

    var fullIdx = S.people.map(function (_, i) { return i; }).filter(function (i) { return day.tasks.length && dayDone(i, day) === day.tasks.length; });
    h += '<div class="card hero"><div class="ht"><h2>' + esc(day.hijri) + '</h2><div class="hm">' + (day.id === tIso ? "Bugün, " : "") + day.d.getDate() + " " + AYLAR[day.d.getMonth()] + " " + GUNLER[day.wd] + "</div>";
    if (day.tasks.length) {
      h += '<div class="stack">';
      if (fullIdx.length) fullIdx.forEach(function (i) { h += av(i); }); else h += '<span class="sub" style="font-size:12px">Henüz tamamlayan yok</span>';
      if (fullIdx.length) h += '<span class="more">' + fullIdx.length + "/" + S.people.length + " tamamladı</span>";
      h += "</div>";
    }
    h += '</div><div class="em" aria-hidden="true">' + esc(day.note ? "✨" : day.m.emoji) + "</div></div>";
    if (day.note) h += '<div class="note"><b>✦</b>' + esc(day.note) + "</div>";

    h += '<div class="week" id="week">';
    DAYS.forEach(function (dd, i) {
      var n = dayDone(S.me, dd), cls = (i === S.dayIdx ? " on" : "") + (dd.id === tIso ? " today" : "") + (dd.tasks.length && n === dd.tasks.length ? " full" : (n ? " part" : ""));
      var inner = cls.indexOf(" full") >= 0 && i !== S.dayIdx ? CHECK : dd.d.getDate();
      h += '<button class="wd' + cls + '" data-day="' + i + '" aria-label="' + fmtDate(dd) + '"><span class="l">' + WDS[dd.wd] + '</span><span class="p"><span class="c">' + inner + '</span><span class="m">' + esc(dd.hijri.split(" ").pop()) + "</span></span></button>";
    });
    h += "</div>";

    if (day.tasks.length) {
      var dn = dayDone(S.me, day);
      h += '<div class="sec"><h3>Görevler (' + day.tasks.length + ')</h3><span>' + (dn === day.tasks.length ? "Hepsi tamam ✓" : dn + " / " + day.tasks.length + " tamam") + "</span></div>";
      day.tasks.forEach(function (t) {
        var k = key(day, t), on = !!mine[k], L = T(t);
        h += '<button class="task' + (on ? " on" : "") + '" data-k="' + k + '" aria-pressed="' + on + '"><span class="ic">' + esc(L[2] || "•") + '</span><span class="tx"><span class="s">' + esc(L[1]) + '</span><span class="t">' + esc(L[0]) + '</span></span><span class="ring">' + CHECK + "</span></button>";
      });
    } else {
      h += '<div class="rest"><b>' + esc(day.m.emoji) + "</b>" + esc(C.restText || "Bu gün için görev yok.") + "</div>";
    }
    if (day.id !== tIso && ti >= 0 && ti < DAYS.length) h += '<div class="dnav"><button data-nav="today">Bugüne dön</button></div>';

    if (day.tasks.length) {
      h += '<div class="sec"><h3>Grupta ' + (day.id === tIso ? "bugün" : "bu gün") + "</h3></div><div class=\"card\" style=\"padding:10px 18px\">";
      S.people.forEach(function (nm, i) {
        var c = S.prog[i] || {};
        h += '<div class="who">' + av(i) + '<div class="nm">' + esc(nm) + (i === S.me ? '<span class="me">sen</span>' : "") + '</div><div class="mini">';
        day.tasks.forEach(function (t) { h += "<i" + (c[key(day, t)] ? ' class="on"' : "") + "></i>"; });
        h += "</div></div>";
      });
      h += "</div>";
    }
    $("#v-bugun").innerHTML = h;
    var sel = document.querySelector(".wd.on"), wk = $("#week");
    if (sel && wk) wk.scrollLeft = sel.offsetLeft - wk.clientWidth / 2 + sel.clientWidth / 2;
  }

  function renderCal() {
    var who = S.calWho == null ? S.me : S.calWho, c = S.prog[who] || {}, tIso = todayIso(), editable = who === S.me;
    var h = '<div class="ptitle"><small>Takvim</small><h1>' + esc(C.pageTitle || "") + '</h1></div><div class="chips">';
    S.people.forEach(function (nm, i) { h += '<button class="chip' + (i === who ? " on" : "") + '" data-who="' + i + '">' + esc(nm) + (i === S.me ? " (sen)" : "") + "</button>"; });
    h += "</div>" + (editable ? "" : '<div class="sub" style="margin:0 4px 4px">' + esc(S.people[who]) + "'in takvimini görüyorsun. Buradan işaret değiştirilemez.</div>");
    var per = stats(who, "9999").per;
    MONTHS.forEach(function (m) {
      var st = per[m.key];
      h += '<div class="mh"><b>' + esc(m.emoji) + " " + esc(m.title) + "</b><span>" + (st ? st.d + " / " + st.t : "") + "</span></div>";
      if (!m.kind.rest) {
        h += '<div class="colh"><div>Tarih</div>';
        COLS.forEach(function (col) { var hd = m.kind.heads && m.kind.heads[col.key] != null ? m.kind.heads[col.key] : col.head; h += "<div>" + hd + "</div>"; });
        h += "</div>";
      }
      h += '<div class="rows">';
      DAYS.filter(function (d) { return d.m === m; }).forEach(function (day) {
        h += '<div class="row' + (day.id === tIso ? " today" : "") + '" id="d-' + day.id + '"><div class="dt">' + day.d.getDate() + " " + AYLAR[day.d.getMonth()] + "<i>" + GUNLER[day.wd] + " · " + esc(day.hijri) + "</i>" + (day.note ? "<em>✦ " + esc(day.note) + "</em>" : "") + "</div>";
        COLS.forEach(function (colDef) {
          var col = colDef.key, t = null;
          day.tasks.forEach(function (x) { if (x === col || (C.alias && C.alias[x] === col)) t = x; });
          if (!t) { h += m.kind.rest ? "<div></div>" : '<div class="na"></div>'; return; }
          var k = key(day, t), on = !!c[k];
          h += '<button class="cb" data-k="' + k + '"' + (editable ? "" : " disabled") + ' aria-label="' + fmtDate(day) + " " + esc(T(t)[0]) + '" aria-pressed="' + on + '"><span class="ring' + (on ? " on" : "") + '">' + CHECK + "</span></button>";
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
    var h = '<div class="ptitle"><small>İstatistik</small><h1>' + esc(C.groupTitle || "Grup") + '</h1></div><div class="chips"><button class="chip' + (mk === "all" ? " on" : "") + '" data-period="all">Tümü</button>';
    MONTHS.filter(function (m) { return m.bar; }).forEach(function (m) { h += '<button class="chip' + (mk === m.key ? " on" : "") + '" data-period="' + m.key + '">' + esc(m.ay) + "</button>"; });
    h += "</div>";
    var ps = S.people.map(function (_, i) { return periodStats(i, mk, tIso); });
    var avg = Math.round(ps.reduce(function (a, x) { return a + x.p; }, 0) / ps.length);
    var md = DAYS.filter(function (d) { return mk === "all" || d.m.key === mk; });
    var range = md.length ? md[0].d.getDate() + " " + AYLAR[md[0].d.getMonth()] + " – " + md[md.length - 1].d.getDate() + " " + AYLAR[md[md.length - 1].d.getMonth()] : "";
    var started = ps.some(function (x) { return x.t; });
    h += '<div class="avg"><div><div class="k">Ortalama tamamlama</div><div class="v">%' + avg + '</div><div class="r">' + range + "</div></div></div>";
    if (!started) h += '<div class="sub" style="margin:6px 4px">Bu dönem henüz başlamadı.</div>';
    h += '<div class="bars">';
    ps.forEach(function (x, i) {
      h += '<div class="bcol' + (i === S.me ? " me" : "") + '"><div class="bfill" style="height:max(118px,' + x.p + '%)"><span class="pc">%' + x.p + "</span>" + av(i) + "</div></div>";
    });
    h += "</div>";
    var tday = DAYS[dayIndexFor(tIso)];
    S.people.forEach(function (nm, i) {
      var st = stats(i, tIso), x = ps[i];
      h += '<div class="prow">' + av(i) + '<div class="nm">' + esc(nm) + "<small>" + rel(S.updated[i]) + '</small></div><div class="bar"><i style="width:' + x.p + '%"></i></div><div class="v">%' + x.p + "</div></div>";
      var tags = "";
      if (tday && tday.tasks.length) tday.tasks.forEach(function (t) { var ok = (S.prog[i] || {})[key(tday, t)]; tags += '<span class="tag' + (ok ? " on" : "") + '">' + (ok ? "✓ " : "") + esc(T(t)[0]) + "</span>"; });
      if (st.streak > 1) tags += '<span class="tag on">🔥 ' + st.streak + " gün seri</span>";
      if (tags) h += '<div class="tags">' + tags + "</div>";
    });
    $("#v-grup").innerHTML = h;
  }

  function renderSettings() {
    var o = S.open || "";
    var h = '<div class="ptitle"><h1>Ayarlar</h1></div><div class="sh">Profil</div>';
    h += '<button class="li" data-open="me">' + av(S.me, ' style="width:46px;height:46px"') + '<span class="lt">' + esc(S.people[S.me]) + "<small>Bu telefonda bu kişi olarak işaretliyorsun</small></span>" + CHEV + "</button>";
    if (o === "me") {
      h += '<div class="panel"><label class="f">Ben kimim</label><div class="pick">';
      S.people.forEach(function (nm, i) { h += '<button data-me="' + i + '" class="' + (i === S.me ? "on" : "") + '">' + av(i) + esc(nm) + "</button>"; });
      h += "</div></div>";
    }
    h += '<button class="li" data-open="names"><span class="lic b"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6"/></svg></span><span class="lt">Kişiler<small>' + S.people.map(esc).join(", ") + "</small></span>" + CHEV + "</button>";
    if (o === "names") {
      h += '<div class="panel">';
      S.people.forEach(function (nm, i) { h += '<label class="f">Kişi ' + (i + 1) + '</label><input class="in" maxlength="24" data-name="' + i + '" value="' + esc(nm) + '">'; });
      h += '<button class="btn acc" data-act="names">Adları kaydet</button></div>';
    }
    h += '<div class="sh">Uygulama</div>';
    h += '<button class="li" data-act="sync"><span class="lic g"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.6-4.5M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5M20 20v-4h-4"/></svg></span><span class="lt">Şimdi eşitle<small>Son eşitleme: ' + (S.lastSync ? rel(S.lastSync.toISOString()) : "henüz yok") + (S.pending.length ? " · " + S.pending.length + " işaret bekliyor" : "") + "</small></span>" + CHEV + "</button>";
    h += '<button class="li" data-open="home"><span class="lic y"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M10.5 18.5h3"/></svg></span><span class="lt">Ana ekrana ekle<small>Uygulama gibi açılsın</small></span>' + CHEV + "</button>";
    if (o === "home") h += '<div class="panel help" style="padding-top:16px">iPhone: Safari\'de Paylaş düğmesi › Ana Ekrana Ekle.<br>Android: Chrome menüsü (⋮) › Ana ekrana ekle.</div>';
    h += '<button class="li" data-open="out"><span class="lic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="3"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg></span><span class="lt">Erişim anahtarı<small>Bu telefonda kayıtlı</small></span>' + CHEV + "</button>";
    if (o === "out") h += '<div class="panel"><div class="help" style="padding-top:12px">Anahtarı silersen bu telefondaki işaretler ve ayarlar da silinir. Gönderilmiş işaretler depoda kalır.</div><button class="btn sec" data-act="logout">Anahtarı bu telefondan sil</button></div>';
    $("#v-ayar").innerHTML = h;
  }

  var setupState = { token: "", step: 1, err: "", busy: false, pick: null };
  function renderSetup() {
    var st = setupState, h = '<div class="welcome"><div class="lg">' + CHECK + "</div>";
    if (st.step === 1) {
      h += '<h1>Hoş geldin</h1><div class="sub">Devam etmek için sana gönderilen erişim anahtarını gir. Bir kez girmen yeterli, sadece bu telefonda saklanır.</div></div>';
      h += '<div class="card"><label class="f" style="margin-top:0">Erişim anahtarı</label><input class="in" id="tok" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…" value="' + esc(st.token) + '">';
      if (st.err) h += '<div class="err">' + esc(st.err) + "</div>";
      h += '<button class="btn acc" data-act="tok"' + (st.busy ? " disabled" : "") + ">" + (st.busy ? "Kontrol ediliyor…" : "Devam") + "</button></div>";
    } else {
      h += '<h1>Sen kimsin?</h1><div class="sub">' + esc(C && C.intro || "") + "</div></div>";
      h += '<div class="card"><div class="pick">';
      S.people.forEach(function (nm, i) { h += '<button data-pick="' + i + '" class="' + (st.pick === i ? "on" : "") + '">' + av(i) + esc(nm) + "</button>"; });
      h += '</div><button class="btn acc" data-act="start"' + (st.pick == null ? " disabled" : "") + ">Başla</button></div>";
    }
    $("#v-kurulum").innerHTML = h;
  }

  // ---------- Olaylar ----------
  document.addEventListener("click", async function (ev) {
    var b = ev.target.closest("button"); if (!b) return;
    if (b.dataset.v) { S.view = b.dataset.v; S.open = ""; render(); window.scrollTo(0, 0); if (S.view === "takvim") jumpToday(); if (S.view === "grup") pullAll(true); return; }
    if (b.dataset.k && !b.disabled) { toggle(b.dataset.k); return; }
    if (b.dataset.day != null) { S.dayIdx = Number(b.dataset.day); var y = window.scrollY; render(); window.scrollTo(0, y); return; }
    if (b.dataset.nav === "today") { S.dayIdx = null; render(); return; }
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
