(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const LANGUAGE = { EN: "อังกฤษ", TH: "ไทย", JA: "ญี่ปุ่น", JP: "ญี่ปุ่น", KO: "เกาหลี", KR: "เกาหลี", FR: "ฝรั่งเศส", DE: "เยอรมัน", ES: "สเปน", IT: "อิตาลี", ZH: "จีน", CN: "จีน", RU: "รัสเซีย", HI: "ฮินดี", PT: "โปรตุเกส", DA: "เดนมาร์ก", NO: "นอร์เวย์", SV: "สวีเดน" };
  const TYPE_LABEL = { MOV: "ภาพยนตร์", DOC: "สารคดี", SER: "ซีรีส์", ETC: "อื่น ๆ", UNRESOLVED: "ยังไม่ยืนยัน" };
  const TYPE_SHORT = { MOV: "MOV", DOC: "DOC", SER: "SER", ETC: "ETC", UNRESOLVED: "?" };
  const TYPE_ORDER = ["MOV", "DOC", "SER", "ETC", "UNRESOLVED"];
  const SPECIAL = new Set(["OCA", "BTS", "BAN", "FGO", "FNO"]);
  const PALETTES = [
    ["#6b3d29", "#1a151b", "#f0b54d"], ["#284b57", "#11161c", "#82d4ca"],
    ["#63313e", "#1a1118", "#ef9573"], ["#4a422d", "#17140f", "#e8c36a"],
    ["#2e3f55", "#11141a", "#84b9df"], ["#5a382f", "#151112", "#ff9368"],
    ["#414532", "#131510", "#c8d58b"], ["#4e344e", "#171218", "#e29bd1"],
    ["#3d3b4d", "#121319", "#b2b6ea"], ["#54402f", "#16120f", "#f0a56e"],
    ["#2f4a43", "#101714", "#8dd8b6"], ["#57332a", "#171111", "#e7a178"],
  ];

  const state = {
    q: "", cat: new Set(), qualities: new Set(), type: "", library: "", audio: "", sub: "",
    yearFrom: "", yearTo: "", durationMin: "", durationMax: "", ratingMin: 0, sort: "rating_desc",
    page: 1, pageSize: 24, total: 0, items: [], selected: new Map(), filters: null, catLabels: {},
    detail: null, requestSeq: 0, loading: false, liveWorks: [], liveStats: null, liveLoaded: false,
  };
  let searchTimer = null;
  let filterTimer = null;
  let lastFocus = null;

  const rtf = new Intl.NumberFormat("en-US");
  const nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function cleanDisplay(v) { return String(v ?? "").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, ""); }
  function norm(v) { return cleanDisplay(v).normalize("NFKC").toLowerCase().trim(); }
  const _norm = norm;
  function fmtNum(n) { return n == null ? "—" : nf.format(n); }
  function fmtRating(v) { return v == null ? "—" : Number(v).toFixed(1); }
  function fmtSize(bytes) {
    if (bytes == null) return "—";
    if (bytes >= 1e12) return `${nf.format(bytes / 1e12)} TB`;
    return `${nf.format(bytes / 1e9)} GB`;
  }
  function fmtRuntime(sec) {
    if (!sec) return "—";
    const m = Math.round(sec / 60);
    if (m >= 60) return `${Math.floor(m / 60)} ชม. ${m % 60} น.`;
    return `${m} นาที`;
  }
  function fmtRuntimeLong(sec) {
    if (!sec) return "—";
    const s = Math.round(sec);
    return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s % 3600 / 60))}:${pad(s % 60)}`;
  }
  function pad(n) { return String(n).padStart(2, "0"); }
  function fmtDate(iso) {
    if (!iso) return "—";
    try { return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" }).format(new Date(iso)); }
    catch { return String(iso).slice(0, 10); }
  }
  function langName(code) { return LANGUAGE[code] ? `${code} · ${LANGUAGE[code]}` : code; }
  function titleOf(w) { return w.title_en || w.title_th || "ยังไม่ทราบชื่อเรื่อง"; }
  function hashNum(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function palette(w) { return PALETTES[hashNum(`${w.id}|${titleOf(w)}`) % PALETTES.length]; }
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 2200);
  }
  function debounce(fn, ms) { return (...args) => { clearTimeout(fn._t); fn._t = setTimeout(() => fn(...args), ms); }; }
  const CAT_ORDER = ["ACT","ADV","ANI","BAN","BIO","BTS","COM","CRI","DAN","DIS","DOC","DRA","ERO","FAM","FAN","FGO","FNO","HIS","HOR","MON","MUS","MYS","OCA","RAC","ROM","SCI","SPO","SUP","THR","UNS","WAR","WES"];

  function prepareLiveData(raw) {
    state.liveStats = raw.stats;
    state.liveWorks = raw.works || [];
    for (const w of state.liveWorks) {
      for (const f of w.files || []) {
        f.all_audio_langs = [...new Set([...(f.audio_langs || []), ...(f.claimed_audio_langs || [])])].sort();
        f.all_sub_langs = [...new Set([...(f.sub_langs || []), ...(f.claimed_sub_langs || [])])].sort();
      }
      w.best_file = (w.files || [])[0] || w.best_file || null;
      const parts = [w.title_en, w.original_title, w.title_th, w.imdb_id, w.year];
      for (const f of w.files || []) parts.push(f.original_filename, f.current_filename, f.library_code);
      w._search = _norm(parts.filter(Boolean).join(" "));
    }
  }

  function localStats() {
    return state.liveStats;
  }

  function localFilters() {
    const catCounts = {}, catNames = {}, libCounts = {}, qualCounts = {}, audioCounts = {}, subCounts = {}, typeCounts = {};
    const years = [];
    for (const w of state.liveWorks) {
      if (!w.files || !w.files.length) continue;
      typeCounts[w.content_type || "UNRESOLVED"] = (typeCounts[w.content_type || "UNRESOLVED"] || 0) + 1;
      for (const c of w.categories || []) catNames[c.code] = c.label || c.code;
      for (const code of w.category_codes || []) catCounts[code] = (catCounts[code] || 0) + 1;
      if (w.year) years.push(w.year);
      for (const f of w.files) {
        if (f.library_code) libCounts[f.library_code] = (libCounts[f.library_code] || 0) + 1;
        if (f.resolution) qualCounts[f.resolution] = (qualCounts[f.resolution] || 0) + 1;
        for (const x of f.all_audio_langs || []) audioCounts[x] = (audioCounts[x] || 0) + 1;
        for (const x of f.all_sub_langs || []) subCounts[x] = (subCounts[x] || 0) + 1;
      }
    }
    const sortedQual = (x, y) => (parseInt(y[0]) || 0) - (parseInt(x[0]) || 0) || x[0].localeCompare(y[0]);
    return {
      categories: CAT_ORDER.map((code) => ({ code, label: catNames[code] || code, count: catCounts[code] || 0 })),
      libraries: Object.entries(libCounts).sort((a, b) => a[0].localeCompare(b[0])).map(([code, count]) => ({ code, count })),
      qualities: Object.entries(qualCounts).sort(sortedQual).map(([code, count]) => ({ code, count })),
      audio: Object.entries(audioCounts).sort((a, b) => a[0].localeCompare(b[0])).map(([code, count]) => ({ code, count })),
      subs: Object.entries(subCounts).sort((a, b) => a[0].localeCompare(b[0])).map(([code, count]) => ({ code, count })),
      types: Object.entries(typeCounts).sort((a, b) => a[0].localeCompare(b[0])).map(([code, count]) => ({ code, count })),
      year_min: years.length ? Math.min(...years) : null, year_max: years.length ? Math.max(...years) : null,
    };
  }

  function localSort(w) {
    switch (state.sort) {
      case "year_desc": return [-(w.year || 0)];
      case "year_asc": return [w.year == null, w.year || 3999];
      case "runtime_asc": return [w.runtime_seconds == null, w.runtime_seconds || 9e12];
      case "runtime_desc": return [-(w.runtime_seconds || 0)];
      case "title_asc": return [_norm(w.title_en || w.title_th || "")];
      case "size_desc": return [-(w.total_size || (w.files || []).reduce((a, f) => a + (f.size_bytes || 0), 0))];
      default: return [w.imdb_rating == null, -(w.imdb_rating || 0), -(w.imdb_votes || 0)];
    }
  }

  function localWorks(params) {
    const q = (params.get("q") || "").trim();
    const qs = q.split(/\s+/).filter(Boolean).map(_norm);
    const cats = (params.get("cat") || "").split(",").filter(Boolean);
    const types = (params.get("type") || "").split(",").filter(Boolean);
    const libs = new Set((params.get("library") || "").split(",").filter(Boolean));
    const quals = new Set((params.get("quality") || "").split(",").filter(Boolean));
    const auds = new Set((params.get("audio") || "").split(",").filter(Boolean));
    const subs = new Set((params.get("sub") || "").split(",").filter(Boolean));
    const y1 = params.get("year_from") ? Number(params.get("year_from")) : null;
    const y2 = params.get("year_to") ? Number(params.get("year_to")) : null;
    const r1 = params.get("rating_min") ? Number(params.get("rating_min")) : null;
    const d1 = params.get("duration_min") ? Number(params.get("duration_min")) : null;
    const d2 = params.get("duration_max") ? Number(params.get("duration_max")) : null;
    state.sort = params.get("sort") || "rating_desc";
    const page = Math.max(1, Number(params.get("page") || 1));
    const pageSize = Math.min(60, Math.max(1, Number(params.get("page_size") || 24)));
    const out = [];
    for (const w of state.liveWorks) {
      const files = w.files || [];
      if (!files.length) continue;
      if (qs.length && !qs.every((t) => (w._search || "").includes(t))) continue;
      if (types.length && !types.includes(w.content_type)) continue;
      if (cats.length && !cats.every((c) => (w.category_codes || []).includes(c))) continue;
      if (y1 != null && !isNaN(y1) && (w.year || 0) < y1) continue;
      if (y2 != null && !isNaN(y2) && (w.year || 9999) > y2) continue;
      if (r1 != null && !isNaN(r1) && (w.imdb_rating == null || w.imdb_rating < r1)) continue;
      const rt = w.runtime_seconds || 0;
      if (d1 != null && !isNaN(d1) && rt < d1 * 60) continue;
      if (d2 != null && !isNaN(d2) && rt > d2 * 60) continue;
      if (libs.size && !files.some((f) => libs.has(f.library_code))) continue;
      if (quals.size && !files.some((f) => quals.has(f.resolution))) continue;
      if (auds.size && !files.some((f) => (f.all_audio_langs || []).some((x) => auds.has(x)))) continue;
      if (subs.size && !files.some((f) => (f.all_sub_langs || []).some((x) => subs.has(x)))) continue;
      out.push(w);
    }
    out.sort((a, b) => {
      const ka = localSort(a), kb = localSort(b);
      for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
        if (ka[i] === kb[i]) continue;
        if (ka[i] == null) return 1;
        if (kb[i] == null) return -1;
        return ka[i] < kb[i] ? -1 : 1;
      }
      return 0;
    });
    const total = out.length;
    const rows = out.slice((page - 1) * pageSize, page * pageSize);
    return { total, page, page_size: pageSize, items: rows, query: { q } };
  }

  async function api(path) {
    if (path === "/api/stats") return localStats();
    if (path === "/api/filters") return localFilters();
    if (path.startsWith("/api/works?")) return localWorks(new URLSearchParams(path.split("?")[1]));
    const m = path.match(/^\/api\/works\/(\d+)$/);
    if (m) {
      const w = state.liveWorks.find((x) => x.id === Number(m[1]));
      if (!w) throw new Error("not found");
      return w;
    }
    throw new Error("unknown endpoint");
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast("คัดลอกพาธแล้ว"); }
    catch {
      const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); toast("คัดลอกพาธแล้ว"); } catch { toast("คัดลอกไม่สำเร็จ"); }
      ta.remove();
    }
  }
  const icons = {
    eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.4-6.2 9.5-6.2S21.5 12 21.5 12s-3.4 6.2-9.5 6.2S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.7"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg>',
    pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s6.5-6.2 6.5-11.4A6.5 6.5 0 0 0 5.5 9.6C5.5 14.8 12 21 12 21Z"/><circle cx="12" cy="9.7" r="2.1"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="12" rx="1.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-8A1.5 1.5 0 0 0 5 5.5v10A1.5 1.5 0 0 0 6.5 17H8"/></svg>',
  };
  function posterTitleClass(title) { const n = (title || "").length; return n > 32 ? "very-long" : n > 20 ? "long" : ""; }
  function posterInner(w, style) {
    const [p1, p2, accent] = palette(w);
    const b = w.best_file || {};
    const title = titleOf(w);
    const score = w.imdb_rating != null ? `<span class="poster-score">${fmtRating(w.imdb_rating)}</span>` : `<span class="poster-score empty">—</span>`;
    const quality = b.resolution || (w.runtime_minutes ? `${Math.round(w.runtime_minutes)}m` : "MOV");
    return `<div class="poster" style="--p1:${p1};--p2:${p2};--p-accent:${accent}" data-detail="${w.id}" role="button" tabindex="0" aria-label="ดูรายละเอียด ${esc(title)}">
      <div class="poster-top"><span class="poster-code">${esc(TYPE_SHORT[w.content_type] || "MOV")} · ${esc((w.libraries && w.libraries[0]) || "—")}</span>${score}</div>
      <div class="poster-title ${posterTitleClass(title)}">${esc(title)}</div>
      <div class="poster-bottom"><span class="poster-year">${esc(w.year || "—")}</span><span class="poster-quality">${esc(quality)}</span></div>
    </div>`;
  }

  function renderSpotlight(top) {
    const el = $("#spotlight");
    if (!top) { el.innerHTML = `<div class="spotlight-skeleton"></div>`; return; }
    const w = { ...top, best_file: top.best_file || {}, libraries: top.libraries || [], content_type: top.content_type || "MOV" };
    const [p1, p2, accent] = palette(w);
    el.innerHTML = `<div class="spotlight-card" style="--p-accent:${accent};background:linear-gradient(155deg,${p1} 0%,${p2} 48%,#0e0e12 100%)" data-detail="${top.id}" role="button" tabindex="0" aria-label="ดูรายละเอียด ${esc(top.title_en || "")}">
      <div class="spotlight-meta"><span>Top rated in your archive</span><span class="spotlight-score">${fmtRating(top.rating)}</span></div>
      <div class="spotlight-title ${posterTitleClass(top.title_en)}">${esc(top.title_en || "")}</div>
      <div class="spotlight-th">${esc(top.title_th || `${top.year || ""} · คะแนน IMDb สูงสุดในคลังนี้`)}</div>
      <div class="spotlight-foot"><span>${esc(top.year || "—")}</span><span>IMDb ${fmtRating(top.rating)}</span></div>
    </div>`;
  }

  function renderHeroStats(stats) {
    const hours = stats.runtime_seconds_total ? nf.format(stats.runtime_seconds_total / 3600) : "—";
    $('[data-stat="works"]').textContent = rtf.format(stats.works_total || 0);
    $('[data-stat="hours"]').textContent = hours;
    $('[data-stat="size"]').textContent = fmtSize(stats.bytes_total);
    const d = stats.drive || {};
    const ds = $("#driveStatus");
    ds.classList.toggle("offline", !d.online);
    ds.querySelector("span").textContent = d.online ? `${d.alias || d.volume_label || "EXT"} · ${d.volume_label || "ออนไลน์"}` : `${d.alias || d.volume_label || "EXT"} · ออฟไลน์`;
    ds.title = d.root_path || "";
    $("#footerUpdated").textContent = `ปรับปรุง ${fmtDate(stats.generated_at)}`;
  }

  function renderFilters(filters) {
    state.filters = filters;
    state.catLabels = Object.fromEntries(filters.categories.map((c) => [c.code, c.label]));
    const types = filters.types || [];
    const total = types.reduce((a, b) => a + b.count, 0);
    $("#typeFilter").innerHTML = `<button class="seg-btn ${!state.type ? "active" : ""}" data-type-filter="" type="button">ทั้งหมด <small>${total}</small></button>` +
      TYPE_ORDER.map((t) => { const n = types.find((x) => x.code === t)?.count || 0; return `<button class="seg-btn ${state.type === t ? "active" : ""}" data-type-filter="${t}" type="button" ${n ? "" : "disabled"}>${TYPE_LABEL[t]} <small>${n}</small></button>`; }).join("");
    $("#qualityFilter").innerHTML = filters.qualities.filter((q) => q.count > 0).map((q) => `<button class="chip ${state.qualities.has(q.code) ? "active" : ""}" data-quality="${esc(q.code)}" type="button">${esc(q.code)} <small>${q.count}</small></button>`).join("") || `<span class="muted">รอตรวจ File Properties</span>`;
    const lib = $("#libraryFilter");
    lib.innerHTML = `<option value="">ทั้งหมด</option>` + filters.libraries.map((x) => `<option value="${esc(x.code)}">${esc(x.code)} · ${x.count}</option>`).join("");
    lib.value = state.library;
    const audio = $("#audioFilter"), sub = $("#subFilter");
    audio.innerHTML = `<option value="">ทั้งหมด</option>` + filters.audio.map((x) => `<option value="${esc(x.code)}">${esc(langName(x.code))} (${x.count})</option>`).join("");
    sub.innerHTML = `<option value="">ทั้งหมด</option>` + filters.subs.map((x) => `<option value="${esc(x.code)}">${esc(langName(x.code))} (${x.count})</option>`).join("");
    audio.value = state.audio; sub.value = state.sub;
    $("#categoryFilter").innerHTML = filters.categories.map((c) => `<button class="chip cat-chip ${state.cat.has(c.code) ? "active" : ""} ${SPECIAL.has(c.code) ? "special" : ""}" data-cat="${c.code}" type="button" ${c.count ? "" : "disabled"} title="${esc(c.label)}">${esc(c.code)} <small>${c.count}</small></button>`).join("");
    $("#ratingMin").value = state.ratingMin;
    $("#ratingOut").textContent = Number(state.ratingMin) > 0 ? `≥ ${Number(state.ratingMin).toFixed(1)}` : "ไม่กำหนด";
  }

  function readControls() {
    state.yearFrom = $("#yearFrom").value.trim();
    state.yearTo = $("#yearTo").value.trim();
    state.durationMin = $("#durationMin").value.trim();
    state.durationMax = $("#durationMax").value.trim();
  }

  function paramsFromState() {
    const p = new URLSearchParams();
    if (state.q) p.set("q", state.q);
    if (state.cat.size) p.set("cat", [...state.cat].join(","));
    if (state.type) p.set("type", state.type);
    if (state.library) p.set("library", state.library);
    if (state.qualities.size) p.set("quality", [...state.qualities].join(","));
    if (state.audio) p.set("audio", state.audio);
    if (state.sub) p.set("sub", state.sub);
    if (state.yearFrom) p.set("year_from", state.yearFrom);
    if (state.yearTo) p.set("year_to", state.yearTo);
    if (state.durationMin) p.set("duration_min", state.durationMin);
    if (state.durationMax) p.set("duration_max", state.durationMax);
    if (Number(state.ratingMin) > 0) p.set("rating_min", state.ratingMin);
    p.set("sort", state.sort);
    p.set("page", state.page);
    p.set("page_size", state.pageSize);
    return p;
  }

  function renderSkeleton() {
    $("#grid").innerHTML = Array.from({ length: 12 }, () => `<div class="skeleton-card"></div>`).join("");
    $("#emptyState").hidden = true;
    $("#loadMore").hidden = true;
  }

  async function fetchWorks(reset = true) {
    if (state.loading && !reset) return;
    const seq = ++state.requestSeq;
    if (reset) { state.page = 1; renderSkeleton(); $("#resultCount").textContent = "กำลังค้นในคลัง…"; }
    state.loading = true;
    try {
      const data = await api(`/api/works?${paramsFromState()}`);
      if (seq !== state.requestSeq) return;
      state.items = reset ? data.items : state.items.concat(data.items);
      state.total = data.total;
      renderResults(data);
    } catch (err) {
      if (seq !== state.requestSeq) return;
      $("#grid").innerHTML = "";
      $("#resultCount").textContent = "โหลดข้อมูลไม่สำเร็จ";
      toast(`โหลดข้อมูลไม่สำเร็จ: ${err.message}`);
    } finally { if (seq === state.requestSeq) state.loading = false; }
  }

  function renderResults(data) {
    const grid = $("#grid");
    const empty = $("#emptyState");
    const load = $("#loadMore");
    if (!state.items.length) {
      grid.innerHTML = ""; empty.hidden = false; load.hidden = true;
    } else {
      empty.hidden = true;
      grid.innerHTML = state.items.map(cardHTML).join("");
      state.items.forEach((w, i) => { const el = grid.children[i]; if (el) el.style.animationDelay = `${Math.min(i, 11) * 35}ms`; });
      load.hidden = state.items.length >= state.total;
      load.disabled = false;
      load.textContent = `ดูเพิ่ม (เหลือ ${rtf.format(state.total - state.items.length)})`;
    }
    $("#resultCount").textContent = `พบ ${rtf.format(state.total)} เรื่อง · ${state.items.length ? `แสดง ${rtf.format(state.items.length)}` : "ไม่มีรายการ"}${state.q ? ` · ค้น “${state.q}”` : ""}`;
    $("#resultsTitle").textContent = state.type ? `${TYPE_LABEL[state.type]}ในคลัง` : "ภาพยนตร์ในคลัง";
    renderActiveFilters();
  }

  function cardHTML(w) {
    const b = w.best_file || {};
    const [p1, p2, accent] = palette(w);
    const title = cleanDisplay(titleOf(w));
    const th = cleanDisplay(w.title_th || "");
    const cats = w.category_codes || [];
    const shown = cats.slice(0, 3);
    const catHtml = shown.map((c) => `<span class="mini-cat ${SPECIAL.has(c) ? "gold" : ""}">${esc(c)}</span>`).join("") + (cats.length > 3 ? `<span class="mini-cat">+${cats.length - 3}</span>` : "");
    const selected = state.selected.has(w.id);
    const folder = (b.current_folder || "").replaceAll("\\", " / ") || "root";
    const locTitle = `${b.drive_alias || "EXT"} · ${folder}`;
    const score = w.imdb_rating != null ? `<span class="poster-score">${fmtRating(w.imdb_rating)}</span>` : `<span class="poster-score empty">—</span>`;
    return `<article class="film-card ${selected ? "selected" : ""}" data-work-id="${w.id}" style="animation-delay:${Math.random() * 10}ms">
      <div class="poster-wrap">
        <div class="poster" style="--p1:${p1};--p2:${p2};--p-accent:${accent}" data-detail="${w.id}" role="button" tabindex="0" aria-label="ดูรายละเอียด ${esc(title)}">
          <div class="poster-top"><span class="poster-code">${esc(TYPE_SHORT[w.content_type] || "MOV")} · ${esc((w.libraries && w.libraries[0]) || "—")}</span>${score}</div>
          <div class="poster-title ${posterTitleClass(title)}">${esc(title)}</div>
          <div class="poster-card-actions">
            <button class="round-action" type="button" data-detail="${w.id}" aria-label="ดูรายละเอียด">${icons.eye}</button>
            <button class="round-action ${selected ? "active" : ""}" type="button" data-compare="${w.id}" aria-label="${selected ? "ยกเลิกเปรียบเทียบ" : "เพิ่มในรายการเปรียบเทียบ"}" aria-pressed="${selected}">${selected ? icons.check : icons.plus}</button>
          </div>
          <div class="poster-bottom"><span class="poster-year">${esc(w.year || "—")}</span><span class="poster-quality">${esc(b.resolution || "—")}</span></div>
        </div>
      </div>
      <div class="film-card-body">
        <h3 class="film-title" data-detail="${w.id}">${esc(title)}</h3>
        <p class="film-title-th">${th ? esc(th) : "ยังไม่มีชื่อไทยที่ยืนยัน"}</p>
        <div class="film-meta"><span>${esc(w.year || "—")}</span><span class="dot"></span><span>${fmtRuntime(w.runtime_seconds)}</span>${w.imdb_rating != null ? `<span class="dot"></span><span>IMDb ${fmtRating(w.imdb_rating)}</span>` : ""}${w.files.length > 1 ? `<span class="tiny-badge">${w.files.length} ไฟล์</span>` : ""}</div>
        <div class="film-cats">${catHtml || '<span class="mini-cat">ยังไม่มีหลักฐานหมวดหมู่</span>'}</div>
        <div class="location-line" title="${esc(locTitle)}">${icons.pin}<span class="location-copy">${esc(locTitle)}</span></div>
      </div>
    </article>`;
  }

  function chip(text, remove) {
    return `<button class="active-filter" type="button" ${remove}><span>${esc(text)}</span><span>×</span></button>`;
  }
  function renderActiveFilters() {
    readControls();
    const parts = [];
    if (state.q) parts.push(chip(`ค้นหา: ${state.q}`, 'data-remove="q"'));
    if (state.type) parts.push(chip(`ชนิด: ${TYPE_LABEL[state.type]}`, 'data-remove="type"'));
    for (const c of state.cat) parts.push(chip(`หมวด: ${c}`, `data-remove-cat="${c}"`));
    for (const q of state.qualities) parts.push(chip(`คุณภาพ: ${q}`, `data-remove-quality="${esc(q)}"`));
    if (state.library) parts.push(chip(`คลัง: ${state.library}`, 'data-remove="library"'));
    if (state.audio) parts.push(chip(`เสียง: ${state.audio}`, 'data-remove="audio"'));
    if (state.sub) parts.push(chip(`ซับ: ${state.sub}`, 'data-remove="sub"'));
    if (state.yearFrom) parts.push(chip(`ปี ≥ ${state.yearFrom}`, 'data-remove="yearFrom"'));
    if (state.yearTo) parts.push(chip(`ปี ≤ ${state.yearTo}`, 'data-remove="yearTo"'));
    if (state.durationMin) parts.push(chip(`ยาว ≥ ${state.durationMin} น.`, 'data-remove="durationMin"'));
    if (state.durationMax) parts.push(chip(`ยาว ≤ ${state.durationMax} น.`, 'data-remove="durationMax"'));
    if (Number(state.ratingMin) > 0) parts.push(chip(`IMDb ≥ ${Number(state.ratingMin).toFixed(1)}`, 'data-remove="ratingMin"'));
    $("#activeFilters").innerHTML = parts.length ? `<span class="filter-summary">เงื่อนไขที่ใช้</span>${parts.join("")}` : `<span class="filter-summary">ยังไม่ได้กรอง · แสดงทุกระเบียนที่มีไฟล์ในคลัง</span>`;
  }

  function syncControls() {
    $("#typeFilter").innerHTML = "";
    if (state.filters) renderFilters(state.filters);
    $("#yearFrom").value = state.yearFrom; $("#yearTo").value = state.yearTo;
    $("#durationMin").value = state.durationMin; $("#durationMax").value = state.durationMax;
    $("#sortSelect").value = state.sort;
    $("#searchInput").value = state.q;
    $("#clearSearch").hidden = !state.q;
  }

  function rerender() { readControls(); syncControls(); fetchWorks(true); }
  function resetFilters() {
    state.q = ""; state.cat.clear(); state.qualities.clear(); state.type = ""; state.library = ""; state.audio = ""; state.sub = "";
    state.yearFrom = ""; state.yearTo = ""; state.durationMin = ""; state.durationMax = ""; state.ratingMin = 0; state.sort = "rating_desc";
    rerender();
  }

  function openModal(id) {
    lastFocus = document.activeElement;
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.hidden = false; document.body.classList.add("modal-open");
    const close = modal.querySelector(".modal-close"); if (close) setTimeout(() => close.focus(), 30);
  }
  function closeModal(id) {
    const modal = document.getElementById(id); if (!modal) return;
    modal.hidden = true;
    if (!$$(".modal-backdrop:not([hidden])").length) document.body.classList.remove("modal-open");
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  }

  async function openDetail(id) {
    openModal("detailModal");
    $("#detailContent").innerHTML = `<div class="detail-loading">กำลังเปิดแฟ้มภาพยนตร์…</div>`;
    try {
      const w = await api(`/api/works/${id}`);
      state.detail = w;
      renderDetail(w);
    } catch (err) {
      $("#detailContent").innerHTML = `<p class="muted">เปิดรายละเอียดไม่สำเร็จ: ${esc(err.message)}</p>`;
    }
  }

  function statusForFile(w, f) {
    const notes = [];
    if (f.rating_in_name != null && w.imdb_rating != null && Math.abs(f.rating_in_name - w.imdb_rating) >= 0.2) notes.push([`คะแนนในชื่อ ${fmtRating(f.rating_in_name)} · ปัจจุบัน ${fmtRating(w.imdb_rating)}`, "warn"]);
    if (f.year_in_name && w.year && f.year_in_name !== w.year) notes.push([`ปีในชื่อ ${f.year_in_name} · แหล่งภายนอก ${w.year}`, "warn"]);
    if (f.quality_claim && f.resolution && f.quality_claim !== f.resolution) notes.push([`คุณภาพในชื่อ ${f.quality_claim} · ไฟล์จริง ${f.resolution}`, "warn"]);
    if (f.quality_claim && f.resolution && f.quality_claim === f.resolution) notes.push([`คุณภาพในชื่อตรงกับไฟล์จริง (${f.resolution})`, "ok"]);
    if ((f.flags || []).includes("double_extension")) notes.push(["นามสกุลซ้อน", "warn"]);
    if ((f.flags || []).includes("year_without_parentheses")) notes.push(["ปีไม่มีวงเล็บในชื่อเดิม", "warn"]);
    if ((f.flags || []).includes("year_missing")) notes.push(["ไม่พบปีในชื่อเดิม", "warn"]);
    if ((f.flags || []).includes("thai_title_missing")) notes.push(["ไม่พบชื่อไทยในชื่อเดิม", "warn"]);
    if ((f.flags || []).includes("thai_title_placeholder")) notes.push(["ชื่อไทยเป็นข้อความแทน", "warn"]);
    if ((f.audio_langs || []).length === 0 && (f.claimed_audio_langs || []).length) notes.push(["เสียงระบุในชื่อแต่ไม่พบ language tag ในไฟล์", "warn"]);
    if ((f.sub_langs || []).length === 0 && (f.claimed_sub_langs || []).length) notes.push(["ซับระบุในชื่อแต่ไม่พบ subtitle stream ที่มี language tag", "warn"]);
    for (const n of f.notes || []) {
      if (["subtitle_claim", "audio_claim", "no_subtitle_claim", "subtitle_quality_warning", "runtime_claim", "annotation", "copy_marker", "duplicate_rating_claim"].includes(n.kind)) {
        const raw = cleanDisplay(n.raw || "");
        if (raw) notes.push([`ข้อความในชื่อ: ${raw}`, n.kind === "subtitle_quality_warning" ? "warn" : ""]);
      }
    }
    return notes;
  }

  function trackRows(streams, kind) {
    if (!streams || !streams.length) return `<div class="track"><span>ไม่พบ ${kind === "audio" ? "audio stream" : "subtitle stream"}</span></div>`;
    return streams.map((s) => {
      const lang = s.language ? (LANGUAGE[String(s.language).toUpperCase()] || `${s.language}`) : "ไม่ระบุภาษา";
      const bits = [lang, s.codec, kind === "audio" ? (s.channels ? `${s.channels} ch` : null) : (s.forced ? "forced" : null), s.title || null].filter(Boolean);
      return `<div class="track"><strong>${esc(kind === "audio" ? "เสียง" : "ซับ")}</strong><span>${esc(bits.join(" · "))}</span></div>`;
    }).join("");
  }

  function renderDetail(w) {
    const [p1, p2, accent] = palette(w);
    const title = cleanDisplay(titleOf(w));
    const b = w.best_file || {};
    const catChips = (w.category_codes || []).map((c) => `<span class="detail-cat ${SPECIAL.has(c) ? "gold" : ""}">${esc(c)} · ${esc(state.catLabels[c] || c)}</span>`).join("");
    const filesHtml = (w.files || []).map((f, i) => {
      const stats = statusForFile(w, f);
      const notesHtml = stats.map(([txt, cls]) => `<span class="note ${cls}">${esc(txt)}</span>`).join("");
      const loc = `${f.drive_alias || "EXT"} · ${(f.current_folder || "").replaceAll("\\", " / ")} / ${f.current_filename || ""}`;
      return `<div class="file-card">
        <div class="file-path"><span>${icons.pin}</span><code title="${esc(loc)}">${esc(loc)}</code></div>
        <div class="file-tech">
          ${f.resolution ? `<span>${esc(f.resolution)}${f.width ? ` · ${f.width}×${f.height}` : ""}</span>` : `<span>ยังไม่ทราบความละเอียด</span>`}
          <span>${fmtRuntime(f.duration_seconds)}</span><span>${fmtSize(f.size_bytes)}</span>
          ${f.video_codec ? `<span>${esc(String(f.video_codec).toUpperCase())}</span>` : ""}${f.match_method ? `<span>จับคู่: ${esc(f.match_method)}</span>` : ""}
        </div>
        <div class="file-notes">${notesHtml || `<span class="note ok">ไม่พบข้อขัดแย้งระหว่างชื่อกับข้อมูลที่ตรวจ</span>`}</div>
        <div class="track-list">${trackRows(f.audio_streams, "audio")}${trackRows(f.subtitle_streams, "sub")}</div>
      </div>`;
    }).join("");
    const evHtml = (w.categories || []).map((c) => `<div class="evidence"><div class="evidence-top"><code>${esc(c.code)}</code><strong>${esc(state.catLabels[c.code] || c.code)}</strong></div><p>${esc(c.evidence || "—")}</p><p>${esc(c.source || "—")}${c.source_url ? ` · <a href="${esc(c.source_url)}" target="_blank" rel="noopener">เปิดหลักฐาน</a>` : ""}</p></div>`).join("");
    const selected = state.selected.has(w.id);
    $("#detailContent").innerHTML = `
      <div class="modal-kicker">${esc(TYPE_LABEL[w.content_type] || "ภาพยนตร์")} · ${esc(w.imdb_id || "ยังไม่ยืนยันตัวตน")}</div>
      <div class="detail-hero">
        <div class="detail-poster-wrap"><div class="detail-poster" style="--p1:${p1};--p2:${p2};--p-accent:${accent}">
          <div class="poster-top"><span>${esc(TYPE_SHORT[w.content_type] || "MOV")}</span><span>${esc((w.libraries || [])[0] || "")}</span></div>
          <div class="poster-title ${posterTitleClass(title)}">${esc(title)}</div>
          <div class="poster-bottom"><span class="poster-year">${esc(w.year || "—")}</span><span>${esc(b.resolution || "")}</span></div>
        </div></div>
        <div class="detail-main">
          <div class="detail-titles"><div><h2 id="detailTitle">${esc(title)}</h2>${w.title_th ? `<p class="detail-subtitle">${esc(cleanDisplay(w.title_th))}</p>` : `<p class="detail-subtitle muted">ยังไม่มีชื่อไทยที่ยืนยันจากแหล่งภายนอก</p>`}${w.original_title && norm(w.original_title) !== norm(w.title_en) ? `<p class="detail-orig">Original title: ${esc(w.original_title)}</p>` : ""}</div>
            <div class="detail-rating-block"><strong>${fmtRating(w.imdb_rating)}</strong><span>IMDb${w.imdb_votes ? ` · ${rtf.format(w.imdb_votes)} votes` : ""}<br>ตรวจ ${fmtDate(w.rating_checked_at)}</span></div>
          </div>
          <div class="detail-facts"><span class="fact">${esc(w.year || "ไม่ทราบปี")}</span><span class="fact">${fmtRuntime(w.runtime_seconds)}${b.duration_seconds ? " (ไฟล์จริง)" : ""}</span>${b.resolution ? `<span class="fact gold">${esc(b.resolution)} · ${b.width}×${b.height}</span>` : ""}${w.runtime_minutes ? `<span class="fact">IMDb ${Math.round(w.runtime_minutes)} นาที</span>` : ""}${(w.countries || []).map((c) => `<span class="fact">${esc(c)}</span>`).join("")}</div>
          ${catChips ? `<div class="detail-cats">${catChips}</div>` : `<p class="detail-empty">ยังไม่มีหลักฐานหมวดหมู่จากแหล่งภายนอก</p>`}
          <div class="detail-actions">
            <button class="primary-btn compact" type="button" data-compare="${w.id}">${selected ? "อยู่ในรายการเปรียบเทียบ" : "เพิ่มในรายการเปรียบเทียบ"}</button>
            ${w.source_url ? `<a class="ghost-btn" href="${esc(w.source_url)}" target="_blank" rel="noopener">เปิด IMDb</a>` : ""}
            ${w.wikidata_id ? `<a class="ghost-btn" href="https://www.wikidata.org/wiki/${esc(w.wikidata_id)}" target="_blank" rel="noopener">เปิด Wikidata</a>` : ""}
          </div>
        </div>
      </div>
      <section class="detail-section"><h3>ไฟล์ในคลัง · ${(w.files || []).length} รายการ</h3><div class="file-list">${filesHtml || '<p class="detail-empty">ไม่พบไฟล์</p>'}</div></section>
      <section class="detail-section"><h3>หลักฐานหมวดหมู่</h3>${evHtml ? `<div class="evidence-grid">${evHtml}</div>` : `<p class="detail-empty">ยังไม่มีข้อมูลจากแหล่งภายนอก</p>`}</section>
      ${w.directors && w.directors.length ? `<section class="detail-section"><h3>ผู้กำกับ · ${esc(w.directors.join(", "))}</h3></section>` : ""}
      <p class="fineprint">คะแนน IMDb ในชื่อไฟล์เป็นเพียงหลักฐานเดิม ระบบแสดงคะแนนจากชุดข้อมูล IMDb ปัจจุบันพร้อมวันที่ตรวจ และไม่แก้ไขชื่อไฟล์หรือคะแนนเดิมโดยอัตโนมัติ</p>`;
  }

  function toggleCompare(id, sourceWork = null) {
    if (state.selected.has(id)) {
      state.selected.delete(id); toast("นำออกจากรายการเปรียบเทียบแล้ว");
    } else {
      if (state.selected.size >= 4) { toast("เปรียบเทียบได้สูงสุด 4 เรื่อง"); return; }
      const w = sourceWork || state.items.find((x) => x.id === id) || (state.detail && state.detail.id === id ? state.detail : null);
      if (!w) return;
      state.selected.set(id, w); toast("เพิ่มในรายการเปรียบเทียบแล้ว");
    }
    renderCompareTray();
    // Update card and modal buttons without refetching.
    state.items.forEach((w, i) => { const card = $(`.film-card[data-work-id="${w.id}"]`); if (card) { card.outerHTML = cardHTML(w); } });
    if (state.detail && state.detail.id === id) renderDetail(state.detail);
  }

  function renderCompareTray() {
    const tray = $("#compareTray");
    tray.hidden = state.selected.size === 0;
    $("#compareChips").innerHTML = [...state.selected.values()].map((w) => `<span class="compare-chip"><span>${esc(titleOf(w))}</span><button type="button" data-remove-compare="${w.id}" aria-label="นำ ${esc(titleOf(w))} ออก">×</button></span>`).join("");
    $("#openCompare").disabled = state.selected.size < 2;
    $("#openCompare").textContent = state.selected.size < 2 ? "เลือกอย่างน้อย 2 เรื่อง" : `เทียบ ${state.selected.size} เรื่อง`;
  }

  function compareHTML() {
    const ws = [...state.selected.values()];
    const fs = ws.map((w) => w.best_file || {});
    const maxArea = Math.max(...fs.map((f) => (f.width || 0) * (f.height || 0)), 0);
    const maxRating = Math.max(...ws.map((w) => w.imdb_rating || 0), 0);
    const runtimes = ws.map((w) => w.runtime_seconds || 0).filter(Boolean);
    const minR = Math.min(...runtimes), maxR = Math.max(...runtimes);
    const head = `<thead><tr><th>รายการ</th>${ws.map((w) => `<th>${esc(titleOf(w))}<span class="compare-person">${esc(w.title_th || "")}${w.year ? ` · ${w.year}` : ""}</span></th>`).join("")}</tr></thead>`;
    const row = (label, fn) => `<tr><th>${label}</th>${ws.map((w, i) => fn(w, fs[i], i)).join("")}</tr>`;
    const cells = [
      row("คะแนน IMDb", (w) => `<td class="${w.imdb_rating === maxRating && maxRating ? "good" : ""}">${fmtRating(w.imdb_rating)}${w.imdb_votes ? ` · ${rtf.format(w.imdb_votes)} votes` : ""}</td>`),
      row("ปีที่ฉาย", (w) => `<td>${esc(w.year || "—")}</td>`),
      row("เวลาจากไฟล์จริง", (w) => { const t = w.runtime_seconds || 0; return `<td class="${t && t === minR && minR !== maxR ? "good" : (t && t === maxR && minR !== maxR ? "warn" : "")}">${fmtRuntimeLong(t)} <span class="muted">· ${fmtRuntime(t)}</span>${t && minR !== maxR ? `<span class="compare-person">${t === minR ? "สั้นสุด" : t === maxR ? "ยาวสุด" : ""}</span>` : ""}</td>`; }),
      row("ความละเอียดจริง", (w, f) => `<td class="${(f.width || 0) * (f.height || 0) === maxArea && maxArea ? "good" : ""}">${esc(f.resolution || "—")}${f.width ? ` · ${f.width}×${f.height}` : ""}</td>`),
      row("ขนาดไฟล์", (w, f) => `<td>${fmtSize(f.size_bytes)}</td>`),
      row("Video codec", (w, f) => `<td>${esc(f.video_codec || "—")}</td>`),
      row("เสียงที่ตรวจพบ", (w, f) => `<td>${(f.audio_langs || []).length ? esc(f.audio_langs.join(", ")) : "ไม่พบ tag ภาษา"}${(f.claimed_audio_langs || []).length ? `<span class="compare-person">ชื่อไฟล์ระบุ: ${esc(f.claimed_audio_langs.join(", "))}</span>` : ""}</td>`),
      row("ซับที่ตรวจพบ", (w, f) => `<td>${(f.sub_langs || []).length ? esc(f.sub_langs.join(", ")) : "ไม่พบ tag ภาษา"}${(f.claimed_sub_langs || []).length ? `<span class="compare-person">ชื่อไฟล์ระบุ: ${esc(f.claimed_sub_langs.join(", "))}</span>` : ""}</td>`),
      row("หมวดหมู่", (w) => `<td>${esc((w.category_codes || []).join(" · ") || "—")}</td>`),
      row("ที่เก็บ", (w, f) => `<td><span class="compare-person">${esc(f.drive_alias || "EXT")}<br>${esc(f.current_folder || "root")}</span><span class="compare-person">${esc(f.current_filename || "")}</span></td>`),
    ].join("");
    return `<table class="compare-table">${head}<tbody>${cells}</tbody></table>`;
  }

  function openCompare() {
    if (state.selected.size < 2) return;
    $("#compareContent").innerHTML = compareHTML();
    openModal("compareModal");
  }

  function bindEvents() {
    const runSearch = debounce(() => { state.q = $("#searchInput").value.trim(); $("#clearSearch").hidden = !state.q; fetchWorks(true); }, 260);
    $("#searchInput").addEventListener("input", runSearch);
    $("#clearSearch").addEventListener("click", () => { $("#searchInput").value = ""; state.q = ""; $("#clearSearch").hidden = true; fetchWorks(true); $("#searchInput").focus(); });
    $("#sortSelect").addEventListener("change", () => { state.sort = $("#sortSelect").value; fetchWorks(true); });

    $("#filters").addEventListener("click", (e) => {
      const type = e.target.closest("[data-type-filter]"); if (type) { state.type = type.dataset.typeFilter; rerender(); return; }
      const q = e.target.closest("[data-quality]"); if (q) { const k = q.dataset.quality; state.qualities.has(k) ? state.qualities.delete(k) : state.qualities.add(k); rerender(); return; }
      const c = e.target.closest("[data-cat]"); if (c) { const k = c.dataset.cat; state.cat.has(k) ? state.cat.delete(k) : state.cat.add(k); rerender(); return; }
    });
    const filterChange = () => {
      state.library = $("#libraryFilter").value; state.audio = $("#audioFilter").value; state.sub = $("#subFilter").value;
      readControls(); fetchWorks(true);
    };
    for (const id of ["libraryFilter", "audioFilter", "subFilter", "yearFrom", "yearTo", "durationMin", "durationMax"]) {
      $(`#${id}`).addEventListener("change", debounce(filterChange, 350));
    }
    $("#ratingMin").addEventListener("input", () => { state.ratingMin = $("#ratingMin").value; $("#ratingOut").textContent = Number(state.ratingMin) > 0 ? `≥ ${Number(state.ratingMin).toFixed(1)}` : "ไม่กำหนด"; });
    $("#ratingMin").addEventListener("change", () => fetchWorks(true));
    $("#resetFilters").addEventListener("click", resetFilters);
    $("#emptyReset").addEventListener("click", resetFilters);
    $("#toggleCats").addEventListener("click", () => { const el = $("#categoryFilter"); el.classList.toggle("expanded"); $("#toggleCats").textContent = el.classList.contains("expanded") ? "ย่อหมวดหมู่" : "แสดงหมวดหมู่ทั้งหมด"; });
    $("#loadMore").addEventListener("click", async () => { if (state.loading) return; state.page += 1; $("#loadMore").disabled = true; await fetchWorks(false); });

    $("#activeFilters").addEventListener("click", (e) => {
      const b = e.target.closest("[data-remove], [data-remove-cat], [data-remove-quality]"); if (!b) return;
      if (b.dataset.removeCat) state.cat.delete(b.dataset.removeCat);
      else if (b.dataset.removeQuality) state.qualities.delete(b.dataset.removeQuality);
      else {
        const k = b.dataset.remove;
        if (k === "q") state.q = "";
        else if (k === "ratingMin") state.ratingMin = 0;
        else state[k] = "";
      }
      rerender();
    });

    const onCardAction = (e) => {
      const copy = e.target.closest("[data-copy]"); if (copy && copy.dataset.copy) { e.stopPropagation(); copyText(copy.dataset.copy); return; }
      const cmp = e.target.closest("[data-compare]"); if (cmp) { e.stopPropagation(); toggleCompare(Number(cmp.dataset.compare)); return; }
      const det = e.target.closest("[data-detail]"); if (det) { e.preventDefault(); openDetail(Number(det.dataset.detail)); return; }
    };
    $("#grid").addEventListener("click", onCardAction);
    $("#grid").addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-detail]")) { e.preventDefault(); openDetail(Number(e.target.dataset.detail)); } });
    $("#spotlight").addEventListener("click", (e) => { const d = e.target.closest("[data-detail]"); if (d) openDetail(Number(d.dataset.detail)); });
    $("#spotlight").addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-detail]")) { e.preventDefault(); openDetail(Number(e.target.dataset.detail)); } });
    $("#detailContent").addEventListener("click", (e) => { const copy = e.target.closest("[data-copy]"); if (copy) { copyText(copy.dataset.copy); return; } const cmp = e.target.closest("[data-compare]"); if (cmp) toggleCompare(Number(cmp.dataset.compare)); });
    $("#compareTray").addEventListener("click", (e) => { const rm = e.target.closest("[data-remove-compare]"); if (rm) toggleCompare(Number(rm.dataset.removeCompare)); });
    $("#clearCompare").addEventListener("click", () => { state.selected.clear(); renderCompareTray(); state.items.forEach((w) => { const old = $(`.film-card[data-work-id="${w.id}"]`); if (old) old.outerHTML = cardHTML(w); }); if (state.detail) renderDetail(state.detail); });
    $("#openCompare").addEventListener("click", openCompare);

    for (const el of $$(".modal-backdrop")) {
      el.addEventListener("click", (e) => { if (e.target === el) closeModal(el.id); });
    }
    document.addEventListener("click", (e) => { const cl = e.target.closest("[data-close]"); if (cl) closeModal(cl.dataset.close); });
    $("#aboutBtn").addEventListener("click", () => openModal("aboutModal"));
    $("#footerAbout").addEventListener("click", () => openModal("aboutModal"));
    $("#mobileFilterBtn").addEventListener("click", () => { $("#filters").classList.add("open"); document.body.classList.add("filters-open"); });
    $("#closeFilters").addEventListener("click", () => { $("#filters").classList.remove("open"); document.body.classList.remove("filters-open"); });
    document.addEventListener("click", (e) => { if (document.body.classList.contains("filters-open") && !e.target.closest("#filters") && !e.target.closest("#mobileFilterBtn")) { $("#filters").classList.remove("open"); document.body.classList.remove("filters-open"); } });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (document.body.classList.contains("filters-open")) { $("#filters").classList.remove("open"); document.body.classList.remove("filters-open"); }
        for (const m of $$(".modal-backdrop:not([hidden])")) closeModal(m.id);
      }
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $("#searchInput").focus(); }
    });
  }

  async function init() {
    renderSkeleton();
    let installPrompt = null;
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault(); installPrompt = e; $("#installBtn").hidden = false;
    });
    $("#installBtn").addEventListener("click", async () => {
      if (!installPrompt) return;
      installPrompt.prompt();
      try { await installPrompt.userChoice; } catch (_) {}
      installPrompt = null; $("#installBtn").hidden = true;
    });
    window.addEventListener("appinstalled", () => { $("#installBtn").hidden = true; });
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {}));
    }
    try {
      const res = await fetch("./data/catalog.json", { cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      prepareLiveData(await res.json());
      bindEvents();
      const stats = localStats(), filters = localFilters();
      renderHeroStats(stats); renderSpotlight(stats.top_rated); renderFilters(filters);
      const refreshNetwork = () => {
        const ds = $("#driveStatus");
        if (!navigator.onLine) { ds.classList.add("offline"); ds.querySelector("span").textContent = "LIVE · ออฟไลน์"; }
        else { ds.classList.remove("offline"); ds.querySelector("span").textContent = "LIVE · 3 คลังออนไลน์"; }
      };
      refreshNetwork(); window.addEventListener("online", refreshNetwork); window.addEventListener("offline", refreshNetwork);
      await fetchWorks(true);
    } catch (err) {
      $("#grid").innerHTML = "";
      $("#resultCount").textContent = "โหลดข้อมูลไม่สำเร็จ";
      toast(`โหลดข้อมูลไม่สำเร็จ: ${err.message}`);
    }
  }
  document.addEventListener("DOMContentLoaded", init);
})();
