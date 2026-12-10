// Dashboard: each role lands on its own start panel, built from numbers the
// server counts (/api/dashboard/<role>). The owner also gets the
// getting-started card while a new business is still setting up.

import { api } from "../api.js";
import { biz, meta, vals } from "../store.js";
import { closeModal, modal, render } from "../ui.js";
import { businessCurrency, esc, head, nowLocal, toast } from "../util.js";
import { formatDate, getLanguage, t } from "../i18n.js";
import { failed, panelData, skeleton } from "./dash/common.js";
import { ownerPanel } from "./dash/owner.js";
import { adminPanel } from "./dash/admin.js";
import { masterPanel } from "./dash/master.js";
import { openInvite } from "./team.js";

/* ---------- getting started ---------- */

const MESSENGERS = new Set(["telegram", "whatsapp", "instagram"]);
const integ = { list: null, at: 0, busy: false };
async function loadIntegrations() {
  integ.busy = true;
  try {
    integ.list = await api.get("/integrations");
  } catch {
    integ.list ??= [];
  } finally {
    integ.at = Date.now();
    integ.busy = false;
  }
  render();
}

let hiddenNow = false;
const hideKey = () => `vx-getting-started-hidden:${meta.business?.id ?? ""}`;
function isHidden() {
  if (hiddenNow) return true;
  try {
    return localStorage.getItem(hideKey()) === "1";
  } catch {
    return false;
  }
}

function steps() {
  const b = biz();
  const messenger = (integ.list || []).some((i) => MESSENGERS.has(i.id) && i.status === "connected");
  return [
    { done: Boolean(b.address || b.hours || b.city || b.phone), t: "Describe your business", d: "Address, hours and tone of voice. The AI reads all of it.", go: "business" },
    { done: vals("services").length > 0, t: "Add your services", d: "Names, prices and how long each one takes.", go: "services" },
    { done: vals("masters").length > 0, t: "Add your team", d: "Who works when, and which services each person does.", go: "staff" },
    { done: vals("knowledge").length > 0, t: "Teach the AI", d: "Paste your rules and answers to common questions.", go: "knowledge" },
    { done: messenger, t: "Connect a messenger", d: "Telegram with a bot token. WhatsApp and Instagram through a bridge.", go: "integrations" },
    { done: vals("conversations").length > 0, t: "Try a test chat", d: "Write as a client and watch the AI book a visit.", act: "newConv" },
  ];
}

function gettingStarted() {
  if (isHidden()) return "";
  if (!integ.busy && Date.now() - integ.at > 30000) loadIntegrations();
  const list = steps();
  const n = list.filter((s) => s.done).length;
  if (n === list.length) return "";
  const first = (meta.user?.full_name || "").trim().split(/\s+/)[0];
  const businessName = esc(biz().name || t("your business"));
  const progress = getLanguage() === "ru"
    ? `${n} из ${list.length} выполнено. ${t("The AI answers clients using only what you add here.")}`
    : getLanguage() === "kk"
      ? `${list.length}-ның ${n}-і орындалды. ${t("The AI answers clients using only what you add here.")}`
      : `${n} of ${list.length} done. ${t("The AI answers clients using only what you add here.")}`;
  const title = n === 0
    ? `${t("Welcome")}${first ? ", " + esc(first) : ""}! ${t("Let's set up")} ${businessName}`
    : `${t("Finish setting up")} ${businessName}`;
  // The demo is a barbershop in Almaty with prices in tenge, so it only makes sense for a tenge business.
  const demo = meta.features?.demo_reset && businessCurrency() === "KZT";
  return `<section class="onb" aria-label="Getting started">
  <button class="x" type="button" data-onbhide aria-label="Hide getting started">×</button>
  <h2>${title}</h2>
  <p class="lead">${progress}</p>
  <div class="bar" role="progressbar" aria-label="${t("Setup progress")}" aria-valuemin="0" aria-valuemax="${list.length}" aria-valuenow="${n}"><i style="width:${Math.round((100 * n) / list.length)}%"></i></div>
  <div class="onb-steps">${list
    .map((s, i) => `<button type="button" class="onb-step ${s.done ? "done" : ""}" ${s.go ? `data-go="${s.go}"` : `data-act="${s.act}"`}><span class="n">${s.done ? "✓" : i + 1}</span><span><b>${s.t}</b><span>${s.d}</span></span></button>`)
    .join("")}</div>
  <div class="onb-foot">Have a price list, a staff schedule or a client list in Excel, Word or PDF? <button class="btn sm" type="button" data-act="import">Import it</button>${demo ? ` Want to look around first? <button class="btn sm" type="button" data-act="resetDemo">Load the demo barbershop</button>` : ""}</div>
</section>`;
}

document.addEventListener("click", (e) => {
  if (!e.target.closest("[data-onbhide]")) return;
  hiddenNow = true;
  try {
    localStorage.setItem(hideKey(), "1");
  } catch {
    /* storage blocked: hidden until the page reloads */
  }
  render();
});

/* ---------- the page ---------- */

function greeting() {
  const h = nowLocal().getHours();
  const part = h >= 5 && h < 12 ? "Good morning" : h >= 12 && h < 18 ? "Good afternoon" : "Good evening";
  const first = (meta.user?.full_name || "").trim().split(/\s+/)[0];
  return first ? `${t(part)}, ${first}` : t(part);
}

/** Which panel this person gets: from the server's matrix (/auth/me), the owner's without sign-in. */
const kind = () => meta.user?.dashboard ?? (meta.user?.role ? null : "owner");

const SUB = { owner: "The whole business at a glance", admin: "Your day at the front desk", master: "Your clients and your day" };

export const dashboard = {
  head() {
    const n = nowLocal();
    const date = formatDate(n, { weekday: "long", month: "long", day: true });
    const k = kind();
    const businessName = esc(biz().name || t("your business"));
    const subtitle = `${date} · ${k === "master" ? t(SUB.master) : businessName}`;
    return head(greeting(), subtitle);
  },
  body() {
    const k = kind();
    if (!k) return "";
    const st = panelData(k);
    if (st.error) return failed(st.error);
    if (!st.data) return skeleton(k === "master" ? ["hero", "two"] : k === "admin" ? ["wide", "two"] : ["kpis", "two", "two"]);
    if (k === "owner") return ownerPanel(st.data, gettingStarted());
    if (k === "admin") return adminPanel(st.data);
    return masterPanel(st.data);
  },
};

/* ---------- quick actions that need more than a link ---------- */

/** Owner: download the report of a period as CSV (opens in Excel). */
function exportModal() {
  const today = nowLocal();
  const ymdOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const from = `${ymdOf(today).slice(0, 8)}01`;
  modal(
      t("Export report"),
      `<div class="frow"><div class="f"><label for="ex_from">${t("From")}</label><input id="ex_from" type="date" value="${from}"></div><div class="f"><label for="ex_to">${t("To")}</label><input id="ex_to" type="date" value="${ymdOf(today)}"></div></div><p class="small muted" style="margin:0">${t("Every visit of the period with its status and price. Revenue counts completed visits only. The file opens in Excel.")}</p>`,
      `<span style="flex:1"></span><button class="btn" data-close>${t("Cancel")}</button><button class="btn create" id="ex_go">${t("Download CSV")}</button>`,
  );
}

async function download() {
  const from = document.getElementById("ex_from")?.value;
  const to = document.getElementById("ex_to")?.value;
  if (!from || !to || from > to) return toast(t("Pick a period: the start must not be after the end."));
  const btn = document.getElementById("ex_go");
  btn.disabled = true;
  try {
    const res = await fetch(`/api/reports/export?from=${from}&to=${to}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || `Request failed (${res.status})`);
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement("a"), { href: url, download: `voronix-report-${from}-${to}.csv` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    closeModal();
    toast(t("Report downloaded"));
  } catch (e) {
    toast(e.message === "Failed to fetch" ? t("No connection to the server") : e.message);
    btn.disabled = false;
  }
}

document.addEventListener("click", (e) => {
  if (e.target.closest("[data-dashexport]")) return exportModal();
  if (e.target.closest("#ex_go")) return download();
  if (e.target.closest("[data-dashinvite]")) return openInvite();
  if (e.target.closest("[data-dashsearch]")) {
    const s = document.getElementById("gsearch");
    s?.focus();
    s?.scrollIntoView({ block: "center" });
    return;
  }
  const arrived = e.target.closest("[data-dasharrived]");
  if (arrived) {
    arrived.disabled = true;
    api
      .post(`/master/visits/${arrived.dataset.dasharrived}/arrived`)
      .then(() => toast(t("Marked: client arrived")))
      .catch((err) => {
        toast(err.message);
        arrived.disabled = false;
      });
  }
});
