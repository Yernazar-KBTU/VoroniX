// Owner's live demo: a button that sends up to 100 virtual clients into the chats.
// They write like people (price, day, time, name and phone), the AI answers and books,
// and this card counts it live. The chats and the calendar fill up through the usual
// Server-Sent Events. "Clear" removes the virtual clients afterwards.

import { api } from "../../api.js";
import { t } from "../../i18n.js";
import { esc, toast } from "../../util.js";

let st = null;
let timer = null;
let busy = false;
let loaded = false;
let pending = false;

const ms = (x) => (x == null ? "—" : x < 1000 ? `${x} ms` : `${(x / 1000).toFixed(1).replace(".", ",")} s`);
const ICON = { start: "→", booked: "✓", handoff: "!", fail: "×", retry: "↻" };

function draw() {
  const box = document.getElementById("simCard");
  if (box) box.innerHTML = inner();
}

async function poll() {
  pending = true;
  try {
    st = await api.get("/demo/simulation");
  } catch {
    /* keep the last numbers on screen */
  }
  loaded = true;
  pending = false;
  draw();
  clearTimeout(timer);
  if (st?.running) timer = setTimeout(poll, 1000);
}

function inner() {
  if (!loaded) {
    if (!pending) queueMicrotask(poll);
    return `<p class="muted small" style="margin:0">${t("Loading…")}</p>`;
  }
  const running = Boolean(st?.running);
  const total = st?.total ?? 100;
  const done = st ? st.booked + st.handoff + st.failed : 0;
  const pctOf = (n) => `${Math.round((100 * n) / Math.max(1, total))}%`;
  const controls = running
    ? `<button class="btn" type="button" data-sim="stop">${t("Stop")}</button>`
    : `<label class="sim-n"><span>${t("How many clients")}</span><select id="simCount">${[10, 25, 50, 100].map((n) => `<option value="${n}" ${n === 100 ? "selected" : ""}>${n}</option>`).join("")}</select></label>
       <button class="btn create" type="button" data-sim="start" ${busy ? "disabled" : ""}>${t("Start simulation")}</button>
       ${st ? `<button class="btn" type="button" data-sim="clear" ${busy ? "disabled" : ""}>${t("Clear test clients")}</button>` : ""}`;
  const stats = st
    ? `<div class="sim-bar" role="progressbar" aria-label="${t("Progress")}" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}">
        <i class="ok" style="width:${pctOf(st.booked)}"></i><i class="hand" style="width:${pctOf(st.handoff)}"></i><i class="bad" style="width:${pctOf(st.failed)}"></i><i class="live" style="width:${pctOf(st.in_dialog)}"></i>
      </div>
      <div class="sim-nums">
        <div><b>${st.arrived}/${total}</b><span>${t("Clients wrote")}</span></div>
        <div><b>${st.in_dialog}</b><span>${t("In dialog now")}</span></div>
        <div class="ok"><b>${st.booked}</b><span>${t("Booked a visit")}</span></div>
        <div><b>${st.handoff}</b><span>${t("To administrator")}</span></div>
        <div><b>${st.retries}</b><span>${t("Time taken, picked another")}</span></div>
        <div><b>${ms(st.avg_reply_ms)}</b><span>${t("Average AI reply")}</span></div>
      </div>
      <ul class="sim-log">${st.events
        .slice(0, 8)
        .map((e) => `<li class="${e.kind}"><span class="i">${ICON[e.kind] ?? "·"}</span><b>${esc(e.who)}</b><span class="muted">${esc(e.messenger)}</span><span class="ell">${esc(t(e.text))}</span></li>`)
        .join("")}</ul>
      ${!running && st.finished_at ? `<p class="small muted" style="margin:8px 0 0">${t("Finished.")} ${st.booked} ${t("of")} ${total} ${t("clients booked a visit")}; p95 ${ms(st.p95_reply_ms)}.</p>` : ""}`
    : `<p class="small muted" style="margin:0 0 4px">${t("Virtual clients write to the chats like real people: they ask the price, pick a day and a time, give a name and a phone. The AI answers and books them; watch Chats and the Calendar fill up. Nothing is sent outside the CRM.")}</p>`;
  return `<div class="sim-ctl">${controls}</div>${stats}`;
}

export function simulationCard() {
  return `<section class="panel dsec sim" data-testid="simulation"><div class="ph"><h3>${t("Live demo: virtual clients")}</h3><span class="grow"></span>${st?.running ? `<span class="sim-live">${t("Live")}</span>` : ""}</div><div class="pad" id="simCard">${inner()}</div></section>`;
}

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-sim]");
  if (!b || busy) return;
  const what = b.dataset.sim;
  busy = true;
  draw();
  try {
    if (what === "start") {
      const n = Number(document.getElementById("simCount")?.value || 100);
      st = await api.post("/demo/simulation", { clients: n, spread_seconds: n >= 50 ? 120 : 60 });
      toast(t("Simulation started"));
    } else if (what === "stop") {
      st = await api.post("/demo/simulation/stop");
    } else if (what === "clear") {
      const r = await api.del("/demo/simulation");
      st = null;
      toast(`${t("Removed")}: ${r.conversations} ${t("chats removed")}, ${r.appointments} ${t("visits removed")}, ${r.clients} ${t("client cards removed")}`);
    }
  } catch (err) {
    toast(err.message);
  } finally {
    busy = false;
    draw();
    clearTimeout(timer);
    if (st?.running) timer = setTimeout(poll, 1000);
  }
});
