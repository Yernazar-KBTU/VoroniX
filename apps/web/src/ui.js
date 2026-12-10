// Rendering loop, sidebar, modal and the shared UI state.

import { PAGES } from "./pages/index.js";
import { S, aiBusy, biz, meta, vals } from "./store.js";
import { $, businessZone, esc, hm, money, nowLocal, pill } from "./util.js";
import { api } from "./api.js";
import { getLanguage, localize, t } from "./i18n.js";

/** UI state that survives re-renders. */
export const ui = {
  route: "dashboard",
  curConv: null,
  composeAs: "client",
  inboxTab: "all",
  gq: "",
};

const ICONS = {
  dashboard: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
  inbox: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
  pipeline: '<path d="M3 4h18l-7 8v6l-4 2v-8z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  clients: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M16 4a4 4 0 0 1 0 8M22 21c0-3-2-5-4-5.6"/>',
  services: '<path d="M6 3l12 18M18 3 6 21"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/>',
  staff: '<circle cx="12" cy="7" r="4"/><path d="M4 21c0-4 4-7 8-7s8 3 8 7"/>',
  payments: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  knowledge: '<path d="M4 4h10a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4z"/><path d="M8 8h6M8 12h6"/>',
  analytics: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  business:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 7.5 19.4l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.6 14H3a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 4.6 7.5l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 10 3.6V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>',
  team: '<circle cx="8" cy="8" r="3.2"/><circle cx="16.5" cy="9" r="2.6"/><path d="M2.5 20c0-3.3 2.5-5.6 5.5-5.6s5.5 2.3 5.5 5.6M14 14.6c.8-.4 1.6-.6 2.5-.6 2.6 0 5 2 5 5"/><path d="m18.5 3.2.6 1.2 1.3.2-.9.9.2 1.3-1.2-.6-1.2.6.2-1.3-.9-.9 1.3-.2z"/>',
  integrations: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>',
};
export const icon = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;

/** The sidebar: three groups, in the order an owner uses them during a day. */
const NAV = [
  ["Work", [["dashboard", "Dashboard"], ["inbox", "Chats"], ["pipeline", "Sales funnel"], ["calendar", "Calendar"], ["clients", "Clients"]]],
  ["Business", [["services", "Services"], ["staff", "Staff"], ["payments", "Payments"]]],
  ["AI and tools", [["knowledge", "AI knowledge base"], ["analytics", "Analytics"], ["database", "Database"], ["integrations", "Integrations"], ["team", "Team and roles"], ["business", "Business setup"]]],
];
const LABEL = Object.fromEntries(NAV.flatMap(([, items]) => items));
/** Shorter names for the top-bar tabs, where space is tight. */
const TAB = { business: "Setup", knowledge: "Knowledge base", team: "Team" };

/**
 * Pages this person may open. The list comes from the server (/auth/me,
 * built from the role x action matrix in apps/api/src/auth/rbac-policy.ts),
 * so the menu and the server never disagree. Without sign-in (tests, the
 * offline demo of an older snapshot) every page is open.
 */
const roleAllows = (route) => {
  const pages = meta.user?.pages;
  return Array.isArray(pages) ? pages.includes(route) : !meta.user?.role || meta.user.role === "owner";
};

/** The database page exists only where the server allows the SQL console (teaching setups). */
export const canSee = (route) => Boolean(PAGES[route]) && (route !== "database" || Boolean(meta.features?.sql_console)) && roleAllows(route);

/** Where to land: the start panel, or the first page this role may open. */
export const firstPage = () => NAV.flatMap(([, items]) => items.map(([k]) => k)).find(canSee) || "dashboard";

export function go(r) {
  if (location.hash !== "#" + r) location.hash = r;
  else {
    ui.route = r;
    render();
  }
}

function renderRail() {
  const needs = vals("conversations").filter((c) => c.needs_human || (c.messages || []).slice(-1)[0]?.from === "client").length;
  $("#rail").innerHTML = NAV.filter(([, items]) => items.some(([k]) => canSee(k))).map(
    ([group, items]) =>
      `<div class="grp">${t(group)}</div>` +
      items
        .filter(([k]) => canSee(k))
        .map(([k, l]) => {
          const on = ui.route === k;
          return `<button type="button" data-go="${k}" class="${on ? "on" : ""}" title="${t(l)}" aria-label="${t(l)}"${on ? ' aria-current="page"' : ""}>${icon(k)}<span class="lbl">${t(l)}</span>${k === "inbox" && needs ? `<span class="badge" aria-label="${t(`${needs} waiting`)}">${needs}</span>` : ""}</button>`;
        })
        .join(""),
  ).join("");
  // Bitrix-style top bar: the pages of the current section as tabs.
  const group = NAV.find(([, items]) => items.some(([k]) => k === ui.route)) || NAV[0];
  $("#stabs").innerHTML = group[1]
    .filter(([k]) => canSee(k))
    .map(([k, l]) => `<button type="button" data-go="${k}" class="${ui.route === k ? "on" : ""}"${ui.route === k ? ' aria-current="page"' : ""}>${TAB[k] || l}${k === "inbox" && needs ? `<span class="badge">${needs}</span>` : ""}</button>`)
    .join("");
  localize($("#stabs"));
  // Quick access on the right: the places an owner jumps to all day.
  const quick = [["inbox", "Chats"], ["calendar", "Calendar"], ["clients", "Clients"], null, ["knowledge", "AI knowledge base"], ["business", "Business setup"]];
  $("#qrail").innerHTML = quick
    .filter((q) => !q || canSee(q[0]))
    .map((q) => (q ? `<button type="button" data-go="${q[0]}" class="${ui.route === q[0] ? "on" : ""}" title="${q[1]}" aria-label="${q[1]}">${icon(q[0])}${q[0] === "inbox" && needs ? `<span class="badge">${needs}</span>` : ""}</button>` : "<hr>"))
    .join("");
  localize($("#qrail"));
}

let queued = false;
export function scheduleRender() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    render();
  });
}

/** A page that exists but is not for this role: a clear screen instead of a blank one or a silent jump. */
function noAccess(route) {
  return `<div class="noacc" role="alert" data-testid="no-access">
    <span class="noacc-i"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/></svg></span>
    <h2>${t("No access")}</h2>
    <p>${t("Your role cannot open this section")}: <b>${esc(t(LABEL[route] || route))}</b>.</p>
    <p class="muted">${t("If you need it for your work, ask the owner of the business to change your role.")}</p>
    <button class="btn create" type="button" data-go="${firstPage()}">${t("Go to my start page")}</button>
  </div>`;
}

let lastRoute = null;

export function render() {
  if (!PAGES[ui.route]) ui.route = firstPage();
  // Coming back to the start panel: fresh numbers (the last ones stay on screen meanwhile).
  if (ui.route === "dashboard" && lastRoute !== null && lastRoute !== "dashboard") window.dispatchEvent(new Event("vx:panel-enter"));
  lastRoute = ui.route;
  const b = biz();
  $("#bizName").textContent = b.name || meta.business?.name || "VoroniX";
  $("#bizMeta").textContent = [b.type, b.city].filter(Boolean).join(" · ") || t("Workspace");
  document.title = `${t(LABEL[ui.route] || "VoroniX")} · ${b.name || "VoroniX"}`;
  renderRail();
  if (!canSee(ui.route)) {
    $("#phead").innerHTML = "";
    $("#view").innerHTML = noAccess(ui.route);
    document.title = `${t("No access")} · ${b.name || "VoroniX"}`;
    return;
  }
  const view = $("#view");
  // Keep typed text, focus and chat scroll position across re-renders.
  const keep = {};
  view.querySelectorAll("input[id]:not([type=checkbox]):not([type=file]):not([type=date]):not([type=month]),textarea[id]").forEach((el) => {
    keep[el.id] = { v: el.value, f: document.activeElement === el, s: el.selectionStart, e: el.selectionEnd };
  });
  const msgsEl = view.querySelector(".msgs");
  const atBottom = !msgsEl || msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 40;
  const prevTop = msgsEl ? msgsEl.scrollTop : 0;
  const p = PAGES[ui.route] || PAGES.dashboard;
  $("#phead").innerHTML = p.head();
  view.innerHTML = p.body();
  localize($("#phead"));
  for (const [id, k] of Object.entries(keep)) {
    const el = document.getElementById(id);
    if (!el || el.dataset.fresh) continue;
    el.value = k.v;
    if (k.f) {
      el.focus();
      try {
        el.setSelectionRange(k.s, k.e);
      } catch {
        /* not a text input */
      }
    }
  }
  const m2 = view.querySelector(".msgs");
  if (m2) m2.scrollTop = atBottom ? m2.scrollHeight : prevTop;
  p.after?.();
  renderTyping();
  localize(view);
}

export function renderTyping() {
  const el = $("#typing");
  if (!el) return;
  const typingText = ui.curConv && aiBusy[ui.curConv];
  el.innerHTML = typingText ? `<div class="typing"><span class="dots"><span></span><span></span><span></span></span>${esc(typingText)}<button class="btn sm" data-stopai="${ui.curConv}">${t("Stop")}</button></div>` : "";
  if (typingText) {
    const m = $("#msgs");
    if (m) m.scrollTop = m.scrollHeight;
  }
}

export function modal(title, body, foot, wide) {
  $("#modal").innerHTML = `<div class="scrim" data-scrim><div class="modal ${wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="ph"><h3>${esc(title)}</h3><span class="grow"></span><button class="x" data-close aria-label="Close">×</button></div><div class="mb">${body}</div>${foot ? `<div class="mf">${foot}</div>` : ""}</div></div>`;
  localize($("#modal"));
  const f = $("#modal input:not([type=hidden]),#modal select,#modal textarea");
  f?.focus();
}
export const closeModal = () => ($("#modal").innerHTML = "");

/** Phone layout: the sidebar slides in over the page. */
function setMenu(open) {
  $("#app").classList.toggle("menu-open", open);
  $("#menuBtn").setAttribute("aria-expanded", String(open));
}

export function initChrome() {
  document.addEventListener("click", (e) => {
    const g = e.target.closest("[data-go]");
    if (g) {
      setMenu(false);
      return go(g.dataset.go);
    }
    if (e.target.closest("#menuBtn")) return setMenu(!$("#app").classList.contains("menu-open"));
    if (e.target.closest("[data-closemenu]")) return setMenu(false);
    if (e.target.matches("[data-scrim]") || e.target.closest("[data-close]")) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    closeModal();
    setMenu(false);
  });
  window.addEventListener("hashchange", () => {
    const h = location.hash.slice(1);
    // A known page opens, or shows "No access" for this role; anything else is ignored.
    if (PAGES[h]) {
      ui.route = h;
      render();
    }
  });
  initSearch();
  // The business's own clock, not the browser's: visits are booked in its time zone.
  const tick = () => {
    const n = nowLocal();
    const locale = getLanguage() === "kk" ? "kk-KZ" : getLanguage();
    const localizedDays = {
      ru: ["вс", "пн", "вт", "ср", "чт", "пт", "сб"],
      kk: ["жс", "дс", "сс", "ср", "бс", "жм", "сн"],
    };
    const weekday = localizedDays[getLanguage()]?.[n.getDay()] || new Intl.DateTimeFormat(locale, { weekday: "short" }).format(n);
    $("#clock").textContent = `${weekday} ${hm(n)}`;
    $("#clock").title = `${t("Time at the business")} (${businessZone()})`;
  };
  setInterval(tick, 20000);
  tick();
}

/* ---------- global search: clients, services and visits ---------- */

let searchSeq = 0;

function searchBox() {
  let box = $("#gsearchResults");
  if (!box) {
    box = document.createElement("div");
    box.id = "gsearchResults";
    box.className = "gsr";
    box.setAttribute("role", "listbox");
    $("#gsearch").closest(".tsearch").append(box);
  }
  return box;
}

function closeSearch() {
  const box = $("#gsearchResults");
  if (box) box.hidden = true;
}

function renderSearch(r) {
  const group = (title, rows) => (rows.length ? `<div class="gsr-h">${esc(title)}</div>${rows.join("")}` : "");
  const html =
    group(t("Clients"), r.clients.map((c) => `<button type="button" class="gsr-i" data-client="${esc(c.id)}"><b>${esc(c.display_name)}</b><span>${esc(c.phone || c.id)}</span></button>`)) +
    group(t("Services"), r.services.map((s) => `<button type="button" class="gsr-i" data-service="${esc(s.id)}"><b>${esc(s.name)}</b><span>${money(s.price_kzt)} · ${s.duration_min} ${t("min")}</span></button>`)) +
    group(t("Visits"), r.visits.map((a) => `<button type="button" class="gsr-i" data-appt="${esc(a.id)}"><b>${esc(a.client)} · ${esc(a.service)}</b><span>${esc(a.start_datetime)} · ${esc(a.master)} ${pill(a.status)}</span></button>`));
  const box = searchBox();
  box.innerHTML = html || `<div class="gsr-empty">${t("No results")}</div>`;
  box.hidden = false;
  localize(box);
}

async function runSearch(q) {
  const seq = ++searchSeq;
  try {
    const r = await api.get(`/search?q=${encodeURIComponent(q)}`);
    if (seq === searchSeq) renderSearch(r);
  } catch {
    if (seq === searchSeq) closeSearch();
  }
}

function initSearch() {
  const input = $("#gsearch");
  let timer = 0;
  input.addEventListener("input", () => {
    const q = input.value.trim();
    clearTimeout(timer);
    searchSeq++;
    if (!q && ui.gq) {
      ui.gq = "";
      scheduleRender();
    }
    if (q.length < 2) return closeSearch();
    timer = setTimeout(() => runSearch(q), 200);
  });
  // Enter opens the full client list filtered by the same text.
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") return closeSearch();
    if (e.key !== "Enter") return;
    closeSearch();
    ui.gq = input.value.trim().toLowerCase();
    if (ui.route !== "clients") go("clients");
    else scheduleRender();
  });
  input.addEventListener("focus", () => {
    if (input.value.trim().length >= 2 && $("#gsearchResults")?.innerHTML) $("#gsearchResults").hidden = false;
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest(".gsr-i") || !e.target.closest(".tsearch")) closeSearch();
  });
}

export { S };
