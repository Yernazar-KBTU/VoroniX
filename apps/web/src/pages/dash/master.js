// The master's start panel, made for a phone: the next client large, the
// day in time order with the buttons a master needs (arrived, done, no-show,
// note), the week, days off and the master's own month. Only the master's own
// visits and clients: the server sends nothing else. Data: /api/dashboard/master.

import { api } from "../../api.js";
import { t } from "../../i18n.js";
import { closeModal, modal } from "../../ui.js";
import { $, pill, toast } from "../../util.js";
import { dayLabel, duration, empty, esc, money, plural, refreshPanel, section, svg } from "./common.js";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const open = (v) => v.status === "Booked" || v.status === "Confirmed";
const mins = (hhmm) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);

/** The buttons for one visit; which ones depend on where the visit is. */
function buttons(v, now, big = false) {
  if (!open(v)) return "";
  const started = mins(v.start) <= mins(now);
  const cls = big ? "btn" : "btn sm";
  const out = [];
  if (!v.arrived) out.push(`<button class="${cls}" data-mv="arrived|${esc(v.id)}">${svg("door")}${t("Client arrived")}</button>`);
  // The database allows closing a visit only once its time has come.
  if (started) out.push(`<button class="${cls} create" data-mv="complete|${esc(v.id)}">${svg("check")}${t("Finish visit")}</button>`);
  if (!v.arrived && started) out.push(`<button class="${cls} danger" data-mv="no-show|${esc(v.id)}">${svg("noshow")}${t("No-show")}</button>`);
  out.push(`<button class="${cls}" data-mvnote="${esc(v.id)}">${svg("note")}${t("Note")}</button>`);
  return out.join("");
}

function nextCard(d) {
  const n = d.next;
  if (!n) {
    const done = d.today.filter((v) => v.status === "Completed").length;
    return `<section class="panel nextc empty-n" data-testid="master-next"><div class="nextc-h"><span>${t("Next client")}</span></div><div class="pad">${empty(d.today.length ? "No more clients today" : "No visits today", d.today.length ? `${t("Visits finished today")}: ${done}` : "New bookings appear here at once.")}</div></section>`;
  }
  const status = n.arrived ? `<span class="pill Confirmed">${t("In the chair")}</span>` : pill(n.status);
  return `<section class="panel nextc" data-testid="master-next">
    <div class="nextc-h"><span>${t(n.arrived ? "Client in the chair" : "Next client")}</span>${status}</div>
    <div class="nextc-b">
      <div class="nextc-time"><b>${esc(n.start)}</b><span>${t("until")} ${esc(n.end)}</span></div>
      <div class="nextc-who"><h2>${esc(n.client)}</h2><div class="muted">${esc(n.service)} · ${duration(mins(n.end) - mins(n.start))}</div>
        <div class="muted small">${n.completed_visits ? `${t("Visits with you")}: ${n.completed_visits}` : t("First visit with you")}</div></div>
    </div>
    <div class="nextc-notes"><span class="lbl">${svg("note")}${t("Notes")}</span>${n.notes ? `<p>${esc(n.notes)}</p>` : `<p class="muted">${t("No notes yet. Add what matters for the next visit.")}</p>`}</div>
    ${n.history.length ? `<div class="nextc-hist"><span class="lbl">${svg("history")}${t("Previous visits with you")}</span>${n.history.map((h) => `<div class="hrow"><span>${esc(dayLabel(h.date, { day: "numeric", month: "short", year: "numeric" }))}</span><span class="ell">${esc(h.service)}</span>${pill(h.status)}</div>`).join("")}</div>` : ""}
    <div class="nextc-a">${buttons(n, d.clock.now.slice(11), true)}</div>
  </section>`;
}

function todayList(d) {
  if (!d.today.length) return empty("No visits today", "When a client books with you, the visit shows here.");
  const now = d.clock.now.slice(11);
  return `<div class="list mday">${d.today
    .map((v) => {
      const past = !open(v);
      const current = d.next && d.next.id === v.id;
      return `<div class="li md ${past ? "past" : ""} ${current ? "cur" : ""}"><span class="md-t"><b>${esc(v.start)}</b><span class="muted small">${esc(v.end)}</span></span><div class="grow"><div class="ell"><b>${esc(v.client)}</b></div><div class="muted small ell">${esc(v.service)}</div></div>${v.arrived && open(v) ? `<span class="pill Confirmed">${t("Arrived")}</span>` : pill(v.status)}<div class="md-a">${buttons(v, now)}</div></div>`;
    })
    .join("")}</div>`;
}

function week(d) {
  return `<div class="wk">${d.week
    .map((w, i) => {
      const label = i === 0 ? t("Today") : esc(dayLabel(w.date, { weekday: "short", day: "numeric", month: "short" }));
      if (!w.working) return `<div class="wd off"><div class="wd-h"><b>${label}</b><span class="pill">${t("Day off")}</span></div></div>`;
      return `<div class="wd"><div class="wd-h"><b>${label}</b><span class="muted small">${esc(w.work_start)}–${esc(w.work_end)}</span></div><div class="wd-v">${
        w.visits.length ? w.visits.map((v) => `<span class="wv" title="${esc(v.client)} · ${esc(v.service)}">${esc(v.start)} <span class="muted">${esc(v.service)}</span></span>`).join("") : `<span class="muted small">${t("No bookings yet")}</span>`
      }</div></div>`;
    })
    .join("")}</div>`;
}

function month(d) {
  const m = d.month;
  return `<div class="mini4">
    <div><span class="muted small">${t("My clients")}</span><b>${m.clients}</b></div>
    <div><span class="muted small">${t("Visits done")}</span><b>${m.visits}</b></div>
    <div><span class="muted small">${t("My revenue")}</span><b>${money(m.earned)}</b></div>
    <div><span class="muted small">${t("No-shows")}</span><b>${m.no_shows}</b></div>
  </div>`;
}

export function masterPanel(d) {
  const off = d.days_off.map((x) => t(DAY_NAMES[x])).join(", ");
  const left = d.today.filter(open).length;
  return `<div class="dash master" data-testid="dash-master">
  <div class="dgrid m2">
    <div class="mcol">
      ${nextCard(d)}
      ${section("My day", todayList(d), { id: "master-today", extra: `<span class="muted small">${plural(left, "visit")} ${t("left")}</span>` })}
    </div>
    <div class="mcol">
      ${section("My month", month(d), { extra: `<span class="muted small">${esc(dayLabel(d.clock.today, { month: "long", year: "numeric" }))}</span>` })}
      ${section("My week", week(d), { extra: `<button class="btn sm" data-go="calendar">${t("Calendar")}</button>` })}
      <div class="panel pad doff"><span class="lbl">${svg("calendar")}${t("Days off")}</span><b>${off ? esc(off) : t("No regular days off")}</b><span class="muted small">${t("Working hours")}: ${esc(d.me.work_start)}–${esc(d.me.work_end)}</span></div>
    </div>
  </div>
</div>`;
}

/* ---------- actions ---------- */

const DONE = { arrived: "Marked: client arrived", complete: "Visit finished", "no-show": "Marked as no-show" };

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-mv]");
  if (b) {
    const [what, id] = b.dataset.mv.split("|");
    b.disabled = true;
    try {
      await api.post(`/master/visits/${id}/${what}`);
      toast(t(DONE[what]));
      await refreshPanel();
    } catch (err) {
      toast(err.message);
      b.disabled = false;
    }
    return;
  }
  const n = e.target.closest("[data-mvnote]");
  if (n) {
    modal(
      t("Note to the client"),
      `<div class="f"><label for="mv_note">${t("What should you remember next time?")}</label><textarea id="mv_note" maxlength="500" rows="4"></textarea></div><p class="small muted" style="margin:0">${t("The note is added to the client card with today's date and your name.")}</p>`,
      `<span style="flex:1"></span><button class="btn" data-close>${t("Cancel")}</button><button class="btn create" id="mv_save" data-visit="${esc(n.dataset.mvnote)}">${t("Save")}</button>`,
    );
    return;
  }
  const save = e.target.closest("#mv_save");
  if (save) {
    const text = $("#mv_note")?.value.trim();
    if (!text) return toast(t("Write the note first"));
    save.disabled = true;
    try {
      await api.post(`/master/visits/${save.dataset.visit}/note`, { text });
      closeModal();
      toast(t("Note saved"));
      await refreshPanel();
    } catch (err) {
      toast(err.message);
      save.disabled = false;
    }
  }
});
