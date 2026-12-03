// Runs before the page paints (plain script, not a module). A browser that was
// signed in last time waits on the CRM's own background; any other browser
// starts loading the sign-in photo at once.
(function () {
  var signedIn = false;
  try { signedIn = localStorage.getItem("vx-signed-in") === "1"; } catch (e) { /* storage can be off */ }
  var root = document.documentElement;
  if (signedIn) { root.className += " vx-in"; return; }
  var small = window.matchMedia("(max-width:760px)").matches;
  var huge = window.matchMedia("(min-width:1921px)").matches;
  var link = document.createElement("link");
  link.rel = "preload";
  link.as = "image";
  link.href = small ? "/auth-sea-small.jpg" : huge ? "/auth-sea.jpg" : "/auth-sea-2880.jpg";
  link.setAttribute("fetchpriority", "high");
  document.head.appendChild(link);
})();
