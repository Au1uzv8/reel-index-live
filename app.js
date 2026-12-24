(() => {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const TYPE = { MOV: "ภาพยนตร์", DOC: "สารคดี", SER: "ซีรีส์", UNRESOLVED: "ยังไม่ยืนยันชื่อ" };
  const CAT = {
    ACT: "Action", ADV: "Adventure", ANI: "Animation", BAN: "Banned", BIO: "Biography", BTS: "Based on True Story",
    COM: "Comedy", CRI: "Crime", DAN: "Dance", DIS: "Disaster", DOC: "Documentary", DRA: "Drama", ERO: "Erotic",
    FAM: "Family", FAN: "Fantasy", FGO: "Feel Good", FNO: "Film-Noir", HIS: "History", HOR: "Horror", MON: "Monster",
    MUS: "Music", MYS: "Mystery", OCA: "Oscar Award", RAC: "Racing", ROM: "Romance", SCI: "Sci-Fi", SPO: "Sport",
    SUP: "SuperHero", THR: "Thriller", UNS: "Unspecified", WAR: "War", WES: "Western"
  };
  const SPECIAL = new Set(["BTS", "OCA", "BAN", "FGO", "FNO"]);
  const NUMBER = new Intl.NumberFormat("en-US");
  const state = { items: [], q: "", type: "ALL", limit: 30, installPrompt: null };

  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clean = (v) => String(v ?? "").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "");
  function normText(s) {
    return clean(s).normalize("NFC").toLowerCase().replace(/[’'`´]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }
  function foldText(s) {
    return normText(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
  }
  function fmtRuntime(min) {
    if (!min) return "—";
    const m = Math.round(min);
    return m >= 60 ? `${Math.floor(m / 60)} ชม. ${m % 60} น.` : `${m} นาที`;
  }
  function titleThOf(w) {
    const t = clean(w.title_th || "").trim();
    if (!t) return "";
    if (normalizeCompare(t) === normalizeCompare(w.title_en || "")) return "";
    return t;
  }
  function normalizeCompare(s) { return clean(s).toLowerCase().replace(/\s+/g, " ").trim(); }

  function prepare(items) {
    for (const w of items) {
      w._titles = [w.title_en, w.title_th, w.original_title, ...(w.aliases || [])].filter(Boolean).map(normText);
      w._titlesF = w._titles.map(foldText);
      w._hay = foldText([w.title_en, w.title_th, w.original_title, ...(w.aliases || []), w.year, ...(w.directors || [])]
        .filter(Boolean).join(" "));
    }
    return items;
  }
  function score(w, qn, qf) {
    let best = 0;
    for (const t of w._titles) {
      if (t === qn) best = Math.max(best, 100);
      else if (t.startsWith(qn)) best = Math.max(best, 78);
      else if (t.includes(qn)) best = Math.max(best, 62);
    }
    for (const t of w._titlesF) {
      if (t === qf) best = Math.max(best, 96);
      else if (t.startsWith(qf)) best = Math.max(best, 74);
      else if (t.includes(qf)) best = Math.max(best, 58);
    }
    return best + Math.min(3, (w.rating || 0) * 0.2) + Math.min(1.5, Math.log10((w.votes || 0) + 1) * 0.15);
  }

  function getVisible() {
    const qn = normText(state.q), qf = foldText(state.q);
    let list = state.items.filter((w) => state.type === "ALL" || w.type === state.type);
    if (!qn) {
      if (state.type === "ALL") {
        return list.filter((w) => w.verified).sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.votes || 0) - (a.votes || 0)).slice(0, 6);
      }
      if (state.type === "UNRESOLVED") {
        return list.sort((a, b) => (b.year || 0) - (a.year || 0)).slice(0, 8);
      }
      return list.sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.votes || 0) - (a.votes || 0)).slice(0, 8);
    }
    const tokens = qf.split(/\s+/).filter(Boolean);
    list = list.filter((w) => tokens.every((t) => w._hay.includes(t)));
    for (const w of list) w._score = score(w, qn, qf);
    return list.sort((a, b) => b._score - a._score || (b.rating || 0) - (a.rating || 0) || (b.votes || 0) - (a.votes || 0));
  }

  function factsHTML(w) {
    const rating = w.rating == null ? "—" : Number(w.rating).toFixed(1);
    return `<div class="facts">
      <div class="fact"><small>ปี</small><strong>${esc(w.year || "—")}</strong></div>
      <div class="fact"><small>IMDb</small><strong class="${w.verified ? "gold" : ""}">${esc(rating)}</strong></div>
      <div class="fact"><small>เวลาดู</small><strong>${esc(fmtRuntime(w.runtime_minutes))}</strong></div>
      <div class="fact"><small>ความละเอียด</small><strong>${esc(w.resolution || "—")}</strong></div>
    </div>`;
  }

  function moreHTML(w) {
    const items = [];
    if (w.original_title && normalizeCompare(w.original_title) !== normalizeCompare(w.title_en)) items.push(["ชื่อต้นฉบับ", w.original_title]);
    if (w.countries && w.countries.length) items.push(["ประเทศ", w.countries.join(", ")]);
    if (w.directors && w.directors.length) items.push(["ผู้กำกับ", w.directors.join(", ")]);
    if (w.genres && w.genres.length) items.push(["แนวจากแหล่งข้อมูล", w.genres.join(" · ")]);
    items.push(["ชนิด", TYPE[w.type] || w.type]);
    items.push(["สำเนาในคลัง", w.copies > 1 ? `${w.copies} ไฟล์` : "1 ไฟล์"]);
    return `<details class="result-more"><summary>รายละเอียดเพิ่มเติม</summary><dl class="more-grid">${items.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></details>`;
  }

  function cardHTML(w) {
    const title = clean(w.title_en || w.title_th || "ไม่ทราบชื่อเรื่อง");
    const th = titleThOf(w);
    const verified = w.verified;
    const status = verified ? `<span class="status">มีในคลัง</span>` : `<span class="status unresolved">พบในคลัง · รอยืนยันชื่อ</span>`;
    const note = verified ? "" : `<p class="result-note">พบไฟล์ที่อาจตรงกัน แต่ยังจับคู่แหล่งภายนอกไม่ได้ จึงยังไม่ยืนยันปีและคะแนน IMDb</p>`;
    const cats = (w.categories || []).slice(0, 7).map((c) => `<span class="cat ${SPECIAL.has(c) ? "gold" : ""}" title="${esc(CAT[c] || c)}">${esc(c)}</span>`).join("");
    const accents = { MOV: "#edb64e", DOC: "#73b8c9", SER: "#c89ed8", UNRESOLVED: "#e9b06b" };
    return `<article class="result-card" style="--accent:${accents[w.type] || accents.MOV}">
      <div class="result-top"><div><h2 class="result-title">${esc(title)}</h2>${th ? `<p class="result-th">${esc(th)}</p>` : ""}</div>${status}</div>
      ${note}
      ${factsHTML(w)}
      ${cats ? `<div class="cat-row">${cats}</div>` : ""}
      ${moreHTML(w)}
    </article>`;
  }

  function render() {
    const visible = getVisible();
    const q = state.q.trim();
    const results = $("#results"), empty = $("#empty"), more = $("#moreBtn");
    if (!q) {
      $("#resultLabel").textContent = state.type === "ALL" ? "ตัวอย่างในคลัง" : `ตัวอย่าง · ${TYPE[state.type]}`;
      $("#resultMeta").textContent = state.type === "ALL" ? "ภาพยนตร์คะแนนสูงในคลัง · พิมพ์ชื่อเรื่องเพื่อค้นหาทั้งคลัง" : "พิมพ์ชื่อเรื่องเพื่อค้นหาในชนิดนี้";
    } else {
      $("#resultLabel").textContent = "ผลการค้นหา";
      $("#resultMeta").textContent = visible.length ? `พบ ${NUMBER.format(visible.length)} รายการที่ตรงกับ “${q}”` : `ไม่พบรายการที่ตรงกับ “${q}”`;
    }
    if (!visible.length) {
      results.innerHTML = ""; empty.hidden = false; more.hidden = true; return;
    }
    empty.hidden = true;
    const shown = q ? visible.slice(0, state.limit) : visible;
    results.innerHTML = shown.map(cardHTML).join("");
    more.hidden = !q || shown.length >= visible.length;
    more.textContent = `แสดงเพิ่ม (เหลือ ${NUMBER.format(visible.length - shown.length)})`;
  }

  function applyQuery(q) {
    state.q = q; state.limit = 30;
    $("#q").value = q; $("#clearBtn").hidden = !q;
    render();
  }

  function setMeta(data) {
    $("#metaTotal").textContent = NUMBER.format(data.total);
    $("#metaVerified").textContent = NUMBER.format(data.verified);
    const years = data.items.map((x) => x.year).filter((y) => Number.isFinite(y));
    $("#metaYear").textContent = years.length ? Math.min(...years) : "—";
    document.documentElement.dataset.catalogVersion = String(data.version || 1);
  }

  async function init() {
    const qInput = $("#q");
    let t = null;
    qInput.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(() => { state.q = qInput.value; state.limit = 30; $("#clearBtn").hidden = !state.q; render(); }, 70);
    });
    qInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { clearTimeout(t); state.q = qInput.value; state.limit = 30; render(); qInput.blur(); } });
    $("#clearBtn").addEventListener("click", () => { applyQuery(""); qInput.focus(); });
    $("#resetBtn").addEventListener("click", () => { state.type = "ALL"; $("#typeFilter").value = "ALL"; applyQuery(""); qInput.focus(); });
    $("#typeFilter").addEventListener("change", () => { state.type = $("#typeFilter").value; state.limit = 30; render(); });
    $("#moreBtn").addEventListener("click", () => { state.limit += 30; render(); });
    $("#quickRow").addEventListener("click", (e) => { const b = e.target.closest("[data-quick]"); if (b) { applyQuery(b.dataset.quick); qInput.focus(); } });
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); qInput.focus(); }
      if (e.key === "Escape" && document.activeElement === qInput) qInput.blur();
    });
    updateOnline();
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault(); state.installPrompt = e; $("#installBtn").hidden = false;
    });
    $("#installBtn").addEventListener("click", async () => {
      if (!state.installPrompt) return;
      state.installPrompt.prompt();
      try { await state.installPrompt.userChoice; } catch (_) {}
      state.installPrompt = null; $("#installBtn").hidden = true;
    });
    window.addEventListener("appinstalled", () => { $("#installBtn").hidden = true; });

    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {}));
    }

    try {
      const res = await fetch("./data/catalog.json", { cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.items = prepare(data.items || []);
      setMeta(data);
      render();
    } catch (err) {
      $("#resultLabel").textContent = "โหลดข้อมูลไม่สำเร็จ";
      $("#resultMeta").textContent = "ตรวจการเชื่อมต่อแล้วลองเปิดใหม่อีกครั้ง";
    }
  }

  function updateOnline() { $("#offlineBar").hidden = navigator.onLine !== false; }
  document.addEventListener("DOMContentLoaded", init);
})();
