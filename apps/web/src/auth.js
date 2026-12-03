// Sign-in, sign-up, "forgot password" and "set a new password" screens.
// Full-screen sea photo, the VoroniX name on the left and a glass card with the form.
// Shown before the CRM loads when there is no session; resolves with
// { user, business } once the person is signed in.

import "./auth.css";
import { api } from "./api.js";
import { logoMark } from "./logo.js";
import { esc } from "./util.js";
import { initLanguageControl, languageControl, localize, t } from "./i18n.js";

const ERRORS = {
  google_failed: "Google sign-in did not finish. Please try again.",
  google_cancelled: "Google sign-in was cancelled.",
  google_unverified: "This Google account has no verified email address.",
  google_off: "Google sign-in is not available yet. Use your email instead.",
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

// Shown only when the server has Google keys (GET /auth/config says so), under the main button.
function googleBlock(cfg) {
  if (!cfg.google) return "";
  return `<div class="auth-or"><span>or</span></div><button type="button" class="auth-google" data-google>${GOOGLE_G}<span>Continue with Google</span></button>`;
}

const pwField = (id, label, auto) => `<div class="auth-f"><label for="${id}">${label}</label><div class="auth-pw"><input id="${id}" type="password" autocomplete="${auto}" placeholder="${auto === "new-password" ? "At least 8 characters" : "Your password"}" ${auto === "new-password" ? 'minlength="8"' : ""} required></div></div>`;

const FORMS = {
  login: (cfg) => `<form class="auth-card" id="authForm" data-mode="login" novalidate>
  <h2>Sign in</h2>
  <p class="sub">Welcome back. Sign in to your workspace.</p>
  <div class="auth-err" id="authErr" role="alert"></div>
  <div class="auth-f"><label for="a_email">Work email</label><input id="a_email" type="email" autocomplete="email" placeholder="name@company.com" required autofocus></div>
  ${pwField("a_pw", `<span class="auth-lab">Password<a data-mode="forgot" href="#forgot">Forgot password?</a></span>`, "current-password")}
  <button class="auth-go" type="submit">Sign in</button>
  ${googleBlock(cfg)}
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
  ${googleBlock(cfg)}
  <p class="auth-switch">Already have an account? <a data-mode="login" href="#signin">Sign in</a></p>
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
  if (h === "forgot") return { mode: "forgot" };
  const err = /error=(\w+)/.exec(h)?.[1];
  return { mode: "login", error: err ? (ERRORS[err] ?? "Sign-in did not finish. Please try again.") : null };
}

const HASH = { login: "#signin", register: "#signup", forgot: "#forgot" };

export function showAuth() {
  return new Promise((resolve) => {
    document.getElementById("app").hidden = true;
    const root = document.createElement("div");
    root.className = "auth";
    document.body.appendChild(root);
    document.title = "Sign in · VoroniX";

    let cfg = { google: false, support_email: null };
    const start = fromHash();
    let token = start.token ?? null;

    const draw = (mode, extra) => {
      const help = cfg.support_email ? `<a href="mailto:${esc(cfg.support_email)}">Help</a>` : "";
      root.innerHTML = `<div class="auth-bg" aria-hidden="true"></div>
        <main class="auth-main">${BRAND}<div class="auth-panel">${FORMS[mode](cfg, extra)}</div></main>
        <footer class="auth-foot">${GLOBE}${languageControl(true)}${help}<span class="auth-grow"></span><span class="auth-copy">© ${new Date().getFullYear()} VoroniX</span></footer>`;
      localize(root);
      initLanguageControl(root);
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
    draw(start.mode === "reset" ? "reset" : start.mode === "verifying" ? "verifying" : start.mode);
    if (start.error) showError(start.error);
    api
      .get("/auth/config")
      .then((c) => {
        cfg = c;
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


    root.addEventListener("click", (e) => {
      const sw = e.target.closest("a[data-mode],[data-mode-btn]");
      if (sw) {
        e.preventDefault();
        switchTo(sw.dataset.mode || sw.dataset.modeBtn);
        return;
      }
      if (e.target.closest("[data-google]")) {
        const tz = guessTimezone();
        const currency = guessCurrency(tz);
        location.href = `/api/auth/google/start?${new URLSearchParams({ tz, currency })}`;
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

    const done = (out) => {
      root.remove();
      document.getElementById("app").hidden = false;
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
        err.textContent = msg;
        err.classList.add("on");
        if (field) {
          const el = root.querySelector(`#${field}`);
          el?.setAttribute("aria-invalid", "true");
          el?.focus();
        }
      };
      err.classList.remove("on");

      if (mode === "register" && !v("a_name")) return fail("Enter your name.", "a_name");
      if (mode !== "reset" && !/^\S+@\S+\.\S+$/.test(v("a_email"))) return fail("Enter a valid email address.", "a_email");
      const pw = root.querySelector("#a_pw")?.value ?? "";
      if (mode === "login" && !pw) return fail("Enter your password.", "a_pw");
      if ((mode === "register" || mode === "reset") && pw.length < 8) return fail("Use at least 8 characters for the password.", "a_pw");
      if (mode === "reset" && pw !== root.querySelector("#a_pw2").value) return fail("The two passwords are different.", "a_pw2");

      const btn = form.querySelector(".auth-go");
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = { login: "Signing in…", register: "Sending verification…", forgot: "Sending…", reset: "Saving…" }[mode];
      try {
        if (mode === "login") done(await api.post("/auth/login", { email: v("a_email"), password: pw, remember: true }));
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
          await api.post("/auth/reset", { token, password: pw });
          token = null;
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
