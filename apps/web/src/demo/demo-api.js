/*
 * Browser-only demo of VoroniX. Loaded before the app in the demo build
 * (`npm run build:demo`), it answers the web app's /api requests from a saved
 * snapshot of a real server (demo-data.json), so the site runs from static
 * hosting. Any email and password sign in to the demo barbershop; "Create an
 * account" opens an empty business with the name you type. Business setup,
 * services, staff, clients, knowledge and imports are kept while the tab is open.
 */
(function () {
  "use strict";

  var realFetch = window.fetch.bind(window);
  var KEY = "vx-demo-session";
  var memory = null;

  function readSession() {
    try {
      var raw = sessionStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : memory;
    } catch (e) {
      return memory;
    }
  }
  function writeSession(s) {
    memory = s;
    try {
      if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
      else sessionStorage.removeItem(KEY);
    } catch (e) {
      /* storage blocked: the session lives until the page closes */
    }
  }

  var OWNER = { email: "yernazar@voronix.app", password: "voronix2026" };
  function ownerSession() {
    var zone = "UTC";
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch (e) {
      /* keep UTC */
    }
    var keep = readSession();
    return { kind: "fresh", name: "My Business", type: "Beauty salon", full_name: "Yernazar", email: OWNER.email, tz: zone, cur: "USD", settings: keep && keep.email === OWNER.email ? keep.settings : undefined };
  }

  // The link with #empty opens a new, empty business straight away.
  if (location.hash === "#empty" && !/app\.html$/.test(location.pathname)) {
    writeSession(ownerSession());
    location.replace("app.html");
    return;
  }

  /* ---------- the snapshot, moved to today ---------- */

  function pad(n) {
    return (n < 10 ? "0" : "") + n;
  }
  var DATE = /^(\d{4})-(\d{2})-(\d{2})((?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?)?)$/;
  function shiftString(s, days) {
    var m = DATE.exec(s);
    if (!m) return s;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + days));
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()) + m[4];
  }
  function shift(value, days) {
    if (typeof value === "string") return shiftString(value, days);
    if (Array.isArray(value)) return value.map(function (v) { return shift(v, days); });
    if (value && typeof value === "object") {
      var out = {};
      for (var k in value) out[k] = shift(value[k], days);
      return out;
    }
    return value;
  }
  function dayNumber(d) {
    return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
  }

  // Visits, chats and payments keep their place relative to "today".
  var ready = realFetch(new URL("demo-data.json", document.baseURI).href)
    .then(function (r) {
      return r.json();
    })
    .then(function (data) {
      var days = dayNumber(new Date()) - dayNumber(new Date(data.capturedOn));
      ["demo", "fresh"].forEach(function (k) {
        data[k].bootstrap = shift(data[k].bootstrap, days);
      });
      return data;
    });

  /* ---------- answers ---------- */

  function reply(status, body) {
    return new Response(status === 204 ? null : JSON.stringify(body), { status: status, headers: { "Content-Type": "application/json" } });
  }
  function copy(x) {
    return JSON.parse(JSON.stringify(x));
  }

  /** Team and roles in the demo: the owner plus three sample people, kept in the tab like every other change. */
  function teamOf(data, s) {
    if (!s.team) {
      var me = meFor(data, s).user;
      s.team = [
        { id: me.id, email: me.email, full_name: me.full_name, role: "owner", master_id: null, created_at: "2026-10-29 10:00", last_login_at: "2026-12-03 09:12", status: "active" },
        { id: "8d1f6c1e-0a51-4d1c-9a6a-2f1d7a3b0c01", email: "aigerim@barberista.kz", full_name: "Aigerim S.", role: "admin", master_id: null, created_at: "2026-11-02 12:30", last_login_at: "2026-12-03 10:05", status: "active" },
        { id: "8d1f6c1e-0a51-4d1c-9a6a-2f1d7a3b0c02", email: "accounts@barberista.kz", full_name: "Saule M.", role: "accountant", master_id: null, created_at: "2026-11-10 15:00", last_login_at: "2026-12-01 18:40", status: "active" },
        { id: "8d1f6c1e-0a51-4d1c-9a6a-2f1d7a3b0c03", email: "timur@barberista.kz", full_name: "Timur B.", role: "master", master_id: "MS-01", created_at: "2026-11-20 11:15", last_login_at: null, status: "invited" },
      ];
    }
    return s.team;
  }

  function meFor(data, s) {
    var me = copy(data[s.kind].me);
    if (s.kind === "fresh") {
      me.user.full_name = s.full_name || me.user.full_name;
      me.user.email = s.email || me.user.email;
      me.business.name = s.name || me.business.name;
      me.business.timezone = s.tz || me.business.timezone;
      me.business.currency = s.cur || me.business.currency;
    } else if (s.email) {
      me.user.email = s.email;
    }
    if (s.settings && s.settings.name) me.business.name = s.settings.name;
    // The demo person is the owner: every page and the owner's start panel.
    me.user.pages = ["dashboard", "inbox", "pipeline", "calendar", "clients", "services", "staff", "payments", "knowledge", "analytics", "database", "integrations", "team", "business"];
    me.user.dashboard = "owner";
    me.user.permissions = ["clients:delete"];
    return me;
  }

  function bootstrapFor(data, s) {
    var b = copy(data[s.kind].bootstrap);
    if (s.kind === "fresh") {
      if (s.name) b.settings.name = b.business.name = s.name;
      if (s.type) b.settings.type = s.type;
      if (s.tz) b.business.timezone = s.tz;
      if (s.cur) b.business.currency = s.cur;
    }
    // Business setup edits live in this browser tab's session.
    if (s.settings) {
      for (var k in s.settings) b.settings[k] = s.settings[k];
      if (s.settings.name) b.business.name = s.settings.name;
    }
    // So do services, staff, clients and knowledge added in the demo.
    var added = s.added || {};
    ["services", "masters", "master_services", "clients", "knowledge"].forEach(function (col) {
      (added[col] || []).forEach(function (row) {
        b[col] = b[col].filter(function (x) { return x.id !== row.id; }).concat([row]);
      });
    });
    return b;
  }

  function upsert(s, col, row) {
    s.added = s.added || {};
    s.added[col] = (s.added[col] || []).filter(function (x) { return x.id !== row.id; }).concat([row]);
  }
  function nextId(data, s, col, prefix, width) {
    var max = 0;
    bootstrapFor(data, s)[col].forEach(function (x) {
      var n = parseInt(String(x.id).replace(/\D/g, ""), 10);
      if (n > max) max = n;
    });
    var n = String(max + 1);
    while (n.length < width) n = "0" + n;
    return prefix + n;
  }

  /* Import without a server: the same matching rules as POST /api/import. */
  var TRANSLIT = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sh", ы: "y", э: "e", ю: "yu", я: "ya", ә: "a", ғ: "g", қ: "k", ң: "n", ө: "o", ұ: "u", ү: "u", һ: "h", і: "i" };
  function codeFor(name, used) {
    var latin = name.toLowerCase().replace(/['’`]/g, "").split("").map(function (ch) { return TRANSLIT[ch] || ch; }).join("").replace(/[^a-z]+/g, " ").trim();
    var words = latin.split(" ").filter(Boolean);
    var p = ((words.length >= 2 ? words[0][0] + words[1][0] : (words[0] || "").slice(0, 2)) + "XX").slice(0, 2).toUpperCase();
    for (var a = -1; a < 26 * 26; a++) {
      var prefix = a < 0 ? p : String.fromCharCode(65 + Math.floor(a / 26), 65 + (a % 26));
      for (var n = 1; n <= 99; n++) {
        var code = prefix + "-" + (n < 10 ? "0" : "") + n;
        if (!used[code]) return code;
      }
    }
    return null;
  }
  var key = function (v) { return String(v || "").trim().toLowerCase().replace(/\s+/g, " "); };
  var digits = function (v) { return String(v || "").replace(/\D/g, "").slice(-10); };

  function importRows(data, s, body) {
    var b = bootstrapFor(data, s);
    var r = { settings: 0, services: { created: 0, updated: 0 }, staff: { created: 0, updated: 0 }, clients: { created: 0, skipped: 0 }, knowledge: { created: 0, skipped: 0 } };
    var touched = {};
    var set = body.settings || {};
    Object.keys(set).forEach(function (k) {
      if (set[k] === "" || set[k] == null) return;
      s.settings = s.settings || {};
      s.settings[k] = set[k];
      r.settings++;
      touched.settings = 1;
    });
    var used = {}, byName = {};
    b.services.forEach(function (x) { used[x.id] = 1; byName[key(x.name)] = x; });
    (body.services || []).forEach(function (x) {
      var found = byName[key(x.name)];
      var id = found ? found.id : x.code && !used[x.code] ? x.code : codeFor(x.name, used);
      used[id] = 1;
      var row = { id: id, name: x.name, category: x.category || (found && found.category) || "", duration_min: x.duration_min, price_kzt: x.price_kzt, is_active: true };
      upsert(s, "services", row);
      byName[key(x.name)] = row;
      r.services[found ? "updated" : "created"]++;
      touched.services = 1;
    });
    var masters = bootstrapFor(data, s).masters;
    (body.staff || []).forEach(function (x) {
      var found = masters.filter(function (m) { return key(m.full_name) === key(x.full_name); })[0];
      var id = found ? found.id : nextId(data, s, "masters", "MS-", 2);
      upsert(s, "masters", { id: id, full_name: x.full_name, specialization: x.specialization || (found && found.specialization) || "", work_start: x.work_start || (found && found.work_start) || "09:00", work_end: x.work_end || (found && found.work_end) || "20:00", days: x.days || (found && found.days) || [1, 2, 3, 4, 5, 6], is_active: true });
      (x.services || []).forEach(function (n) {
        var svc = byName[key(n)];
        if (svc) upsert(s, "master_services", { id: id + "__" + svc.id, master_id: id, service_code: svc.id, skill_level: "Senior", since_date: new Date().toISOString().slice(0, 10) });
      });
      r.staff[found ? "updated" : "created"]++;
      touched.masters = touched.master_services = 1;
    });
    var seen = {}, last = 0;
    var top = function (id) { return parseInt(String(id).replace(/\D/g, ""), 10) || 0; };
    bootstrapFor(data, s).clients.forEach(function (c) {
      seen[c.phone ? digits(c.phone) : "n:" + key(c.display_name)] = 1;
      last = Math.max(last, top(c.id));
    });
    (body.clients || []).forEach(function (x) {
      var k = x.phone ? digits(x.phone) : "n:" + key(x.display_name);
      if (seen[k]) return void r.clients.skipped++;
      seen[k] = 1;
      upsert(s, "clients", { id: "CL-" + String(++last).padStart(4, "0"), display_name: x.display_name, phone: x.phone || "", notes: x.notes || "", created_at: new Date().toISOString().slice(0, 16).replace("T", " ") });
      r.clients.created++;
      touched.clients = 1;
    });
    var known = {}, kb = 0;
    bootstrapFor(data, s).knowledge.forEach(function (k) {
      known[key(k.title) + "\n" + String(k.content).trim()] = 1;
      kb = Math.max(kb, top(k.id));
    });
    (body.knowledge || []).forEach(function (x) {
      var k = key(x.title) + "\n" + String(x.content).trim();
      if (known[k]) return void r.knowledge.skipped++;
      known[k] = 1;
      upsert(s, "knowledge", { id: "KB-" + ++kb, title: x.title, category: x.category || "General", content: x.content, updated_at: new Date().toISOString() });
      r.knowledge.created++;
      touched.knowledge = 1;
    });
    writeSession(s);
    changed(Object.keys(touched));
    return r;
  }

  /* "Teach the AI" without a server: the same patterns as the built-in rule engine. */
  var TEACH_RULES = [
    [/(акци|скидк|промо|бонус|подар|бесплатн|кэшбэк|promo|discount|sale|offer|%)/i, "Promotions"],
    [/(правил|нельзя|обязательн|опоздан|отмен|перенос|штраф|запрещ|must|rule|policy|late|cancel)/i, "Rules"],
    [/(₸|\$|тенге|цен|стоит|прайс|price|min\b)/i, "Prices"],
    [/\?/, "FAQ"],
  ];
  function organise(text) {
    var settings = {};
    var entries = [];
    String(text)
      .replace(/\r/g, "")
      .split(/\n+/)
      .map(function (x) { return x.replace(/^[-•*]\s*/, "").trim(); })
      .filter(Boolean)
      .forEach(function (line) {
        var m;
        if ((m = /^(?:слоган|девиз|slogan|catchphrase|tagline)\s*[:\-]?\s*[«"“]?([^»"”]+?)[»"”]?\.?$/i.exec(line))) return (settings.catchphrase = m[1].trim());
        if ((m = /^(?:часы работы|график работы|режим работы|opening hours|hours)\s*[:\-]?\s*(.+)$/i.exec(line)) && /\d/.test(m[1])) return (settings.hours = m[1].replace(/\.$/, "").trim());
        if ((m = /^(?:адрес|address)\s*[:\-]?\s*(.+)$/i.exec(line))) return (settings.address = m[1].replace(/\.$/, "").trim());
        if ((m = /^(?:телефон|phone)\s*[:\-]?\s*(\+?[\d\s()-]{7,})/i.exec(line))) return (settings.phone = m[1].replace(/\.$/, "").trim());
        if (/:$/.test(line)) return; // a heading such as "Rules:"
        var rule = TEACH_RULES.find(function (r) { return r[0].test(line); });
        var words = line.replace(/[«»"“”]/g, "").split(/\s+/);
        entries.push({ title: words.slice(0, 6).join(" ").replace(/[,.:;!?]+$/, "") + (words.length > 6 ? "…" : ""), category: rule ? rule[1] : "General", content: line });
      });
    return { entries: entries, settings: settings, engine: "offline-rules (demo)" };
  }

  var COLLECTION = {
    "/settings": "settings",
    "/services": "services",
    "/masters": "masters",
    "/master-services": "master_services",
    "/clients": "clients",
    "/client-channels": "client_channels",
    "/appointments": "appointments",
    "/payments": "payments",
    "/conversations": "conversations",
    "/knowledge": "knowledge",
  };

  function noShows(data, s, month) {
    var m = /^(\d{4})-(\d{2})$/.exec(month || "");
    if (!m) return [];
    var now = new Date();
    var offset = (+m[1] * 12 + +m[2] - 1) - (now.getFullYear() * 12 + now.getMonth());
    return copy(data[s.kind].noShows[offset] || []);
  }

  // Same answer shape as GET /api/search on the server: clients, services, visits.
  function searchDemo(b, q) {
    q = String(q || "").trim();
    if (q.length < 2) return { q: q, clients: [], services: [], visits: [] };
    var low = q.toLowerCase();
    var digits = q.replace(/\D/g, "");
    if (digits.length >= 4 && digits.charAt(0) === "8") digits = digits.slice(1);
    var has = function (v) { return String(v || "").toLowerCase().indexOf(low) >= 0; };
    var byId = function (list) { var m = {}; (list || []).forEach(function (x) { m[x.id] = x; }); return m; };
    var C = byId(b.clients), Sv = byId(b.services), M = byId(b.masters);
    var clients = (b.clients || []).filter(function (c) {
      return has(c.display_name) || has(c.id) || (digits.length >= 3 && String(c.phone || "").replace(/\D/g, "").indexOf(digits) >= 0);
    }).slice(0, 6).map(function (c) { return { id: c.id, display_name: c.display_name, phone: c.phone || "" }; });
    var services = (b.services || []).filter(function (x) { return has(x.name) || has(x.id) || has(x.category); }).slice(0, 6)
      .map(function (x) { return { id: x.id, name: x.name, category: x.category, price_kzt: x.price_kzt, duration_min: x.duration_min }; });
    var visits = (b.appointments || []).filter(function (a) {
      return has(a.id) || has((C[a.client_id] || {}).display_name) || has((Sv[a.service_code] || {}).name) || has((M[a.master_id] || {}).full_name);
    }).sort(function (x, y) { return x.start_datetime < y.start_datetime ? 1 : -1; }).slice(0, 6).map(function (a) {
      return { id: a.id, start_datetime: a.start_datetime, status: a.status, master_id: a.master_id, client: (C[a.client_id] || {}).display_name || a.client_id, service: (Sv[a.service_code] || {}).name || a.service_code, master: (M[a.master_id] || {}).full_name || a.master_id };
    });
    return { q: q, clients: clients, services: services, visits: visits };
  }


  /* The owner's start panel from the saved snapshot, with the same rules as /api/dashboard/owner. */
  function ownerDashboard(b) {
    var now = new Date();
    var p2 = function (n) { return (n < 10 ? "0" : "") + n; };
    var ymdOf = function (d) { return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()); };
    var stamp = function (d) { return ymdOf(d) + " " + p2(d.getHours()) + ":" + p2(d.getMinutes()); };
    var plus = function (d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; };
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var monday = plus(today, -((today.getDay() + 6) % 7));
    var month = new Date(today.getFullYear(), today.getMonth(), 1);
    var prevMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    var price = {}, sname = {};
    b.services.forEach(function (x) { price[x.id] = x.price_kzt; sname[x.id] = x.name; });
    var A = b.appointments;
    var inRange = function (v, s, e) { return v >= stamp(s) && v < stamp(e); };
    function kpi(s, e, ps, pe) {
      function part(s, e) {
        var done = A.filter(function (a) { return a.status === "Completed" && inRange(a.start_datetime, s, e); });
        return {
          revenue: done.reduce(function (t, a) { return t + (price[a.service_code] || 0); }, 0),
          completed: done.length,
          no_shows: A.filter(function (a) { return a.status === "No-show" && inRange(a.start_datetime, s, e); }).length,
          bookings: A.filter(function (a) { return inRange(a.created_at || "", s, e); }).length,
          new_clients: b.clients.filter(function (c) { return inRange(c.created_at || "", s, e); }).length,
        };
      }
      var c = part(s, e), p = part(ps, pe);
      return { revenue: c.revenue, prev_revenue: p.revenue, bookings: c.bookings, prev_bookings: p.bookings, new_clients: c.new_clients, prev_new_clients: p.new_clients, completed: c.completed, prev_completed: p.completed, no_shows: c.no_shows, prev_no_shows: p.no_shows };
    }
    var span = now - month;
    var kpis = {
      today: kpi(today, now, plus(today, -1), new Date(now - 864e5)),
      week: kpi(monday, now, plus(monday, -7), new Date(now - 7 * 864e5)),
      month: kpi(month, now, prevMonth, new Date(Math.min(+month, +prevMonth + span))),
    };
    var revenue = [];
    for (var i = 29; i >= 0; i--) {
      var d = ymdOf(plus(today, -i));
      var done = A.filter(function (a) { return a.status === "Completed" && a.start_datetime.slice(0, 10) === d; });
      revenue.push({ day: d, revenue: done.reduce(function (t, a) { return t + (price[a.service_code] || 0); }, 0), visits: done.length });
    }
    var mins = function (t) { return +t.slice(0, 2) * 60 + +t.slice(3, 5); };
    var weekEnd = plus(monday, 7);
    var active = b.masters.filter(function (m) { return m.is_active !== false; });
    var utilization = active.map(function (m) {
      var cap = 0;
      for (var k = 0; k < 7; k++) if (m.days.indexOf(plus(monday, k).getDay()) >= 0) cap += mins(m.work_end) - mins(m.work_start);
      var booked = A.filter(function (a) { return a.master_id === m.id && a.status !== "Cancelled" && inRange(a.start_datetime, monday, weekEnd); })
        .reduce(function (t, a) { return t + mins(a.end_datetime.slice(11)) - mins(a.start_datetime.slice(11)); }, 0);
      return { id: m.id, full_name: m.full_name, capacity_min: cap, booked_min: booked, pct: cap ? Math.min(100, Math.round((100 * booked) / cap)) : 0 };
    }).sort(function (x, y) { return y.pct - x.pct; });
    var from30 = ymdOf(plus(today, -29));
    var top = {};
    A.forEach(function (a) {
      if (a.status !== "Completed" || a.start_datetime.slice(0, 10) < from30 || a.start_datetime > stamp(now)) return;
      top[a.service_code] = top[a.service_code] || { id: a.service_code, name: sname[a.service_code], visits: 0, revenue: 0 };
      top[a.service_code].visits++;
      top[a.service_code].revenue += price[a.service_code] || 0;
    });
    var C = b.conversations;
    var todayStr = ymdOf(today);
    var working = active.filter(function (m) { return m.days.indexOf(today.getDay()) >= 0; }).map(function (m) {
      var mine = A.filter(function (a) { return a.master_id === m.id && a.start_datetime.slice(0, 10) === todayStr; });
      var next = mine.filter(function (a) { return (a.status === "Booked" || a.status === "Confirmed") && a.start_datetime >= stamp(now); })[0];
      return { id: m.id, full_name: m.full_name, specialization: m.specialization, work_start: m.work_start, work_end: m.work_end, visits: mine.filter(function (a) { return a.status !== "Cancelled"; }).length, next_at: next ? next.start_datetime.slice(11) : null };
    });
    var rating = active.map(function (m) {
      var done = A.filter(function (a) { return a.master_id === m.id && a.status === "Completed" && inRange(a.start_datetime, month, now); });
      return { id: m.id, full_name: m.full_name, visits: done.length, revenue: done.reduce(function (t, a) { return t + (price[a.service_code] || 0); }, 0) };
    }).sort(function (x, y) { return y.revenue - x.revenue; });
    return {
      timezone: b.business.timezone,
      currency: b.business.currency,
      clock: { today: todayStr, now: stamp(now), dow: today.getDay() },
      kpis: kpis,
      revenue_30d: revenue,
      utilization: utilization,
      top_services: Object.keys(top).map(function (k) { return top[k]; }).sort(function (x, y) { return y.revenue - x.revenue; }).slice(0, 5),
      ai: {
        closed_by_ai: C.filter(function (c) { return !c.needs_human && c.messages.some(function (m) { return m.from === "ai"; }) && !c.messages.some(function (m) { return m.from === "admin"; }); }).length,
        chats: C.length,
        booked_by_ai: A.filter(function (a) { return a.source !== "Admin" && (a.created_at || "") >= ymdOf(plus(today, -30)); }).length,
        handed_to_human: C.filter(function (c) { return c.needs_human; }).length,
      },
      working_today: working,
      rating: rating,
      audit: [],
    };
  }

  var NOT_SAVED = "This is a demo, so changes are not saved. The full version runs on a server.";

  function route(data, method, path, query, body) {
    var s = readSession();
    if (method === "GET" && path === "/health") return reply(200, { status: "ok", ai_engine: "offline-rules" });
    if (method === "GET" && path === "/auth/config") return reply(200, data.config);
    if (method === "POST" && path === "/auth/login") {
      // The owner's own empty business.
      if (body && String(body.email).toLowerCase() === OWNER.email) {
        if (body.password !== OWNER.password) return reply(401, { error: "invalid", message: "Wrong email or password." });
        writeSession(ownerSession());
        return reply(200, meFor(data, readSession()));
      }
      writeSession({ kind: "demo", email: body && body.email });
      return reply(200, meFor(data, readSession()));
    }
    if (method === "POST" && path === "/auth/register") {
      writeSession({
        kind: "fresh",
        name: body && body.business_name,
        type: body && body.business_type,
        full_name: body && body.full_name,
        email: body && body.email,
        tz: body && body.timezone,
        cur: body && body.currency,
      });
      return reply(200, meFor(data, readSession()));
    }
    if (method === "POST" && path === "/auth/logout") {
      writeSession(null);
      return reply(204);
    }
    if (method === "POST" && path === "/auth/forgot") return reply(200, { ok: true });
    if (path.indexOf("/auth/") === 0 && path !== "/auth/me") return reply(400, { error: "demo", message: "Reset links do not work in the demo. Sign in with any email and password." });
    if (!s) return reply(401, { error: "unauthorized", message: "Please sign in." });

    if (method === "GET") {
      if (path === "/team") return reply(200, { me: meFor(data, s).user.id, roles: ["owner", "admin", "accountant", "master"], members: copy(teamOf(data, s)) });
      if (path === "/auth/me") return reply(200, meFor(data, s));
      if (path === "/bootstrap") return reply(200, bootstrapFor(data, s));
      if (path === "/dashboard/owner") return reply(200, ownerDashboard(bootstrapFor(data, s)));
      if (path === "/reports/export") return reply(403, { error: "demo", message: "The report file is made by the server. It works in the full version." });
      if (path === "/integrations") return reply(200, copy(data[s.kind].integrations));
      if (path === "/analytics/ai") return reply(200, copy(data[s.kind].ai));
      if (path === "/analytics/no-shows") return reply(200, noShows(data, s, query.get("month")));
      if (path === "/search") return reply(200, searchDemo(bootstrapFor(data, s), query.get("q")));
      if (COLLECTION[path]) return reply(200, bootstrapFor(data, s)[COLLECTION[path]]);
      return reply(404, { error: "not_found", message: "Not available in the demo." });
    }
    if (method === "POST" && path === "/team" && body) {
      var tm = teamOf(data, s);
      if (tm.some(function (m) { return m.email === String(body.email).toLowerCase(); })) return reply(409, { error: "email_taken", message: "This email already has a VoroniX account." });
      if (body.role === "master" && !body.master_id) return reply(400, { error: "master_required", message: "Pick the staff card this person works as." });
      var nm = { id: "demo-" + Date.now(), email: String(body.email).toLowerCase(), full_name: body.full_name, role: body.role, master_id: body.role === "master" ? body.master_id : null, created_at: new Date().toISOString().slice(0, 16).replace("T", " "), last_login_at: null, status: "invited" };
      tm.push(nm);
      writeSession(s);
      return reply(201, nm);
    }
    var tmId = /^\/team\/([^/]+)$/.exec(path);
    if (tmId && (method === "PATCH" || method === "DELETE")) {
      var list = teamOf(data, s);
      var found = list.filter(function (m) { return m.id === tmId[1]; })[0];
      if (!found) return reply(404, { error: "not_found", message: "Team member not found" });
      if (found.id === meFor(data, s).user.id) return reply(400, { error: "own_role", message: "You cannot change your own role. Ask another owner." });
      if (method === "DELETE") s.team = list.filter(function (m) { return m.id !== found.id; });
      else {
        if (body.role === "master" && !body.master_id) return reply(400, { error: "master_required", message: "Pick the staff card this person works as." });
        found.role = body.role;
        found.master_id = body.role === "master" ? body.master_id : null;
      }
      writeSession(s);
      return reply(method === "DELETE" ? 204 : 200, method === "DELETE" ? undefined : found);
    }
    if (method === "POST" && path === "/ai/teach") return reply(200, organise(body && body.text));
    if (method === "POST" && path === "/import" && body) return reply(200, importRows(data, s, body));
    if (method === "POST" && path === "/import/ai") return reply(400, { error: "ai_off", message: "Claude does not run in the demo, so PDF files and photos cannot be read here. Excel, Word, CSV and text work." });
    if (method === "POST" && path === "/knowledge" && body) {
      var kb = { id: nextId(data, s, "knowledge", "KB-", 1), title: body.title, category: body.category || "General", content: body.content, updated_at: new Date().toISOString() };
      upsert(s, "knowledge", kb);
      writeSession(s);
      changed(["knowledge"]);
      return reply(201, kb);
    }
    var svc = /^\/services\/([^/]+)$/.exec(path);
    if (method === "PUT" && svc && body) {
      var row = { id: decodeURIComponent(svc[1]), name: body.name, category: body.category || "", duration_min: body.duration_min, price_kzt: body.price_kzt, is_active: body.is_active !== false };
      upsert(s, "services", row);
      writeSession(s);
      changed(["services"]);
      return reply(200, row);
    }
    var ms = /^\/masters(?:\/([^/]+))?$/.exec(path);
    if (ms && body && ((method === "POST" && !ms[1]) || (method === "PUT" && ms[1]))) {
      var id = ms[1] ? decodeURIComponent(ms[1]) : nextId(data, s, "masters", "MS-", 2);
      var m = { id: id, full_name: body.full_name, specialization: body.specialization || "", work_start: body.work_start, work_end: body.work_end, days: body.days || [], is_active: body.is_active !== false };
      upsert(s, "masters", m);
      s.added.master_services = (s.added.master_services || []).filter(function (x) { return x.master_id !== id; });
      (body.service_codes || []).forEach(function (code) {
        upsert(s, "master_services", { id: id + "__" + code, master_id: id, service_code: code, skill_level: "Senior", since_date: new Date().toISOString().slice(0, 10) });
      });
      writeSession(s);
      changed(["masters", "master_services"]);
      return reply(method === "POST" ? 201 : 200, m);
    }
    if (method === "PUT" && path === "/settings" && body) {
      s.settings = Object.assign({}, s.settings, body);
      writeSession(s);
      changed(["settings"]);
      return reply(200, bootstrapFor(data, s).settings);
    }
    // "Load the demo barbershop" switches to the barbershop, as on a real server.
    if (method === "POST" && path === "/admin/reset-demo") {
      writeSession({ kind: "demo", email: s.email });
      return reply(200, { ok: true });
    }
    return reply(403, { error: "demo", message: NOT_SAVED });
  }

  window.fetch = function (input, init) {
    var url = new URL(typeof input === "string" ? input : input.url, location.href);
    var at = url.pathname.indexOf("/api/");
    if (url.origin !== location.origin || at === -1) return realFetch(input, init);
    var method = String((init && init.method) || (typeof input !== "string" && input.method) || "GET").toUpperCase();
    var body = null;
    try {
      body = init && typeof init.body === "string" ? JSON.parse(init.body) : null;
    } catch (e) {
      body = null;
    }
    var path = url.pathname.slice(at + 4);
    return ready.then(function (data) {
      return route(data, method, path, url.searchParams, body);
    });
  };

  // Live updates: the demo has no server, so the stream just reports "connected".
  var RealEventSource = window.EventSource;
  var streams = [];
  // Tells the open app what changed, as the server does after a save.
  function changed(resources) {
    setTimeout(function () {
      streams.forEach(function (es) {
        if (es.readyState === 1 && es.onmessage) es.onmessage({ data: JSON.stringify({ type: "changed", resources: resources }) });
      });
    }, 0);
  }
  function DemoEventSource(url, options) {
    if (String(url).indexOf("/api/") === -1 && RealEventSource) return new RealEventSource(url, options);
    var self = this;
    streams.push(this);
    this.url = String(url);
    this.readyState = 0;
    setTimeout(function () {
      self.readyState = 1;
      if (self.onopen) self.onopen({ type: "open" });
    }, 50);
  }
  DemoEventSource.prototype.close = function () {
    this.readyState = 2;
  };
  DemoEventSource.prototype.addEventListener = function () {};
  DemoEventSource.prototype.removeEventListener = function () {};
  window.EventSource = DemoEventSource;

  /* ---------- a small note on every page ---------- */

  function note() {
    try {
      if (sessionStorage.getItem("vx-demo-note-hidden") === "1") return;
    } catch (e) {
      /* show it */
    }
    if (document.getElementById("vx-demo-note")) return;
    var b = document.createElement("button");
    b.id = "vx-demo-note";
    b.type = "button";
    b.title = "Hide";
    b.textContent = "Demo: any email and password sign in. Business setup, services, staff, clients, imports and AI knowledge are kept while this tab is open.  ×";
    b.style.cssText =
      "position:fixed;z-index:2147483000;left:50%;transform:translateX(-50%);bottom:calc(12px + env(safe-area-inset-bottom,0px));max-width:calc(100% - 24px);padding:8px 14px;border-radius:999px;border:0;background:#141a46;color:#fff;font:600 12px/1.35 Inter,system-ui,sans-serif;box-shadow:0 8px 24px rgba(10,14,42,.28);cursor:pointer;white-space:normal;text-align:center";
    b.addEventListener("click", function () {
      b.remove();
      try {
        sessionStorage.setItem("vx-demo-note-hidden", "1");
      } catch (e) {
        /* hidden until the page reloads */
      }
    });
    document.body.appendChild(b);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", note);
  else note();
})();
