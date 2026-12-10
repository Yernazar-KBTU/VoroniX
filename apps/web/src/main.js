// Entry point: sign in, load the business's data once, then stay in sync with
// the server over SSE.

import "./styles.css";
import "./theme-ocean.css";
import "./dashboards.css";
import "./modals.js";
import { api, subscribe } from "./api.js";
import { showAuth } from "./auth.js";
import { logoMark } from "./logo.js";
import { aiBusy, loadAll, meta, reload } from "./store.js";
import { firstPage, initChrome, render, renderTyping, scheduleRender, ui } from "./ui.js";
import { PAGES } from "./pages/index.js";
import { panelChanged } from "./pages/dash/common.js";
import { $, esc, setBusinessPlace } from "./util.js";
import { initLanguageControl, localize, t } from "./i18n.js";

const SIGN_OUT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3"/></svg>';

/** Who answers clients right now, and whether the live connection is up. */
function setStatus() {
  $("#modeChip").hidden = meta.online;
  const claude = String(meta.aiEngine).startsWith("claude"); // "claude:<model>" or "offline-rules"
  const gemini = String(meta.aiEngine).startsWith("gemini");
  const v = meta.voronix;
  const externalAi = claude || gemini;
  const down = !externalAi && v.state === "down";
  $("#aiState .led").classList.toggle("off", !externalAi && v.state !== "ok");
  $("#aiState").classList.toggle("down", down);
  $("#aiText").textContent = t(claude ? "AI replies: Claude" : gemini ? "AI replies: Gemini" : v.state === "ok" ? "AI: VoroniX AI works" : down ? "VoroniX AI is DOWN" : "AI: basic rules (VoroniX AI not connected)");
  $("#aiState").title = claude
    ? t("Claude writes the replies to your clients.")
    : gemini
      ? t("Gemini writes the replies to your clients.")
    : down
      ? `VoroniX AI does not answer: ${v.error}. Clients get no automatic replies; their chats wait for a person.`
      : v.state === "ok"
        ? t("VoroniX AI, our own model, understands every client message.")
        : t("Set VORONIX_AI_URL on the server to connect VoroniX AI.");
  const live = meta.aiEngine === "voronix-ai";
  $("#aiState").classList.toggle("link", live);
  if (live) $("#aiState").title += " Click to watch it work live.";
}

/** The VoroniX AI site, showing this business's AI live (chats, what it understood, what it learns). */
document.addEventListener("click", async (e) => {
  if (!e.target.closest("#aiState.link")) return;
  const w = window.open("", "_blank");
  try {
    const { url } = await api.get("/ai/live-link");
    if (w) w.location.href = url;
    else location.href = url;
  } catch (err) {
    w?.close();
    alert(`Could not open VoroniX AI: ${err.message}`);
  }
});

/** The signed-in person at the bottom of the sidebar, with sign out. */
function setAccount(me) {
  meta.user = me.user;
  meta.business = me.business;
  setBusinessPlace(me.business?.timezone, me.business?.currency);
  $("#sideLogo").innerHTML = logoMark(34);
  const name = (me.user.full_name || me.user.email).trim();
  $("#acct").innerHTML = `<span class="avatar" aria-hidden="true">${esc(name.charAt(0).toUpperCase())}</span><span class="who"><b>${esc(name)}</b><small>${esc(me.user.email)}</small></span><button class="out" type="button" id="signOut" title="${t("Sign out")}" aria-label="${t("Sign out")}">${SIGN_OUT}</button>`;
  $("#signOut").addEventListener("click", async () => {
    await api.post("/auth/logout").catch(() => {});
    remember(false);
    history.replaceState(null, "", "/app#signin");
    location.reload();
  });
}

async function signedIn() {
  // A password reset link always opens the reset form, even in a browser that is signed in.
  if (location.hash.startsWith("#reset=") || location.hash.startsWith("#verify=")) return showAuth();
  // A browser that was not signed in last time gets the sign-in form at once,
  // while the server is still asked (a sleeping server can take a while).
  const wantsSignIn = location.hash === "#signin";
  let signedBefore = false;
  try { signedBefore = localStorage.getItem("vx-signed-in") === "1"; } catch { /* storage can be off */ }
  const form = signedBefore ? null : showAuth();
  try {
    const me = await api.get("/auth/me");
    if (form) {
      // Signed in after all (for example storage was cleared): drop the form.
      document.querySelector(".auth")?.remove();
      document.title = "VoroniX";
    }
    // Came through "Sign in" (/app#signin) with a saved session: show it and let the person choose.
    if (wantsSignIn && me?.user) return showAuth(me);
    return me;
  } catch (e) {
    if (e.status === 401) {
      remember(false);
      return form ?? showAuth();
    }
    throw e;
  }
}

/** Shows the CRM once its first page is drawn, so nothing pops in piece by piece. */
function reveal() {
  document.getElementById("vxBoot")?.remove();
  $("#app").hidden = false;
}

/** boot.js reads this before the page paints, to show the right background while the app starts. */
function remember(signed) {
  try {
    if (signed) localStorage.setItem("vx-signed-in", "1");
    else localStorage.removeItem("vx-signed-in");
  } catch { /* storage can be off */ }
}

/**
 * One browser has one session. If another tab signs in as someone else (for
 * example an invite link opened next to the owner's CRM) or signs out, this tab
 * would keep showing the old person's pages while the server answers for the
 * new one ("Your role is not allowed to do this"). So every tab follows the
 * account: it reloads when the signed-in person changes.
 */
function followAccount(id) {
  if (!id) return;
  try { localStorage.setItem("vx-user", id); } catch { /* storage can be off */ }
  addEventListener("storage", (e) => {
    if ((e.key === "vx-user" && e.newValue && e.newValue !== id) || (e.key === "vx-signed-in" && !e.newValue)) location.reload();
  });
  const check = async () => {
    const now = await api.get("/auth/me").catch((err) => (err.status === 401 ? { user: null } : undefined));
    if (now !== undefined && now?.user?.id !== id) location.reload();
  };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  addEventListener("vx-forbidden", check);
}

let dropped = false;

async function boot() {
  initLanguageControl();
  localize(document.querySelector(".top"));
  localize(document.querySelector(".side"));
  let me;
  try {
    me = await signedIn();
  } catch (e) {
    document.body.innerHTML = `<div class="empty" style="position:relative;z-index:2"><b>Cannot reach the server</b>${esc(e.message)}</div>`;
    return;
  }
  remember(true);
  // Right after signing in the answer may lack the role's page list: ask once.
  if (me?.user && !Array.isArray(me.user.pages)) me = await api.get("/auth/me").catch(() => me);
  setAccount(me);
  followAccount(me.user?.id);
  initChrome();
  try {
    await loadAll();
  } catch (e) {
    $("#view").innerHTML = `<div class="empty"><b>Cannot reach the server</b>${esc(e.message)}. Please try again in a minute.</div>`;
    reveal();
    return;
  }
  // A page from a link opens (or says "No access"); otherwise the role's start page.
  const h = location.hash.slice(1);
  if (PAGES[h]) ui.route = h;
  else {
    if (h) history.replaceState(null, "", location.pathname);
    ui.route = firstPage();
  }
  render();
  reveal();

  subscribe(
    async (e) => {
      if (e.type === "changed") {
        await reload(e.resources);
        panelChanged(); // the start panel asks the server for fresh numbers
        scheduleRender();
      } else if (e.type === "voronix") {
        meta.voronix = { state: e.state, error: e.error };
        setStatus();
      } else if (e.type === "ai") {
        if (e.status) aiBusy[e.conversation_id] = e.status;
        else delete aiBusy[e.conversation_id];
        renderTyping();
      }
    },
    async (online) => {
      // After a dropped connection we may have missed events: refresh once.
      const reconnected = online && dropped;
      dropped = !online;
      meta.online = online;
      setStatus();
      if (reconnected) {
        await loadAll();
        panelChanged();
        scheduleRender();
      }
    },
  );
  meta.online = true; // until the event stream says otherwise
  setStatus();
}

boot();
