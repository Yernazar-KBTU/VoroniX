// Sign-in, sign-up, "forgot password" and "set a new password" screens.
// Full-screen sea photo, the VoroniX name on the left and a glass card with the form.
// Shown before the CRM loads when there is no session; resolves with
// { user, business } once the person is signed in.

import "./auth.css";
import { api, setTabAccount } from "./api.js";
import { logoMark } from "./logo.js";
import { esc } from "./util.js";
import { initLanguageControl, languageControl, localize, t } from "./i18n.js";

const ERRORS = {
  google_failed: "Google sign-in did not finish. Please try again.",
  google_cancelled: "Google sign-in was cancelled.",
  google_unverified: "This Google account has no verified email address.",
  google_off: "Google sign-in is not available yet. Use your email instead.",
  apple_failed: "Apple sign-in did not finish. Please try again.",
  apple_cancelled: "Apple sign-in was cancelled.",
  apple_off: "Apple sign-in is not available yet. Use your email instead.",
  microsoft_failed: "Microsoft sign-in did not finish. Please try again.",
  microsoft_cancelled: "Microsoft sign-in was cancelled.",
  microsoft_off: "Microsoft sign-in is not available yet. Use your email instead.",
  microsoft_email_taken: "An account with this email already exists. Sign in with your password first.",
  telegram_off: "Telegram sign-in is not available yet. Use your email instead.",
  apple_no_email: "Apple did not share an email address. Try again and allow sharing your email.",
  microsoft_no_email: "This Microsoft account has no email address. Use your email instead.",
  provider_unverified: "This account has no verified email address.",
  email_unavailable: "Email verification is temporarily unavailable. Please try again later.",
  email_send_failed: "We could not send the verification email. Check your address and try again.",
  verification_link_invalid: "This verification link has expired or was already used. Please sign up again.",
};

function guessTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}
function guessCurrency(tz) {
  const map = { "America/": "USD", "Europe/London": "GBP", "Europe/": "EUR", "Asia/Singapore": "SGD", "Asia/Hong_Kong": "HKD", "Asia/Tokyo": "JPY", "Asia/Seoul": "KRW", "Asia/Shanghai": "CNY", "Asia/Taipei": "TWD", "Asia/Kolkata": "INR", "Asia/Calcutta": "INR", "Asia/Jakarta": "IDR", "Asia/Bangkok": "THB", "Asia/Manila": "PHP", "Asia/Ho_Chi_Minh": "VND", "Asia/Kuala_Lumpur": "MYR", "Asia/Dubai": "AED", "Asia/Almaty": "KZT", "Australia/": "AUD", "Pacific/Auckland": "NZD" };
  const hit = Object.keys(map).find((k) => tz.startsWith(k));
  return hit ? map[hit] : "USD";
}
const GLOBE = `<svg class="auth-globe" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.8 3.8 5.8 3.8 9s-1.3 6.2-3.8 9c-2.5-2.8-3.8-5.8-3.8-9S9.5 5.8 12 3z"/></svg>`;

// Left side of the screen: the white VoroniX mark, the name and one line.
const BRAND = `<section class="auth-brand">
  <div class="auth-wordmark">${logoMark(62)}<span>VoroniX</span></div>
  <p>Your business, in flow.</p>
</section>`;

const GOOGLE_G = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;

const APPLE = `<svg width="17" height="17" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M16.37 1.43c0 1.14-.49 2.27-1.18 3.08-.74.9-1.99 1.57-2.99 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.57-2.27 1.21-2.98.8-.94 2.14-1.64 3.25-1.68.03.13.05.28.05.43zm4.56 15.71c-.03.07-.46 1.58-1.52 3.12-.94 1.34-1.94 2.71-3.43 2.71-1.52 0-1.9-.88-3.63-.88-1.7 0-2.3.91-3.67.91-1.38 0-2.33-1.26-3.43-2.8-1.29-1.82-2.32-4.63-2.32-7.28 0-4.28 2.8-6.55 5.55-6.55 1.45 0 2.68.95 3.6.95.87 0 2.22-1.01 3.9-1.01.61 0 2.89.06 4.37 2.19-.13.09-2.38 1.37-2.38 4.19 0 3.26 2.85 4.42 2.96 4.45z"/></svg>`;
const MICROSOFT = `<svg width="16" height="16" viewBox="0 0 22 22" aria-hidden="true"><rect width="10" height="10" fill="#F25022"/><rect x="12" width="10" height="10" fill="#7FBA00"/><rect y="12" width="10" height="10" fill="#00A4EF"/><rect x="12" y="12" width="10" height="10" fill="#FFB900"/></svg>`;
const PHONE = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18h3"/></svg>`;

// Other ways in, under the main button. Each one goes to the server, which
// answers "not available yet" until that provider's keys are set.
const providersBlock = () => `<div class="auth-or"><span>or</span></div>
  <div class="auth-alt">
    <div class="auth-alt3">
      <button type="button" class="auth-google" data-provider="google">${GOOGLE_G}<span>Google</span></button>
      <button type="button" class="auth-google" data-provider="apple">${APPLE}<span>Apple</span></button>
      <button type="button" class="auth-google" data-provider="microsoft">${MICROSOFT}<span>Microsoft</span></button>
    </div>
    <button type="button" class="auth-google" data-mode-btn="phone">${PHONE}<span>Continue with phone number</span></button>
  </div>`;

const pwField = (id, label, auto) => `<div class="auth-f"><label for="${id}">${label}</label><div class="auth-pw"><input id="${id}" type="password" autocomplete="${auto}" placeholder="${auto === "new-password" ? "At least 8 characters" : "Your password"}" ${auto === "new-password" ? 'minlength="8"' : ""} required></div></div>`;

const ROLE_NAMES = { owner: "Owner", admin: "Administrator", staff: "Administrator", accountant: "Accountant", master: "Master" };

const FORMS = {
  /** A browser that is still signed in: show who, and let the person go in or switch account. */
  session: (_cfg, me) => {
    const name = (me.user.full_name || me.user.email || "").trim();
    return `<div class="auth-card" id="authForm">
  <h2>Welcome back</h2>
  <p class="sub">You are already signed in on this device.</p>
  <button type="button" class="auth-acct" data-continue>
    <span class="auth-ava" aria-hidden="true">${esc(name.charAt(0).toUpperCase())}</span>
    <span class="auth-who"><b>${esc(name)}</b><span>${esc(me.user.email)}</span><span>${esc(me.business?.name ?? "")}${me.user.role ? ` · <span>${ROLE_NAMES[me.user.role] ?? esc(me.user.role)}</span>` : ""}</span></span>
  </button>
  <button class="auth-go" type="button" data-continue>Continue</button>
  <p class="auth-switch"><a href="#signin" data-other>Add another account</a></p>
</div>`;
  },
  login: (cfg) => `<form class="auth-card" id="authForm" data-mode="login" novalidate>
  <h2>Sign in</h2>
  <p class="sub">Welcome back. Sign in to your workspace.</p>
  <div class="auth-err" id="authErr" role="alert"></div>
  <div class="auth-f"><label for="a_email">Work email</label><input id="a_email" type="email" autocomplete="email" placeholder="name@company.com" required autofocus></div>
  ${pwField("a_pw", `<span class="auth-lab">Password<a data-mode="forgot" href="#forgot">Forgot password?</a></span>`, "current-password")}
  <button class="auth-go" type="submit">Sign in</button>
  ${providersBlock()}
  <p class="auth-switch">New to VoroniX? <a data-mode="register" href="#signup">Create an account</a></p>
</form>`,

  register: (cfg) => `<form class="auth-card" id="authForm" data-mode="register" novalidate>
  <h2>Create your account</h2>
  <p class="sub">Set up your workspace in a few minutes.</p>
  <div class="auth-err" id="authErr" role="alert"></div>
  <div class="auth-f"><label for="a_name">Full name</label><input id="a_name" autocomplete="name" placeholder="Your name" maxlength="80" required autofocus></div>
  <div class="auth-f"><label for="a_email">Work email</label><input id="a_email" type="email" autocomplete="email" placeholder="name@company.com" required></div>
  ${pwField("a_pw", "Password", "new-password")}
  <button class="auth-go" type="submit">Create account</button>
  ${providersBlock()}
  <p class="auth-terms">By creating an account you agree to the <a href="/terms">Terms of Service</a> and <a href="/privacy">Privacy Policy</a>.</p>
  <p class="auth-switch">Already have an account? <a data-mode="login" href="#signin">Sign in</a></p>
</form>`,

  // Our Telegram bot (free) when it is set up, SMS codes when a gateway is set up; with neither, the SMS form answers "not available yet".
  phone: (cfg) => {
    const sms = cfg.phone || !cfg.telegram;
    return `<form class="auth-card" id="authForm" data-mode="phone" novalidate>
  <h2>Continue with phone</h2>
  <p class="sub">${cfg.telegram ? "Confirm your number in our Telegram bot. It is free and takes a few seconds." : "We will text you a 6-digit code."}</p>
  <div class="auth-err" id="authErr" role="alert"></div>
  ${cfg.telegram ? `<button class="auth-go" type="button" data-telegram>Continue in Telegram</button>` : ""}
  ${cfg.telegram && sms ? `<div class="auth-or"><span>or get a code by SMS</span></div>` : ""}
  ${sms ? `<div class="auth-f"><label for="a_phone">Phone number</label><input id="a_phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="+1 555 123 4567" required${cfg.telegram ? "" : " autofocus"}></div>
  <button class="${cfg.telegram ? "auth-google" : "auth-go"}" type="submit">Send code</button>` : ""}
  <p class="auth-switch"><a data-mode="login" href="#signin">Back to sign in</a></p>
</form>`;
  },

  tg_wait: (_cfg, url) => `<div class="auth-card" id="authForm" data-mode="tg_wait">
  <h2>Confirm in Telegram</h2>
  <p class="sub">In the VoroniX bot, press Start, then Share my phone number. This page signs you in by itself.</p>
  <div class="auth-err" id="authErr" role="alert"></div>
  <a class="auth-go auth-go-link" href="${esc(url)}" target="_blank" rel="noopener">Open Telegram</a>
  <p class="auth-switch"><a data-mode="phone" href="#phone">Back</a></p>
</div>`,

  phone_code: (_cfg, phone) => `<form class="auth-card" id="authForm" data-mode="phone_code" novalidate>
  <h2>Enter the code</h2>
  <p class="sub">We sent a 6-digit code to <b>${esc(phone)}</b>.</p>
  <div class="auth-err" id="authErr" role="alert"></div>
  <input type="hidden" id="a_phone" value="${esc(phone)}">
  <div class="auth-f"><label for="a_code">Code</label><input id="a_code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" required autofocus></div>
  <button class="auth-go" type="submit">Continue</button>
  <p class="auth-switch"><a data-mode="phone" href="#phone">Use another number</a></p>
</form>`,

  forgot: () => `<form class="auth-card" id="authForm" data-mode="forgot" novalidate>
  <h2>Reset your password</h2>
  <p class="sub">Enter the email you signed up with. We will send you a link to set a new password.</p>
  <div class="auth-err" id="authErr" role="alert"></div>
  <div class="auth-f"><label for="a_email">Work email</label><input id="a_email" type="email" autocomplete="email" placeholder="you@yourbusiness.com" required autofocus></div>
  <button class="auth-go" type="submit">Send reset link</button>
  <p class="auth-switch"><a data-mode="login" href="#signin">Back to sign in</a></p>
</form>`,

  sent: (_cfg, email) => `<div class="auth-card" id="authForm">
  <div class="auth-badge" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/></svg></div>
  <h2>Check your inbox</h2>
  <p class="sub">If an account exists for <b>${esc(email)}</b>, we sent a link to set a new password. It works once, for one hour. Check the spam folder if it does not arrive in a few minutes.</p>
  <button class="auth-go" type="button" data-mode-btn="login">Back to sign in</button>
</div>`,

  verify_sent: (_cfg, email) => `<div class="auth-card" id="authForm">
  <div class="auth-badge" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/></svg></div>
  <h2>Verify your email</h2>
  <p class="sub">We sent a verification link to <b>${esc(email)}</b>. Open it to create your workspace. The link expires in 24 hours.</p>
  <button class="auth-go" type="button" data-mode-btn="login">Back to sign in</button>
</div>`,

  verifying: () => `<div class="auth-card" id="authForm"><div class="auth-badge" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/></svg></div><h2>Verifying your email…</h2><p class="sub">Please wait while we create your workspace.</p></div>`,

  reset: () => `<form class="auth-card" id="authForm" data-mode="reset" novalidate>
  <h2>Set a new password</h2>
  <p class="sub">Choose a password you do not use anywhere else. Other devices will be signed out.</p>
  <div class="auth-err" id="authErr" role="alert"></div>
  ${pwField("a_pw", "New password", "new-password")}
  ${pwField("a_pw2", "Repeat the password", "new-password")}
  <button class="auth-go" type="submit">Save and sign in</button>
</form>`,

  // The password was set from a browser that is signed in as someone else: that session stays.
  reset_kept: (_cfg, k) => `<div class="auth-card" id="authForm">
  <div class="auth-badge" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg></div>
  <h2>Password saved</h2>
  <p class="sub"><b>${esc(k.email)}</b> <span>can now sign in with this password.</span> <span>This browser stays signed in as</span> <b>${esc(k.me.user.email)}</b>.</p>
  <button class="auth-go" type="button" data-kept-back>Back to the CRM</button>
  <p class="auth-switch"><a href="#signin" data-kept-switch>Sign in as this person instead</a></p>
</div>`,

  expired: () => `<div class="auth-card" id="authForm">
  <div class="auth-badge" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></div>
  <h2>This link has expired</h2>
  <p class="sub">Reset links work once and for one hour. Ask for a new one and use the newest email.</p>
  <button class="auth-go" type="button" data-mode-btn="forgot">Send a new link</button>
  <p class="auth-switch"><a data-mode="login" href="#signin">Back to sign in</a></p>
</div>`,
};

/** Reads where the person wanted to go from the address: #signup, #forgot, #reset=TOKEN, #signin?error=... */
function fromHash() {
  const h = location.hash.slice(1);
  if (h.startsWith("reset=")) return { mode: "reset", token: h.slice(6) };
  if (h.startsWith("verify=")) return { mode: "verifying", token: h.slice(7) };
  if (h === "signup") return { mode: "register" };
  if (h === "add") return { mode: "login", adding: true };
  if (h === "forgot") return { mode: "forgot" };
  if (h === "phone") return { mode: "phone" };
  const err = /error=(\w+)/.exec(h)?.[1];
  return { mode: "login", error: err ? (ERRORS[err] ?? "Sign-in did not finish. Please try again.") : null };
}

const HASH = { login: "#signin", register: "#signup", forgot: "#forgot", phone: "#phone" };

export function showAuth(session = null) {
  return new Promise((resolve) => {
    document.getElementById("app").hidden = true;
    const root = document.createElement("div");
    root.className = "auth auth-enter";
    document.body.appendChild(root);
    setTimeout(() => root.classList.remove("auth-enter"), 1200); // later screens switch without the rise
    document.title = "Sign in · VoroniX";

    let cfg = { google: false, support_email: null };
    const start = fromHash();
    // Signing in to an account (another one, or again): the newest session answers until the CRM opens.
    if (!session) setTabAccount("");
    let token = start.token ?? null;

    const draw = (mode, extra) => {
      const help = cfg.support_email ? `<a class="auth-help" href="mailto:${esc(cfg.support_email)}">Help</a>` : "";
      root.innerHTML = `<div class="auth-bg" aria-hidden="true"></div>
        <main class="auth-main">${BRAND}<div class="auth-panel">${FORMS[mode](cfg, extra)}</div></main>
        <footer class="auth-foot">${GLOBE}${languageControl(true)}<a href="/privacy">Privacy Policy</a><a href="/terms">Terms</a>${help}<span class="auth-grow"></span><span class="auth-copy">© ${new Date().getFullYear()} VoroniX</span></footer>`;
      localize(root);
      initLanguageControl(root);
      document.getElementById("vxBoot")?.remove(); // the card's own photo is the same picture
      root.querySelector("[autofocus]")?.focus();
    };
    const switchTo = (mode) => {
      if (HASH[mode]) history.replaceState(null, "", HASH[mode]);
      draw(mode);
    };
    const showError = (msg) => {
      const err = root.querySelector("#authErr");
      if (!err) return;
      err.textContent = t(msg);
      err.classList.add("on");
    };

    // Draw at once, then add what the server offers (Google, help address) when it answers.
    if (session) draw("session", session);
    else draw(start.mode === "reset" ? "reset" : start.mode === "verifying" ? "verifying" : start.mode);
    // Adding an account from the switcher: a way back to the account already open.
    if (start.adding) {
      const back = document.createElement("p");
      back.className = "auth-switch";
      back.innerHTML = `<a href="/app">${t("Back to the CRM")}</a>`;
      root.querySelector("#authForm")?.append(back);
      root.querySelector("#authForm h2").textContent = t("Add another account");
    }
    if (start.error) showError(start.error);
    api
      .get("/auth/config")
      .then((c) => {
        cfg = c;
        const mode0 = root.querySelector("#authForm")?.dataset.mode;
        if (mode0 !== "phone") {
          // Only the footer depends on the server here: add Help without redrawing the card.
          const copy = root.querySelector(".auth-copy");
          if (cfg.support_email && copy && !root.querySelector(".auth-help")) {
            const a = document.createElement("a");
            a.className = "auth-help";
            a.href = `mailto:${cfg.support_email}`;
            a.textContent = t("Help");
            copy.previousElementSibling?.before(a);
          }
          return;
        }
        root.classList.remove("auth-enter");
        const typed = Object.fromEntries([...root.querySelectorAll("input[id],select[id]")].map((el) => [el.id, el.type === "checkbox" ? el.checked : el.value]));
        const mode = root.querySelector("#authForm")?.dataset.mode;
        if (!mode) return;
        draw(mode);
        for (const [id, v] of Object.entries(typed)) {
          const el = root.querySelector(`#${id}`);
          if (el) el.type === "checkbox" ? (el.checked = v) : (el.value = v);
        }
        if (start.error) showError(start.error);
      })
      .catch(() => {});
    if (start.mode === "reset")
      api
        .post("/auth/reset/check", { token })
        .then((r) => !r.valid && draw("expired"))
        .catch(() => {});
    if (start.mode === "verifying")
      api.post("/auth/register/verify", { token: start.token })
        .then((out) => done(out))
        .catch((ex) => {
          history.replaceState(null, "", "#signup");
          draw("register");
          showError(ex.status ? ex.message : "Cannot reach the server. Check your connection and try again.");
        });


    let kept = null; // set after a password was saved without taking over this browser
    root.addEventListener("click", (e) => {
      if (kept && e.target.closest("[data-kept-back]")) {
        history.replaceState(null, "", "/app");
        done(kept.me);
        return;
      }
      if (kept && e.target.closest("[data-kept-switch]")) {
        e.preventDefault();
        const email = kept.email;
        kept = null;
        setTabAccount("");
        switchTo("login");
        const field = root.querySelector("#a_email");
        if (field) field.value = email;
        root.querySelector("#a_pw")?.focus();
        return;
      }
      if (session && e.target.closest("[data-continue]")) {
        done(session);
        return;
      }
      if (session && e.target.closest("[data-other]")) {
        e.preventDefault();
        // Adds an account: the one shown here stays signed in and is in the switcher.
        session = null;
        setTabAccount("");
        switchTo("login");
        return;
      }
      const sw = e.target.closest("a[data-mode],[data-mode-btn]");
      if (sw) {
        e.preventDefault();
        switchTo(sw.dataset.mode || sw.dataset.modeBtn);
        return;
      }
      if (e.target.closest("[data-telegram]")) {
        telegram();
        return;
      }
      const provider = e.target.closest("[data-provider]")?.dataset.provider;
      if (provider) {
        const tz = guessTimezone();
        location.href = `/api/auth/${provider}/start?${new URLSearchParams({ tz, currency: guessCurrency(tz) })}`;
        return;
      }
      const eye = e.target.closest("[data-pw]");
      if (eye) {
        const input = eye.previousElementSibling;
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        eye.textContent = show ? "Hide" : "Show";
      }
    });

    root.addEventListener("input", (e) => {
      e.target.removeAttribute("aria-invalid");
    });

    // Telegram: open the bot at once (a window opened later would be blocked), then ask the server every 2 seconds.
    const telegram = async () => {
      const win = window.open("", "_blank");
      try {
        const tz = guessTimezone();
        const { token: tg, url } = await api.post("/auth/telegram/start", { timezone: tz, currency: guessCurrency(tz) });
        if (win) win.location.href = url;
        draw("tg_wait", url);
        const until = Date.now() + 10 * 60_000;
        while (root.isConnected && root.querySelector("#authForm")?.dataset.mode === "tg_wait" && Date.now() < until) {
          await new Promise((r) => setTimeout(r, 2000));
          const out = await api.post("/auth/telegram/poll", { token: tg }).catch((ex) => (ex.status ? Promise.reject(ex) : { done: false }));
          if (out.done) return done(out);
        }
      } catch (ex) {
        win?.close();
        draw("phone");
        showError(ex.status ? ex.message : "Cannot reach the server. Check your connection and try again.");
      }
    };

    const done = (out) => {
      root.remove();
      // main.js shows the CRM once its first page is drawn.
      history.replaceState(null, "", location.pathname);
      resolve(out);
    };

    root.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const mode = form.dataset.mode;
      const v = (id) => (root.querySelector(`#${id}`)?.value ?? "").trim();
      const err = root.querySelector("#authErr");
      const fail = (msg, field) => {
        err.textContent = t(msg);
        err.classList.add("on");
        if (field) {
          const el = root.querySelector(`#${field}`);
          el?.setAttribute("aria-invalid", "true");
          el?.focus();
        }
      };
      err.classList.remove("on");

      if (mode === "register" && !v("a_name")) return fail("Enter your name.", "a_name");
      if (mode === "phone" && !/^\+?[\d\s()-]{7,20}$/.test(v("a_phone"))) return fail("Enter your phone number with the country code, for example +1 555 123 4567.", "a_phone");
      if (mode === "phone_code" && !/^\d{6}$/.test(v("a_code"))) return fail("Enter the 6-digit code.", "a_code");
      if (mode !== "reset" && mode !== "phone" && mode !== "phone_code" && !/^\S+@\S+\.\S+$/.test(v("a_email"))) return fail("Enter a valid email address.", "a_email");
      const pw = root.querySelector("#a_pw")?.value ?? "";
      if (mode === "login" && !pw) return fail("Enter your password.", "a_pw");
      if ((mode === "register" || mode === "reset") && pw.length < 8) return fail("Use at least 8 characters for the password.", "a_pw");
      if (mode === "reset" && pw !== root.querySelector("#a_pw2").value) return fail("The two passwords are different.", "a_pw2");

      const btn = form.querySelector(".auth-go");
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = t({ login: "Signing in…", register: "Sending verification…", forgot: "Sending…", reset: "Saving…", phone: "Sending…", phone_code: "Checking…" }[mode]);
      try {
        if (mode === "phone") {
          await api.post("/auth/phone/start", { phone: v("a_phone") });
          draw("phone_code", v("a_phone"));
        } else if (mode === "phone_code") {
          const tz = guessTimezone();
          done(await api.post("/auth/phone/verify", { phone: v("a_phone"), code: v("a_code"), timezone: tz, currency: guessCurrency(tz) }));
        } else if (mode === "login") done(await api.post("/auth/login", { email: v("a_email"), password: pw, remember: true }));
        else if (mode === "register") {
          const tz = guessTimezone();
          // The workspace is named after the person; they can rename it in Settings.
          await api.post("/auth/register", { business_name: `${v("a_name")}'s workspace`.slice(0, 80), full_name: v("a_name"), email: v("a_email"), password: pw, timezone: tz, currency: guessCurrency(tz) });
          draw("verify_sent", v("a_email"));
        }
        else if (mode === "forgot") {
          await api.post("/auth/forgot", { email: v("a_email") });
          history.replaceState(null, "", "#signin");
          draw("sent", v("a_email"));
        } else {
          // Already signed in here (an owner opening the invite link to try it)? Keep that session.
          const current = await api.get("/auth/me").catch(() => null);
          const out = await api.post("/auth/reset", { token, password: pw, sign_in: !current?.user });
          token = null;
          if (current?.user && out?.signed_in === false) {
            kept = { email: out.email, me: current };
            history.replaceState(null, "", "/app");
            draw("reset_kept", kept);
            return;
          }
          done(await api.get("/auth/me"));
        }
      } catch (ex) {
        btn.disabled = false;
        btn.textContent = label;
        if (ex.code === "reset_link_invalid") return draw("expired");
        fail(ex.status === 0 || !ex.status ? "Cannot reach the server. Check your connection and try again." : ex.message, ex.code === "email_taken" ? "a_email" : null);
      }
    });
  });
}
