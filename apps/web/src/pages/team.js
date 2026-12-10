import { api } from "../api.js";
import { t } from "../i18n.js";
import { vals } from "../store.js";
import { closeModal, go, modal, render } from "../ui.js";
import { $, esc, head, pill, toast } from "../util.js";

// Admin panel: the people who sign in to this business and what each role may
// do. Owner only; the server checks the same rule (permission users:manage).

const ROLE_INFO = {
  owner: ["Owner", "Everything, including integrations, the SQL console, import and this page."],
  admin: ["Administrator", "Chats, calendar, clients, services, payments and the AI knowledge base."],
  accountant: ["Accountant", "Payments, refunds and reports. No client chats."],
  master: ["Master", "Only their own visits in the calendar."],
};
const roleName = (r) => t(ROLE_INFO[r]?.[0] || r);
const st = { list: null, me: null, roles: [], loadedAt: 0, busy: false };

async function load() {
  try {
    const r = await api.get("/team");
    st.list = r.members;
    st.me = r.me;
    st.roles = r.roles;
    st.loadedAt = Date.now();
  } catch (e) {
    st.list = [];
    toast(e.message);
  }
  render();
}

const staffOptions = (sel) =>
  `<option value="">${t("Pick a staff card")}</option>` +
  vals("masters")
    .map((m) => `<option value="${esc(m.id)}" ${m.id === sel ? "selected" : ""}>${esc(m.id)} · ${esc(m.full_name)}</option>`)
    .join("");

function row(m) {
  const self = m.id === st.me;
  const roleSel = self
    ? `<b>${roleName(m.role)}</b> <span class="muted small">(${t("you")})</span>`
    : `<select class="inp sm" data-teamrole="${m.id}" aria-label="${t("Role")}">${st.roles.map((r) => `<option value="${r}" ${r === m.role ? "selected" : ""}>${roleName(r)}</option>`).join("")}</select>`;
  const card = m.role === "master" ? `<span class="code">${esc(m.master_id || "")}</span>` : `<span class="muted">·</span>`;
  return `<tr><td><b>${esc(m.full_name)}</b><div class="small muted">${esc(m.email)}</div></td><td>${roleSel}</td><td>${card}</td><td>${m.status === "invited" ? pill(t("Invited"), "Booked") : pill(t("Active"), "Paid")}</td><td>${esc(m.last_login_at || t("Never"))}</td><td style="text-align:right">${self ? "" : `<button class="btn sm danger" data-teamremove="${m.id}">${t("Remove access")}</button>`}</td></tr>`;
}

export const team = {
  head: () => head("Team and roles", t("Who signs in to your business and what each person may do."), `<button class="btn create" data-act="teamAdd">+ ${t("Add person")}</button>`),
  body() {
    if (!st.list) return `<div class="empty"><b>${t("Loading…")}</b></div>`;
    const counts = Object.fromEntries(st.roles.map((r) => [r, st.list.filter((m) => m.role === r).length]));
    return `<div class="grid teamwrap">
  <section class="panel tw"><div class="ph"><h3>${st.list.length} ${t("people")}</h3><span class="grow"></span><span class="muted small">${t("A new role applies at once: the person stays signed in and their page updates.")}</span></div>
   <table class="t"><thead><tr><th>${t("Person")}</th><th>${t("Role")}</th><th>${t("Staff card")}</th><th>${t("Status")}</th><th>${t("Last sign-in")}</th><th></th></tr></thead><tbody>${st.list.map(row).join("")}</tbody></table></section>
  <section class="panel"><div class="ph"><h3>${t("What each role can do")}</h3></div><div class="pad rolelist">${st.roles
    .map((r) => `<div class="roleinfo"><div><b>${roleName(r)}</b> <span class="muted small">· ${counts[r] || 0}</span></div><div class="small muted">${t(ROLE_INFO[r][1])}</div></div>`)
    .join("")}<p class="small muted" style="margin:6px 0 0">${t("Every change is written to the audit log of your business.")}</p></div></section></div>`;
  },
  after() {
    if (Date.now() - st.loadedAt > 30_000) {
      st.loadedAt = Date.now();
      load();
    }
  },
};

/** After an invite: the email status and the link itself, to send by hand if the email does not arrive. */
function inviteLinkModal(out, email) {
  const ok = out.invite.emailed;
  modal(
    ok ? t("Invite sent") : t("The email was not sent"),
    `<p style="margin:0 0 10px">${ok ? `${t("We emailed the invite to")} <b>${esc(email)}</b>. ${t("If it does not arrive in a few minutes, check the Spam folder or send this link yourself:")}` : `${t("The mail server did not accept the invite for")} <b>${esc(email)}</b>. ${t("Send this link yourself, for example in a messenger:")}`}</p>
     <div class="frow"><input id="tm_link" readonly value="${esc(out.invite.link)}" style="flex:1;min-width:0"><button class="btn" type="button" data-act="teamCopyLink">${t("Copy")}</button></div>
     <p class="small muted" style="margin:10px 0 0">${t("The link works once, for three days. The person sets their own password with it.")}</p>${!ok && out.invite.error ? `<p class="small muted" style="margin:6px 0 0">${esc(out.invite.error)}</p>` : ""}`,
    `<span style="flex:1"></span><button class="btn create" data-close>${t("Done")}</button>`,
  );
}

/** "Invite staff" from the owner's panel: the team page with the invite form open. */
export async function openInvite() {
  if (!st.roles.length) {
    try {
      const r = await api.get("/team");
      Object.assign(st, { list: r.members, me: r.me, roles: r.roles, loadedAt: Date.now() });
    } catch (e) {
      return toast(e.message);
    }
  }
  go("team");
  addModal();
}

function addModal() {
  modal(
    t("Add person"),
    `<div class="frow"><div class="f"><label for="tm_n">${t("Name")}</label><input id="tm_n" autocomplete="off"></div><div class="f"><label for="tm_e">${t("Email")}</label><input id="tm_e" type="email" autocomplete="off"></div></div>
     <div class="frow"><div class="f"><label for="tm_r">${t("Role")}</label><select id="tm_r">${st.roles.filter((r) => r !== "owner").concat("owner").map((r) => `<option value="${r}">${roleName(r)}</option>`).join("")}</select></div>
     <div class="f" id="tm_mf" hidden><label for="tm_m">${t("Staff card")}</label><select id="tm_m">${staffOptions("")}</select></div></div>
     <p class="small muted" style="margin:0">${t("The person gets an email with a link to set their own password. You never see it.")}</p><div id="tm_err"></div>`,
    `<span style="flex:1"></span><button class="btn" data-close>${t("Cancel")}</button><button class="btn create" data-act="teamSave">${t("Send invite")}</button>`,
  );
}

function masterPrompt(id, onPick) {
  modal(
    t("Which staff card is this person?"),
    `<div class="f"><label for="tm_pick">${t("Staff card")}</label><select id="tm_pick">${staffOptions("")}</select></div><p class="small muted" style="margin:0">${t("A master sees only the visits of this card.")}</p>`,
    `<span style="flex:1"></span><button class="btn" data-close>${t("Cancel")}</button><button class="btn create" id="tm_pickok">${t("Save")}</button>`,
  );
  $("#tm_pickok").onclick = () => {
    const v = $("#tm_pick").value;
    if (!v) return toast(t("Pick a staff card"));
    closeModal();
    onPick(v);
  };
}

async function setRole(id, role, master_id) {
  try {
    await api.patch(`/team/${id}`, { role, master_id: master_id || null });
    toast(t("Role changed"));
  } catch (e) {
    toast(e.message);
  }
  load();
}

document.addEventListener("click", async (e) => {
  if (e.target.closest('[data-act="teamAdd"]')) return addModal();
  if (e.target.closest('[data-act="teamCopyLink"]')) {
    const el = $("#tm_link");
    el?.select();
    try {
      await navigator.clipboard.writeText(el.value);
      toast(t("Link copied"));
    } catch {
      document.execCommand?.("copy");
    }
    return;
  }
  if (e.target.closest('[data-act="teamSave"]')) {
    if (st.busy) return;
    const body = { full_name: $("#tm_n").value.trim(), email: $("#tm_e").value.trim(), role: $("#tm_r").value, master_id: $("#tm_m").value || null };
    st.busy = true;
    try {
      const out = await api.post("/team", body);
      closeModal();
      if (out.invite) inviteLinkModal(out, body.email);
      else toast(t("Invite sent"));
      load();
    } catch (err) {
      $("#tm_err").innerHTML = `<div class="answer bad">${esc(err.message)}</div>`;
    } finally {
      st.busy = false;
    }
    return;
  }
  const rm = e.target.closest("[data-teamremove]");
  if (rm) {
    const m = st.list.find((x) => x.id === rm.dataset.teamremove);
    modal(
      t("Remove access"),
      `<p style="margin:0">${esc(m.full_name)} (${esc(m.email)}) ${t("will be signed out and will not be able to sign in again.")}</p>`,
      `<span style="flex:1"></span><button class="btn" data-close>${t("Cancel")}</button><button class="btn danger" id="tm_rmok">${t("Remove access")}</button>`,
    );
    $("#tm_rmok").onclick = async () => {
      closeModal();
      try {
        await api.del(`/team/${m.id}`);
        toast(t("Access removed"));
      } catch (err) {
        toast(err.message);
      }
      load();
    };
  }
});

document.addEventListener("change", (e) => {
  if (e.target.id === "tm_r") $("#tm_mf").hidden = e.target.value !== "master";
  const sel = e.target.closest("[data-teamrole]");
  if (!sel) return;
  const id = sel.dataset.teamrole;
  if (sel.value === "master") masterPrompt(id, (card) => setRole(id, "master", card));
  else setRole(id, sel.value, null);
});
