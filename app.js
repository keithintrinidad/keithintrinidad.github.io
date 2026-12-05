// App launcher for GitHub Pages.
// Lists the PWAs in a GitHub account, using each app's own name, icon and
// description from its web app manifest. MIT licence.

"use strict";

const CACHE_KEY = "launcher.cache.v2";
const PREFS_KEY = "launcher.prefs";
const STALE_MS = 6 * 60 * 60 * 1000; // ask GitHub again after six hours
const ICON_PX = 128;

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or private */ } };

const prefs = Object.assign({ sort: "name", topic: "", theme: "auto" }, load(PREFS_KEY, {}));
let data = load(CACHE_KEY, null);
let busy = false;

/* ------------------------------------------------------------ GitHub */

async function getJSON(url) {
  const res = await fetch(url, { headers: { Accept: "application/vnd.github+json" } });
  if (res.status === 403 || res.status === 429) throw new Error("GitHub is limiting requests for now. Try again in an hour.");
  if (res.status === 404) throw new Error("GitHub doesn't know that account. Check the user name in apps.json.");
  if (!res.ok) throw new Error(`GitHub answered ${res.status}.`);
  return res.json();
}

async function allRepos(user) {
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const batch = await getJSON(`https://api.github.com/users/${encodeURIComponent(user)}/repos?per_page=100&page=${page}&sort=pushed`);
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}

function pickRepos(repos, cfg) {
  const user = cfg.user.toLowerCase();
  const lower = (a) => (a || []).map((x) => String(x).toLowerCase());
  const include = lower(cfg.include), exclude = lower(cfg.exclude);
  const topic = String(cfg.topic || "").toLowerCase();
  const usable = repos.filter((r) => !r.fork && !r.archived && r.name.toLowerCase() !== `${user}.github.io`);
  const tagged = topic ? usable.filter((r) => (r.topics || []).includes(topic)) : [];
  // With any repository tagged, only tagged ones show; otherwise every one with Pages.
  const base = tagged.length ? tagged : usable.filter((r) => r.has_pages);
  const chosen = new Map(base.map((r) => [r.name.toLowerCase(), r]));
  for (const r of usable) if (include.includes(r.name.toLowerCase())) chosen.set(r.name.toLowerCase(), r);
  return [...chosen.values()].filter((r) => !exclude.includes(r.name.toLowerCase()));
}

function pagesURL(repo, user) {
  const home = (repo.homepage || "").trim();
  if (/^https?:\/\//i.test(home)) return home;
  return `https://${user.toLowerCase()}.github.io/${repo.name}/`;
}

/* ---------------------------------------------- each app's manifest */

async function readApp(url) {
  const info = {};
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) return info;
  const page = new DOMParser().parseFromString(await res.text(), "text/html");
  info.title = page.querySelector("title")?.textContent.trim();
  info.description = page.querySelector('meta[name="description"]')?.content?.trim();
  const iconHref = page.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href") || page.querySelector('link[rel~="icon"]')?.getAttribute("href");
  if (iconHref) info.iconURL = new URL(iconHref, res.url).href;
  const mHref = page.querySelector('link[rel="manifest"]')?.getAttribute("href");
  if (!mHref) return info;
  const mURL = new URL(mHref, res.url).href;
  try {
    const m = await (await fetch(mURL, { cache: "no-cache" })).json();
    info.pwa = true;
    info.name = m.name || m.short_name;
    info.description = m.description || info.description;
    info.theme = m.theme_color || m.background_color;
    const icon = bestIcon(m.icons || []);
    if (icon) { info.iconURL = new URL(icon.src, mURL).href; info.maskable = icon.maskable; }
  } catch { /* the page still counts */ }
  return info;
}

function bestIcon(icons) {
  const size = (i) => Math.max(0, ...String(i.sizes || "").split(/\s+/).map((s) => parseInt(s, 10) || (s === "any" ? 512 : 0)));
  const purpose = (i) => String(i.purpose || "any").split(/\s+/);
  const ok = (list) => list.filter((i) => i.src).sort((a, b) => {
    const sa = size(a), sb = size(b);
    const fa = sa >= ICON_PX ? 0 : 1, fb = sb >= ICON_PX ? 0 : 1;
    return fa - fb || (fa ? sb - sa : sa - sb);
  })[0];
  const plain = ok(icons.filter((i) => purpose(i).includes("any")));
  if (plain) return { src: plain.src, maskable: false };
  const mask = ok(icons.filter((i) => purpose(i).includes("maskable")));
  return mask ? { src: mask.src, maskable: true } : null;
}

// Icons are kept as small images inside the saved list, so the page works offline.
async function iconData(url, maskable) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("icon");
  const blobURL = URL.createObjectURL(await res.blob());
  try {
    const img = new Image();
    img.src = blobURL;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = ICON_PX;
    const g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    // A maskable icon keeps its artwork in the middle 80%; crop to that.
    const zoom = maskable ? 1.25 : 1, d = ICON_PX * zoom, o = (ICON_PX - d) / 2;
    g.drawImage(img, o, o, d, d);
    return c.toDataURL("image/png");
  } finally { URL.revokeObjectURL(blobURL); }
}

async function mapLimit(list, n, fn) {
  const out = new Array(list.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (i < list.length) { const k = i++; out[k] = await fn(list[k], k); }
  }));
  return out;
}

async function describe(entry, old) {
  let info = {};
  try { info = await readApp(entry.url); } catch { /* offline or blocked */ }
  let icon = null;
  if (info.iconURL) {
    if (old?.iconURL === info.iconURL && old.icon) icon = old.icon;
    else { try { icon = await iconData(info.iconURL, info.maskable); } catch { icon = null; } }
  }
  return {
    ...entry,
    name: entry.name || info.name || info.title || prettyName(entry.repo),
    description: entry.description || info.description || entry.repoDescription || "",
    theme: info.theme || null,
    iconURL: info.iconURL || null,
    icon: icon || old?.icon || null,
    pwa: !!info.pwa,
  };
}

// "word-processor" shows as "Word processor"; apps.json can rename any topic.
function topicName(t) {
  const names = data?.cfg?.topicNames || {};
  if (names[t]) return names[t];
  const s = String(t).replace(/-+/g, " ");
  return s[0].toUpperCase() + s.slice(1);
}

function renderTopics(all) {
  const counts = new Map();
  for (const a of all) for (const t of a.topics || []) counts.set(t, (counts.get(t) || 0) + 1);
  if (prefs.topic && !counts.has(prefs.topic)) prefs.topic = "";
  const bar = $("#topics");
  bar.hidden = counts.size === 0;
  if (bar.hidden) return;
  const chips = [["", "All", all.length], ...[...counts].sort((a, b) => topicName(a[0]).localeCompare(topicName(b[0]))).map(([t, n]) => [t, topicName(t), n])];
  bar.innerHTML = chips.map(([t, label, n]) =>
    `<button type="button" class="chip" data-topic="${esc(t)}" aria-pressed="${prefs.topic === t}">${esc(label)} <span class="n">${n}</span></button>`).join("");
}

function prettyName(repo) {
  const small = new Set(["a", "an", "and", "at", "for", "in", "of", "on", "or", "the", "to"]);
  return String(repo || "App").split(/[-_\s]+/).filter(Boolean)
    .map((w, i) => (i && small.has(w.toLowerCase()) ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1))).join(" ");
}

async function refresh(force) {
  if (busy) return;
  if (!force && data && Date.now() - data.t < STALE_MS) return;
  busy = true;
  $("#refresh").classList.add("spin");
  try {
    const cfg = await (await fetch("apps.json", { cache: "no-cache" })).json();
    if (!cfg.user) throw new Error("Add your GitHub user name to apps.json.");
    const [profile, repos] = await Promise.all([
      getJSON(`https://api.github.com/users/${encodeURIComponent(cfg.user)}`),
      allRepos(cfg.user),
    ]);
    const entries = pickRepos(repos, cfg).map((r) => ({
      key: "gh:" + r.name.toLowerCase(), repo: r.name, url: pagesURL(r, cfg.user), source: r.html_url,
      repoDescription: r.description || "", updated: r.pushed_at,
      topics: (r.topics || []).filter((x) => x !== String(cfg.topic || "").toLowerCase()),
    }));
    for (const x of cfg.extra || []) {
      if (x?.url) entries.push({ key: "x:" + x.url, url: x.url, name: x.name, description: x.description, source: x.source || null, updated: null, topics: (x.topics || []).map((t) => String(t).toLowerCase()) });
    }
    const before = new Map((data?.apps || []).map((a) => [a.key, a]));
    const apps = await mapLimit(entries, 4, (e) => describe(e, before.get(e.key)));
    data = {
      t: Date.now(), cfg,
      profile: { login: profile.login, name: profile.name, avatar: profile.avatar_url, url: profile.html_url },
      apps,
    };
    keep(CACHE_KEY, data);
    notice("");
  } catch (err) {
    notice(data ? `Couldn't check GitHub just now, so this is the saved list. ${err.message || ""}` : (navigator.onLine ? err.message || "Couldn't reach GitHub." : "You're offline. Open this page once while online to load your apps."));
  } finally {
    busy = false;
    $("#refresh").classList.remove("spin");
    render();
  }
}

/* --------------------------------------------------------------- page */

function notice(text) { const n = $("#notice"); n.textContent = text; n.hidden = !text; }

function ago(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60); if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24); return `${d} day${d === 1 ? "" : "s"} ago`;
}
const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";

function initials(name) {
  const words = String(name).split(/\s+/).filter((w) => /^[A-Z0-9]/.test(w));
  return (words.length ? words : String(name).split(/\s+/)).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
}

function iconHTML(a) {
  if (a.icon) return `<img class="icon" src="${a.icon}" alt="" width="64" height="64" loading="lazy">`;
  const bg = a.theme || "var(--tile)";
  return `<span class="icon letter" style="--tile-bg:${esc(bg)}" aria-hidden="true">${esc(initials(a.name))}</span>`;
}

const standalone = () => matchMedia("(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)").matches;

function render() {
  const user = data?.cfg?.user;
  const p = data?.profile;
  const title = data?.cfg?.title || "Apps";
  const who = p?.name || p?.login || user || "";
  $("#name").textContent = who ? `${who}` : title;
  document.title = who ? `${who} · ${title}` : title;
  const av = $("#avatar");
  if (p?.avatar) { av.src = p.avatar; av.hidden = false; av.onerror = () => { av.hidden = true; }; } else av.hidden = true;

  const all = data?.apps || [];
  $("#sub").textContent = data ? `${title} · ${all.length} app${all.length === 1 ? "" : "s"} · checked ${ago(data.t)}` : "Loading your apps from GitHub…";
  $("#tools").hidden = all.length < 6;
  for (const b of document.querySelectorAll(".sort button")) b.setAttribute("aria-pressed", String(b.dataset.sort === prefs.sort));

  renderTopics(all);
  const q = $("#search").value.trim().toLowerCase();
  let list = all.filter((a) => (!prefs.topic || (a.topics || []).includes(prefs.topic)) &&
    (!q || `${a.name} ${a.description} ${a.repo || ""} ${(a.topics || []).map(topicName).join(" ")}`.toLowerCase().includes(q)));
  list = list.sort(prefs.sort === "recent"
    ? (a, b) => String(b.updated || "").localeCompare(String(a.updated || ""))
    : (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

  const target = standalone() ? ' target="_blank" rel="noopener"' : "";
  const main = $("#apps");
  if (!data) main.innerHTML = Array.from({ length: 4 }, () => '<div class="app ghost" aria-hidden="true"><span class="icon"></span><span class="txt"><span class="bar"></span><span class="bar short"></span></span></div>').join("");
  else if (!all.length) main.innerHTML = `<p class="empty">No apps yet. Turn on GitHub Pages for a repository, or add the topic <code>${esc(data.cfg.topic || "pwa")}</code> to the ones you want listed.</p>`;
  else if (!list.length) main.innerHTML = `<p class="empty">No ${prefs.topic ? `${esc(topicName(prefs.topic))} ` : ""}apps match${q ? ` “${esc(q)}”` : ""}.</p>`;
  else main.innerHTML = list.map((a) => `
    <article class="app">
      ${iconHTML(a)}
      <div class="txt">
        <h2><a class="open" href="${esc(a.url)}"${target}>${esc(a.name)}</a></h2>
        ${a.description ? `<p class="desc">${esc(a.description)}</p>` : ""}
        <p class="meta">${a.updated ? `Updated ${esc(fmtDate(a.updated))}` : ""}${a.source ? `${a.updated ? " · " : ""}<a class="src" href="${esc(a.source)}" target="_blank" rel="noopener">Source</a>` : ""}</p>
      </div>
    </article>`).join("");

  $("#foot").innerHTML = user
    ? `Listed from <a href="https://github.com/${esc(user)}" target="_blank" rel="noopener">github.com/${esc(user)}</a>. ${data?.cfg?.topic ? `Repositories tagged <code>${esc(data.cfg.topic)}</code> appear here, or, if none are tagged, every repository with GitHub Pages.` : ""}`
    : "";
}

/* ------------------------------------------------------------- theme */

const THEMES = ["auto", "light", "dark"];
const THEME_LABEL = { auto: "Automatic", light: "Light", dark: "Dark" };
const THEME_ICON = {
  auto: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
  light: '<circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  dark: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
};
const darkQuery = matchMedia("(prefers-color-scheme: dark)");

function applyTheme() {
  const t = THEMES.includes(prefs.theme) ? prefs.theme : "auto";
  if (t === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  const dark = t === "dark" || (t === "auto" && darkQuery.matches);
  // One theme-color for the browser bar, matching what's on screen.
  document.querySelectorAll('meta[name="theme-color"]').forEach((m, i) => (i ? m.remove() : m.removeAttribute("media")));
  document.querySelector('meta[name="theme-color"]').content = dark ? "#16181c" : "#f6f3ee";
  const next = THEMES[(THEMES.indexOf(t) + 1) % THEMES.length];
  const btn = $("#theme");
  btn.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">${THEME_ICON[t]}</svg>`;
  btn.setAttribute("aria-label", `Theme: ${THEME_LABEL[t]}. Switch to ${THEME_LABEL[next].toLowerCase()}.`);
  btn.title = `Theme: ${THEME_LABEL[t]}`;
}

$("#theme").addEventListener("click", () => {
  prefs.theme = THEMES[(THEMES.indexOf(prefs.theme) + 1) % THEMES.length];
  keep(PREFS_KEY, prefs);
  applyTheme();
});
darkQuery.addEventListener?.("change", applyTheme);
applyTheme();

/* ------------------------------------------------------------ events */

$("#refresh").addEventListener("click", () => refresh(true));
$("#search").addEventListener("input", render);
$("#topics").addEventListener("click", (e) => {
  const b = e.target.closest(".chip"); if (!b) return;
  prefs.topic = b.dataset.topic === prefs.topic ? "" : b.dataset.topic;
  keep(PREFS_KEY, prefs); render();
});
document.querySelector(".sort").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  prefs.sort = b.dataset.sort; keep(PREFS_KEY, prefs); render();
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(false); });
window.addEventListener("online", () => refresh(true));

render();
refresh(false);

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(() => {});
  // When a new version takes over, reload once so it shows straight away.
  let reloaded = false;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); }
  });
}
