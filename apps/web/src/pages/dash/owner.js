// The owner's start panel: the business as a whole. Money, bookings, clients,
// no-shows, the last 30 days, how busy the masters are, what the AI did, who
// works today and the audit log. All figures come from /api/dashboard/owner.

import { t } from "../../i18n.js";
import { simulationCard } from "./simulation.js";
import { action, day, dayLabel, delta, deltaPoints, empty, esc, initials, money, pct, plural, section, svg } from "./common.js";

const ui = { period: "today" };

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-kpiperiod]");
  if (!b) return;
  ui.period = b.dataset.kpiperiod;
  document.querySelectorAll("[data-kpiperiod]").forEach((x) => x.classList.toggle("on", x === b));
  const box = document.getElementById("ownerKpis");
  if (box && last) box.innerHTML = kpiCards(last);
});

let last = null;

function kpiCards(d) {
  const k = d.kpis[ui.period];
  const avg = k.completed ? Math.round(k.revenue / k.completed) : 0;
  const prevAvg = k.prev_completed ? Math.round(k.prev_revenue / k.prev_completed) : 0;
  const nsr = pct(k.no_shows, k.completed + k.no_shows);
  const prevNsr = pct(k.prev_no_shows, k.prev_completed + k.prev_no_shows);
  const card = (icon, label, value, sub, chip, id) =>
    `<div class="kpi dk" data-testid="${id}"><span class="ki">${svg(icon)}</span><span class="k">${t(label)}</span><span class="v">${value}</span><span class="s">${chip}<span class="ell">${sub}</span></span></div>`;
  const vs = t(ui.period === "today" ? "vs yesterday" : ui.period === "week" ? "vs last week" : "vs last month");
  return [
    card("money", "Revenue", money(k.revenue), vs, delta(k.revenue, k.prev_revenue), "kpi-revenue"),
    card("calendar", "New bookings", String(k.bookings), vs, delta(k.bookings, k.prev_bookings), "kpi-bookings"),
    card("userplus", "New clients", String(k.new_clients), vs, delta(k.new_clients, k.prev_new_clients), "kpi-clients"),
    card("receipt", "Average check", money(avg), plural(k.completed, "visit"), delta(avg, prevAvg), "kpi-check"),
    card("noshow", "No-show rate", `${nsr}%`, `${k.no_shows} ${t("of")} ${k.completed + k.no_shows}`, k.completed + k.no_shows + k.prev_completed + k.prev_no_shows ? deltaPoints(nsr, prevNsr) : "", "kpi-noshow"),
  ].join("");
}

function revenueChart(rows) {
  const max = Math.max(1, ...rows.map((r) => r.revenue));
  const total = rows.reduce((s, r) => s + r.revenue, 0);
  const best = rows.reduce((b, r) => (r.revenue > b.revenue ? r : b), rows[0]);
  if (!total) return empty("No revenue in the last 30 days", "Completed visits appear here as soon as masters close them.");
  // Gridlines at a round step, so the scale reads at a glance.
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / step) * step;
  return `<div class="pad">
    <div class="rc-sum"><div><span class="muted small">${t("30 days")}</span><b>${money(total)}</b></div><div><span class="muted small">${t("Best day")}</span><b>${money(best.revenue)}</b><span class="muted small"> · ${esc(dayLabel(best.day, { day: "numeric", month: "short" }))}</span></div></div>
    <div class="rc" role="img" aria-label="${t("Revenue, last 30 days")}">
      <div class="rc-y"><span>${money(top)}</span><span>${money(top / 2)}</span><span>0</span></div>
      <div class="rc-bars">${rows
        .map((r) => {
          const d = day(r.day);
          const wk = d.getDay() === 0 || d.getDay() === 6 ? " we" : "";
          return `<div class="rc-b${wk}" tabindex="0" style="--h:${Math.max(r.revenue ? 2 : 0, Math.round((100 * r.revenue) / top))}%"><span class="rc-tip"><b>${money(r.revenue)}</b>${esc(dayLabel(r.day, { weekday: "short", day: "numeric", month: "short" }))} · ${plural(r.visits, "visit")}</span></div>`;
        })
        .join("")}</div>
    </div>
    <div class="rc-x muted small"><span>${esc(dayLabel(rows[0].day, { day: "numeric", month: "short" }))}</span><span>${esc(dayLabel(rows[14].day, { day: "numeric", month: "short" }))}</span><span>${t("Today")}</span></div>
  </div>`;
}

function topServices(rows) {
  if (!rows.length) return empty("No completed visits yet", "The most profitable services of the last 30 days show here.");
  const max = Math.max(...rows.map((r) => r.revenue));
  return `<div class="pad rank">${rows
    .map((r, i) => `<div class="rk"><span class="rk-n">${i + 1}</span><div class="rk-b"><div class="rk-t"><b class="ell">${esc(r.name)}</b><span class="nowrap">${money(r.revenue)}</span></div><div class="hb"><i style="width:${pct(r.revenue, max)}%"></i></div><span class="muted small">${plural(r.visits, "visit")}</span></div></div>`)
    .join("")}</div>`;
}

function utilization(rows) {
  if (!rows.length) return empty("No active masters", "Add staff with working hours to see how busy they are.");
  return `<div class="pad rank">${rows
    .map((r) => `<div class="rk"><span class="av sm">${esc(initials(r.full_name))}</span><div class="rk-b"><div class="rk-t"><b class="ell">${esc(r.full_name)}</b><span class="nowrap"><b>${r.pct}%</b></span></div><div class="hb ${r.pct >= 85 ? "hot" : r.pct < 35 ? "low" : ""}"><i style="width:${r.pct}%"></i></div><span class="muted small">${t("booked")} ${Math.round(r.booked_min / 60)} ${t("h")} ${t("of")} ${Math.round(r.capacity_min / 60)} ${t("h")}</span></div></div>`)
    .join("")}</div>`;
}

function aiBlock(ai) {
  const share = pct(ai.closed_by_ai, ai.chats);
  return `<div class="pad">
    <div class="ai-share"><div class="ai-ring" style="--p:${share}"><b>${share}%</b></div><div><b>${t("of chats closed by the AI alone")}</b><span class="muted small">${ai.closed_by_ai} ${t("of")} ${plural(ai.chats, "chat")} · ${t("30 days")}</span></div></div>
    <div class="mini3">
      <div><span class="muted small">${t("Chats closed by AI")}</span><b>${ai.closed_by_ai}</b></div>
      <div><span class="muted small">${t("Bookings made by AI")}</span><b>${ai.booked_by_ai}</b></div>
      <div><span class="muted small">${t("Handed to a person")}</span><b>${ai.handed_to_human}</b></div>
    </div>
  </div>`;
}

function teamToday(rows) {
  if (!rows.length) return empty("Nobody works today", "Working days are set on each staff card.");
  return `<div class="list">${rows
    .map((m) => `<div class="li"><span class="av">${esc(initials(m.full_name))}</span><div class="grow"><div class="ell"><b>${esc(m.full_name)}</b></div><div class="muted small ell">${esc(m.work_start)}–${esc(m.work_end)}${m.specialization ? " · " + esc(m.specialization) : ""}</div></div><div class="ta-r"><b>${plural(m.visits, "visit")}</b><div class="muted small">${m.next_at ? `${t("next")} ${esc(m.next_at)}` : t("no more today")}</div></div></div>`)
    .join("")}</div>`;
}

function rating(rows) {
  if (!rows.length || !rows.some((r) => r.revenue)) return empty("No revenue this month yet", "Masters are ranked by the revenue of their completed visits.");
  return `<div class="list">${rows
    .map((m, i) => `<div class="li"><span class="medal m${i + 1}">${i + 1}</span><div class="grow"><div class="ell"><b>${esc(m.full_name)}</b></div><div class="muted small">${plural(m.visits, "visit")}</div></div><b class="nowrap">${money(m.revenue)}</b></div>`)
    .join("")}</div>`;
}

const ROLE = { owner: "Owner", admin: "Administrator", accountant: "Accountant", master: "Master", staff: "Administrator" };
/** One short phrase per kind of change, so every language reads naturally. */
const PHRASE = {
  created: { appointments: "New visit", clients: "New client", payments: "New payment", users: "Invited to the team" },
  deleted: { appointments: "Visit deleted", clients: "Client deleted", payments: "Payment deleted", users: "Access removed" },
  updated: { appointments: "Visit changed", clients: "Client card changed", payments: "Payment changed", users: "Team member changed" },
  status: { appointments: "Visit status", payments: "Payment status" },
};

function auditText(a) {
  const name = a.name ? ` <b>${esc(a.name)}</b>` : "";
  const id = a.entity === "users" ? "" : ` <span class="code">${esc(a.record_id)}</span>`;
  const change = (from, to) => `: ${esc(from)} → ${esc(to)}`;
  switch (a.action) {
    case "role":
      return `${t("Role changed")}${name}${change(t(ROLE[a.from] || a.from), t(ROLE[a.to] || a.to))}`;
    case "invited":
      return `${t("Invited to the team")}${name} · ${esc(t(ROLE[a.to] || a.to))}`;
    case "cancelled":
      return `${t("Visit cancelled")}${id}${name}`;
    case "arrived":
      return `${t("Client arrived")}${id}${name}`;
    case "status":
      return `${t(PHRASE.status[a.entity] || "Status")}${id}${name}${change(t(a.from), t(a.to))}`;
    default:
      return `${t(PHRASE[a.action]?.[a.entity] || "Record changed")}${id}${name}`;
  }
}

function audit(rows) {
  if (!rows.length) return empty("The log is empty", "Role changes, cancelled visits and deleted clients appear here with who did it and when.");
  return `<div class="list audit">${rows
    .map((a) => `<div class="li"><span class="aud-i ${a.action}">${svg(a.action === "role" || a.action === "invited" ? "role" : a.action === "deleted" || a.action === "cancelled" ? "noshow" : a.entity === "payments" ? "money" : "history")}</span><div class="grow"><div class="aud-t">${auditText(a)}</div><div class="muted small">${a.actor ? `${esc(a.actor.name)} · ${esc(t(ROLE[a.actor.role] || a.actor.role))}` : t("System or AI")}</div></div><span class="muted small nowrap">${esc(`${a.at.slice(8, 10)}.${a.at.slice(5, 7)} ${a.at.slice(11, 16)}`)}</span></div>`)
    .join("")}</div>`;
}

export function ownerPanel(d, gettingStarted) {
  last = d;
  const tabs = ["today", "week", "month"]
    .map((p) => `<button type="button" data-kpiperiod="${p}" class="${ui.period === p ? "on" : ""}">${t(p === "today" ? "Today" : p === "week" ? "This week" : "This month")}</button>`)
    .join("");
  return `<div class="dash owner" data-testid="dash-owner">
  ${gettingStarted}
  <div class="qa-row">
    ${action("userplus", "Invite staff", 'data-dashinvite="1"')}
    ${action("role", "Change a role", 'data-go="team"')}
    ${action("settings", "Business setup", 'data-go="business"')}
    ${action("download", "Export report", 'data-dashexport="1"')}
  </div>
  ${simulationCard()}
  <div class="dhead"><h2>${t("Key figures")}</h2><div class="tabs seg" role="tablist" aria-label="${t("Period")}">${tabs}</div></div>
  <div class="dgrid k5" id="ownerKpis">${kpiCards(d)}</div>
  <div class="dgrid d2">
    ${section("Revenue, last 30 days", revenueChart(d.revenue_30d), { id: "revenue-chart" })}
    ${section("Top services", topServices(d.top_services), { extra: `<span class="muted small">${t("30 days")}</span>` })}
  </div>
  <div class="dgrid d2">
    ${section("Master workload", utilization(d.utilization), { extra: `<span class="muted small">${t("This week")}</span>` })}
    ${section("AI administrator", aiBlock(d.ai), { extra: `<button class="btn sm" data-go="inbox">${t("Open chats")}</button>` })}
  </div>
  <div class="dgrid d2 even">
    ${section("Working today", teamToday(d.working_today), { extra: `<button class="btn sm" data-go="calendar">${t("Calendar")}</button>` })}
    ${section("Masters by revenue", rating(d.rating), { extra: `<span class="muted small">${t("This month")}</span>` })}
  </div>
  ${section("Audit log", audit(d.audit), { id: "audit-log", extra: `<span class="muted small">${t("Who did what and when")}</span>` })}
</div>`;
}
