// Shared parts of the three start panels: loading the panel's data from the
// server, skeletons while it loads, a clear error with "Try again", empty
// states, icons and small number helpers. Every figure on a panel comes from
// /api/dashboard/<role>; nothing is counted from the browser's copy.

import { api } from "../../api.js";
import { getLanguage, t } from "../../i18n.js";
import { render, ui } from "../../ui.js";
import { esc, money } from "../../util.js";

/* ---------- data ---------- */

const st = { kind: null, data: null, error: null, loading: false, seq: 0 };

/** The panel's data; starts loading it on first use. */
export function panelData(kind) {
  if (st.kind !== kind) Object.assign(st, { kind, data: null, error: null, loading: false, seq: st.seq + 1 });
  if (!st.data && !st.error && !st.loading) refreshPanel();
  return st;
}

/** Fetches the panel again. Old answers that arrive late are dropped. */
export async function refreshPanel() {
  if (!st.kind) return;
  const seq = ++st.seq;
  st.loading = true;
  try {
    const d = await api.get(`/dashboard/${st.kind}`);
    if (seq !== st.seq) return;
    st.data = d;
    st.error = null;
  } catch (e) {
    if (seq !== st.seq) return;
    // Keep showing the last good numbers when a background refresh fails.
    if (!st.data) st.error = e;
  } finally {
    if (seq === st.seq) st.loading = false;
  }
  if (ui.route === "dashboard") render();
}

/** After a change on the server (live events) or a minute later: fresh numbers. */
let timer = 0;
export function panelChanged() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (ui.route === "dashboard" && st.kind) refreshPanel();
  }, 350);
}
window.addEventListener("vx:panel-enter", () => {
  if (st.data) refreshPanel();
});
setInterval(() => {
  if (ui.route === "dashboard" && st.kind && document.visibilityState === "visible") refreshPanel();
}, 60_000);

document.addEventListener("click", (e) => {
  if (!e.target.closest("[data-dashretry]")) return;
  st.error = null;
  st.data = null;
  render();
});

/* ---------- states ---------- */

const bar = (w, h = 12) => `<span class="skl" style="width:${w};height:${h}px"></span>`;

/** Grey blocks in the shape of the panel while the data loads. */
export function skeleton(blocks = ["kpis", "two", "two"]) {
  const part = {
    kpis: `<div class="dgrid k5">${Array.from({ length: 5 }, () => `<div class="panel pad skc">${bar("40%")}${bar("70%", 26)}${bar("55%")}</div>`).join("")}</div>`,
    hero: `<div class="panel pad skc" style="min-height:220px">${bar("30%")}${bar("60%", 30)}${bar("45%")}${bar("80%")}</div>`,
    two: `<div class="dgrid d2">${[0, 1].map(() => `<div class="panel pad skc" style="min-height:200px">${bar("35%")}${bar("90%")}${bar("80%")}${bar("85%")}${bar("60%")}</div>`).join("")}</div>`,
    wide: `<div class="panel pad skc" style="min-height:240px">${bar("25%")}${bar("100%", 150)}</div>`,
  };
  return `<div class="dash" aria-busy="true" aria-label="${t("Loading…")}">${blocks.map((b) => part[b]).join("")}</div>`;
}

/** The server could not be reached or answered with an error. */
export function failed(err) {
  const net = !err?.status;
  return `<div class="dash"><div class="panel derr" role="alert">
    <span class="derr-i">${svg("alert")}</span>
    <div><b>${t(net ? "No connection to the server" : "The panel could not be loaded")}</b>
    <p>${t(net ? "Check the internet connection. Your data is safe on the server." : "The server answered with an error. Your data is safe.")}</p>
    ${err?.message && !net ? `<p class="small muted">${esc(t(err.message))}</p>` : ""}</div>
    <button class="btn create" type="button" data-dashretry>${t("Try again")}</button>
  </div></div>`;
}

export const empty = (title, text) => `<div class="dempty"><b>${t(title)}</b><span>${t(text)}</span></div>`;

/* ---------- icons: one line style, 24 grid ---------- */

const ICONS = {
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/>',
  money: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 9.5v5M17.5 9.5v5"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
  userplus: '<circle cx="10" cy="8" r="3.6"/><path d="M3.5 20c0-3.6 2.9-6 6.5-6 1.6 0 3 .4 4.1 1.2M18 14v6M15 17h6"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  noshow: '<circle cx="12" cy="12" r="8.5"/><path d="m9 9 6 6M15 9l-6 6"/>',
  ai: '<path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l.9-4.4A8 8 0 1 1 20 12z"/><path d="m8.8 12 2.2 2.2 4.2-4.4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20c0-3-1.8-5-4-5.6"/>',
  role: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6"/><path d="m16.5 3.5 1.5 1.5 3-3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  upload: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  door: '<path d="M14 3.5H6.5v17H14"/><path d="M10 12h10M16.5 8.5 20 12l-3.5 3.5"/>',
  note: '<path d="M5 4h10l4 4v12H5z"/><path d="M14.5 4v4.5H19M8.5 12.5h7M8.5 16h5"/>',
  phone: '<path d="M6.6 3.5h3l1.5 4-2 1.3a11 11 0 0 0 6.1 6.1l1.3-2 4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  history: '<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5"/><path d="M4 4v4.5h4.5M12 8v4l3 2"/>',
  chair: '<path d="M7 11V5.5A1.5 1.5 0 0 1 8.5 4h7A1.5 1.5 0 0 1 17 5.5V11M5 11h14v4H5zM7 15v5M17 15v5"/>',
};
export const svg = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ""}</svg>`;

/* ---------- numbers and words ---------- */

/** Change against the period before: "+12%" in green, "-5%" in red ("lowerIsBetter" flips the colours, e.g. no-shows). */
export function delta(cur, prev, lowerIsBetter = false) {
  if (!prev && !cur) return `<span class="delta flat">${t("no change")}</span>`;
  if (!prev) return `<span class="delta ${lowerIsBetter ? "bad" : "good"}">${svg("up")}${t("new")}</span>`;
  const pct = Math.round(((cur - prev) / Math.abs(prev)) * 100);
  if (pct === 0) return `<span class="delta flat">0%</span>`;
  const good = pct > 0 !== lowerIsBetter;
  return `<span class="delta ${good ? "good" : "bad"}" title="${t("Before")}: ${esc(String(prev))}">${svg(pct > 0 ? "up" : "down")}${pct > 0 ? "+" : ""}${pct}%</span>`;
}

/** Points of a percentage (no-show rate): "+3 pp". */
export function deltaPoints(cur, prev, lowerIsBetter = true) {
  const d = Math.round(cur - prev);
  if (!d) return `<span class="delta flat">0 ${t("pp")}</span>`;
  const good = d > 0 !== lowerIsBetter;
  return `<span class="delta ${good ? "good" : "bad"}">${svg(d > 0 ? "up" : "down")}${d > 0 ? "+" : ""}${d} ${t("pp")}</span>`;
}

const FORMS = {
  visit: { en: ["visit", "visits"], ru: ["визит", "визита", "визитов"], kk: ["визит"] },
  client: { en: ["client", "clients"], ru: ["клиент", "клиента", "клиентов"], kk: ["клиент"] },
  chat: { en: ["chat", "chats"], ru: ["чат", "чата", "чатов"], kk: ["чат"] },
  minute: { en: ["minute", "minutes"], ru: ["минута", "минуты", "минут"], kk: ["минут"] },
  booking: { en: ["booking", "bookings"], ru: ["запись", "записи", "записей"], kk: ["жазба"] },
};
/** "3 visits", "3 визита", "3 визит". */
export function plural(n, word) {
  const f = FORMS[word];
  const lang = getLanguage();
  if (!f) return `${n} ${word}`;
  if (lang === "ru") {
    const a = Math.abs(n) % 100, b = a % 10;
    return `${n} ${a > 10 && a < 20 ? f.ru[2] : b === 1 ? f.ru[0] : b >= 2 && b <= 4 ? f.ru[1] : f.ru[2]}`;
  }
  if (lang === "kk") return `${n} ${f.kk[0]}`;
  return `${n} ${n === 1 ? f.en[0] : f.en[1]}`;
}

export const pct = (part, whole) => (whole ? Math.round((100 * part) / whole) : 0);
export const moneyShort = (v) => money(v);

/** Hours and minutes: "1 h 30 min". */
export function duration(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return [h ? `${h} ${t("h")}` : "", m ? `${m} ${t("min")}` : ""].filter(Boolean).join(" ") || `0 ${t("min")}`;
}

/** "YYYY-MM-DD" as a local Date at midnight. */
export const day = (s) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));

/** Short "Mon 14" style label in the interface language. */
export function dayLabel(s, opts = { weekday: "short", day: "numeric" }) {
  const lang = getLanguage() === "kk" ? "kk-KZ" : getLanguage();
  try {
    return new Intl.DateTimeFormat(lang, opts).format(day(s));
  } catch {
    return s;
  }
}

export const initials = (name) =>
  String(name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");

/** A tile for the quick-actions strip. */
export const action = (iconName, label, attrs) => `<button type="button" class="qa" ${attrs}><span class="qa-i">${svg(iconName)}</span><span>${t(label)}</span></button>`;

/** Panel section with a title row. */
export const section = (title, body, { extra = "", cls = "", id = "" } = {}) =>
  `<section class="panel dsec ${cls}"${id ? ` data-testid="${id}"` : ""}><div class="ph"><h3>${t(title)}</h3><span class="grow"></span>${extra}</div>${body}</section>`;

export { esc, money };
