// Entry point: sign in, load the business's data once, then stay in sync with
// the server over SSE.

import "./styles.css";
import "./theme-ocean.css";
import "./dashboards.css";
import "./modals.js";
import { api, setTabAccount, subscribe } from "./api.js";
import { showAuth } from "./auth.js";
import { logoMark } from "./logo.js";
import { aiBusy, loadAll, meta, reload } from "./store.js";
import { closeModal, firstPage, initChrome, modal, render, renderTyping, scheduleRender, ui } from "./ui.js";
import { PAGES } from "./pages/index.js";
import { panelChanged } from "./pages/dash/common.js";
import { $, esc, setBusinessPlace, toast } from "./util.js";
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
  const others = (me.accounts ?? []).filter((a) => a.id !== me.user.id);
  $("#acct").innerHTML = `<button class="acct-me" type="button" id="acctMe" aria-haspopup="menu" aria-expanded="false" title="${t("Switch account")}"><span class="avatar" aria-hidden="true">${esc(name.charAt(0).toUpperCase())}</span><span class="who"><b>${esc(name)}</b><small>${esc(me.user.email)}</small></span></button><button class="out" type="button" id="signOut" title="${t("Sign out")}" aria-label="${t("Sign out")}">${SIGN_OUT}</button>
    <div class="acct-menu" id="acctMenu" role="menu" hidden>
      <div class="acct-menu-h">${t("Accounts in this browser")}</div>
      ${[me.user, ...others]
        .map((a) => {
          const n = (a.full_name || a.email).trim();
          const cur = a.id === me.user.id;
          return `<div class="acct-row${cur ? " cur" : ""}">
            <button type="button" role="menuitem" class="acct-pick" data-as="${esc(a.id)}"${cur ? " disabled" : ""}><span class="avatar sm" aria-hidden="true">${esc(n.charAt(0).toUpperCase())}</span><span class="who"><b>${esc(n)}</b><small>${esc(a.email)} · ${t(ROLE_LABEL[a.role] ?? a.role)}</small></span>${cur ? `<span class="acct-tick" aria-label="${t("This tab")}">✓</span>` : ""}</button>
            ${cur ? "" : `<a class="acct-tab" href="/app?as=${encodeURIComponent(a.id)}" target="_blank" rel="noopener" title="${t("Open in a new tab")}" aria-label="${t("Open in a new tab")}">↗</a>`}
          </div>`;
        })
        .join("")}
      <button type="button" role="menuitem" class="acct-add" id="acctAdd">+ ${t("Add another account")}</button>
      <button type="button" role="menuitem" class="acct-del" id="acctDel">${t("Delete my account")}</button>
    </div>`;
  const menu = $("#acctMenu");
  const toggle = (open) => {
    if (open) {
      // Fixed, so the scrolling sidebar does not cut it off: opens upward from the account block.
      const r = $("#acct").getBoundingClientRect();
      menu.style.left = `${Math.max(8, r.left)}px`;
      menu.style.bottom = `${Math.max(8, innerHeight - r.top + 8)}px`;
    }
    menu.hidden = !open;
    $("#acctMe").setAttribute("aria-expanded", String(open));
  };
  $("#acctMe").addEventListener("click", (e) => {
    e.stopPropagation();
    toggle(menu.hidden);
  });
  document.addEventListener("click", (e) => { if (!e.target.closest("#acct")) toggle(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") toggle(false); });
  menu.addEventListener("click", (e) => {
    const pick = e.target.closest(".acct-pick[data-as]");
    if (pick && !pick.disabled) {
      setTabAccount(pick.dataset.as);
      location.href = "/app";
    }
  });
  $("#acctAdd").addEventListener("click", () => {
    // Sign in to one more account; the ones already signed in stay.
    setTabAccount("");
    location.href = "/app#add";
    location.reload();
  });
  $("#acctDel").addEventListener("click", () => {
    toggle(false);
    deleteAccountDialog(others.length > 0);
  });
  $("#signOut").addEventListener("click", async () => {
    // Signs out only this account; the browser stays in the others.
    await api.post("/auth/logout").catch(() => {});
    setTabAccount("");
    if (others.length) {
      location.href = "/app";
      return;
    }
    remember(false);
    history.replaceState(null, "", "/app#signin");
    location.reload();
  });
}

/** "Delete my account": says what goes (just this person, or the whole business), the email typed again confirms. */
async function deleteAccountDialog(hasOthers) {
  let info;
  try {
    info = await api.get("/auth/account/deletion");
  } catch (e) {
    alert(e.message);
    return;
  }
  const whole = info.scope === "business";
  modal(
    "Delete my account",
    `<div class="del-acct">
      <p class="del-warn">${
        whole
          ? `${t("You are the last owner of")} <b>${esc(info.business)}</b>. ${t("The whole business will be deleted for good: clients, chats, visits, payments, services, staff, the AI knowledge base, integrations and every employee's access.")}`
          : `${t("Only your access will be deleted")}: <b>${esc(info.business)}</b>. ${t("The business and its data stay.")}`
      }</p>
      <p class="muted small">${t("This cannot be undone.")}</p>
      <label class="lbl" for="delEmail">${t("Type your email to confirm")}: <b>${esc(info.email)}</b></label>
      <input class="inp" id="delEmail" type="email" autocomplete="off" spellcheck="false">
      <div class="del-err" id="delErr" role="alert"></div>
    </div>`,
    `<button class="btn" data-close type="button">${t("Cancel")}</button><span class="grow"></span><button class="btn danger" id="delGo" type="button" disabled>${t(whole ? "Delete the business" : "Delete my account")}</button>`,
  );
  const input = $("#delEmail");
  const go = $("#delGo");
  input.addEventListener("input", () => {
    go.disabled = input.value.trim().toLowerCase() !== info.email.toLowerCase();
  });
  go.addEventListener("click", async () => {
    go.disabled = true;
    go.textContent = t("Deleting…");
    try {
      await api.del("/auth/account", { confirm_email: input.value.trim() });
      closeModal();
      setTabAccount("");
      if (hasOthers) {
        location.href = "/app";
        return;
      }
      remember(false);
      location.href = "/";
    } catch (e) {
      $("#delErr").textContent = e.message;
      go.disabled = false;
      go.textContent = t(whole ? "Delete the business" : "Delete my account");
    }
  });
}

const ROLE_LABEL = { owner: "Owner", admin: "Administrator", accountant: "Accountant", master: "Master", staff: "Administrator" };

async function signedIn() {
  // /app?as=<user id>: a tab opened from the account switcher works as that account.
  const asked = new URLSearchParams(location.search).get("as");
  if (asked) {
    setTabAccount(asked);
    history.replaceState(null, "", `/app${location.hash}`);
  }
  // A password reset link always opens the reset form, even in a browser that is signed in.
  // #add: "Add another account" from the switcher opens the sign-in form though a session exists.
  if (location.hash.startsWith("#reset=") || location.hash.startsWith("#verify=") || location.hash === "#add") return showAuth();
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
 * A browser can be signed in to several accounts; each tab works as one of
 * them (X-VX-Account). If this tab's account is signed out elsewhere, the
 * server answers for another one, so the tab reloads instead of showing the
 * old person's pages ("Your role is not allowed to do this").
 */
function followAccount(id, role) {
  if (!id) return;
  // This tab keeps working as this account even when other tabs sign in to more accounts.
  setTabAccount(id);
  addEventListener("storage", (e) => {
    if (e.key === "vx-signed-in" && !e.newValue) location.reload();
  });
  const check = async () => {
    const now = await api.get("/auth/me").catch((err) => (err.status === 401 ? { user: null } : undefined));
    if (now !== undefined && (now?.user?.id !== id || now?.user?.role !== role)) location.reload();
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
  followAccount(me.user?.id, me.user?.role);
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
      } else if (e.type === "account" && e.user_id === meta.user?.id) {
        // The owner changed this person's role (or removed their access): reload with the new menu, still signed in.
        toast(t("Your role was changed. Updating the page…"));
        setTimeout(() => location.reload(), 1200);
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
