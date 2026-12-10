// The administrator's start panel: today's schedule by master with the free
// windows, chats that need a person, and the to-do list of the day. No money
// of the business and no business setup here. Data: /api/dashboard/admin.

import { t } from "../../i18n.js";
import { fmtAt, msIcon, pill } from "../../util.js";
import { action, duration, empty, esc, initials, plural, section, svg } from "./common.js";

function visitCard(v) {
  return `<button type="button" class="sv ${esc(v.status)}${v.arrived ? " arrived" : ""}" data-appt="${esc(v.id)}">
    <span class="sv-t">${esc(v.start)}–${esc(v.end)}</span>
    <b class="ell">${esc(v.client)}</b>
    <span class="ell muted small">${esc(v.service)}</span>
    <span class="sv-s">${v.arrived && v.status !== "Completed" ? `<span class="pill Confirmed">${t("Arrived")}</span>` : pill(v.status)}</span>
  </button>`;
}

function freeCard(masterId, today, f) {
  return `<button type="button" class="sv free" data-newat="${esc(masterId)}|${esc(today)} ${esc(f.from)}">
    <span class="sv-t">${esc(f.from)}–${esc(f.to)}</span>
    <span class="free-l">${svg("plus")}${t("Free")} · ${duration(f.minutes)}</span>
  </button>`;
}

function schedule(d) {
  if (!d.schedule.length && !d.other_visits.length) return empty("Nobody works today", "Working days are set on each staff card.");
  const cols = d.schedule.map((m) => {
    // Visits and free windows in time order.
    const items = [...m.visits.map((v) => ({ at: v.start, html: visitCard(v) })), ...m.free.map((f) => ({ at: f.from, html: freeCard(m.id, d.clock.today, f) }))].sort((a, b) => (a.at < b.at ? -1 : 1));
    const freeMin = m.free.reduce((s, f) => s + f.minutes, 0);
    return `<div class="scol"><div class="scol-h"><span class="av sm">${esc(initials(m.full_name))}</span><div class="grow"><b class="ell">${esc(m.full_name)}</b><span class="muted small">${esc(m.work_start)}–${esc(m.work_end)} · ${plural(m.visits.length, "visit")}</span></div>${freeMin ? `<span class="pill Paid" title="${t("Free time left today")}">${duration(freeMin)}</span>` : `<span class="pill">${t("Full")}</span>`}</div>
      <div class="scol-b">${items.map((x) => x.html).join("") || `<div class="muted small pad">${t("No visits")}</div>`}</div></div>`;
  });
  if (d.other_visits.length)
    cols.push(`<div class="scol"><div class="scol-h"><div class="grow"><b>${t("Outside the work schedule")}</b><span class="muted small">${plural(d.other_visits.length, "visit")}</span></div></div><div class="scol-b">${d.other_visits.map(visitCard).join("")}</div></div>`);
  return `<div class="sched" data-testid="admin-schedule">${cols.join("")}</div>`;
}

function inbox(rows) {
  if (!rows.length) return empty("No chats waiting", "New messages from Telegram, WhatsApp and Instagram appear here.");
  return `<div class="list">${rows
    .map(
      (c) => `<button type="button" class="li click ib" data-openconv="${esc(c.id)}">${msIcon(c.messenger)}<div class="grow"><div class="ib-h"><b class="ell">${esc(c.contact)}</b><span class="muted small nowrap">${esc(fmtAt(c.last_at))}</span></div><div class="muted small ell">${c.last_from === "ai" ? `<span class="ib-who">${t("AI")}:</span> ` : ""}${esc(c.last_text)}</div></div>${
        c.state === "human" ? `<span class="pill human">${t("Waiting for a person")}</span>` : `<span class="pill ai">${t("AI answered")}</span>`
      }</button>`,
    )
    .join("")}</div>`;
}

const when = (s) => esc(s.slice(5, 10).split("-").reverse().join(".") + " " + s.slice(11));
const tel = (p) => (p ? `<a class="btn sm" href="tel:${esc(p.replace(/[^\d+]/g, ""))}">${svg("phone")}${esc(p)}</a>` : `<span class="muted small">${t("No phone")}</span>`);

function taskGroup(title, rows, render, hint) {
  return `<div class="tg"><div class="lgrp">${t(title)} <span class="cnt">${rows.length}</span></div>${rows.length ? rows.map(render).join("") : `<div class="tg-e muted small">${t(hint)}</div>`}</div>`;
}

function tasks(tk) {
  const row = (a, buttons) => `<div class="li task"><div class="grow"><div class="ell"><b>${esc(a.client)}</b> · ${esc(a.service)}</div><div class="muted small ell">${when(a.start_datetime)} · ${esc(a.master)}</div></div><div class="task-b">${buttons}</div></div>`;
  const total = tk.confirm.length + tk.callbacks.length + tk.reminders.length + tk.late.length;
  return `<div class="tasks" data-testid="admin-tasks">
    ${taskGroup("Clients not shown up", tk.late, (a) => row(a, `<button class="btn sm" data-dasharrived="${esc(a.id)}">${t("Arrived")}</button><button class="btn sm danger" data-setst="${esc(a.id)}|No-show">${t("No-show")}</button>`), tk.no_shows_today ? `${t("No-shows marked today")}: ${tk.no_shows_today}` : "Everyone came on time so far.")}
    ${taskGroup("Confirm bookings", tk.confirm, (a) => row(a, `${tel(a.phone)}<button class="btn sm" data-setst="${esc(a.id)}|Confirmed">${t("Confirm")}</button>`), "All bookings until tomorrow evening are confirmed.")}
    ${taskGroup("Call back", tk.callbacks, (a) => row(a, `<span class="pill ${esc(a.status)}">${t(a.status)}</span>${tel(a.phone)}<button class="btn sm" data-bookfor="${esc(a.client_id)}">${t("Book again")}</button>`), "Nobody to call back: clients who cancelled or missed a visit have booked again.")}
    ${taskGroup("Reminders", tk.reminders, (a) => row(a, `${tel(a.phone)}<button class="btn sm" data-appt="${esc(a.id)}">${t("Open")}</button>`), "Every visit in the next 24 hours has a reminder.")}
    ${total ? "" : `<div class="tg-done">${svg("check")}${t("Everything is done for now")}</div>`}
  </div>`;
}

export function adminPanel(d) {
  const waiting = d.inbox.filter((c) => c.state === "human").length;
  return `<div class="dash admin" data-testid="dash-admin">
  <div class="qa-row">
    ${action("plus", "New booking", 'data-act="newAppt"')}
    ${action("userplus", "New client", 'data-act="newClient"')}
    ${action("search", "Find a client", 'data-dashsearch="1"')}
    ${action("upload", "Import data", 'data-act="import"')}
  </div>
  ${section("Today's schedule", schedule(d), { cls: "wide", extra: `<span class="muted small">${t("Tap a free window to book it")}</span><button class="btn sm" data-go="calendar">${t("Calendar")}</button>` })}
  <div class="dgrid d2 even">
    ${section("Incoming chats", inbox(d.inbox), { id: "admin-inbox", extra: `${waiting ? `<span class="pill human">${waiting} ${t("waiting")}</span>` : ""}<button class="btn sm" data-go="inbox">${t("All chats")}</button>` })}
    ${section("Tasks for today", tasks(d.tasks))}
  </div>
</div>`;
}
