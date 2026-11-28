/* Kaki - the cover and the intro (Kong 20:00: "a nice cover screen ... they can put their name ... introduce
   themselves"). The cover is also the loading screen: "Get started" wakes up once app.js says the map and data are in
   (kaki:ready). Then one question per screen (name, home station, what Kaki uses), each skippable, then Map view.
   No account, password or email anywhere. The name and home station live only in this phone's localStorage
   ("kaki.user"); app.js reads them into the phone context and the first greeting. A returning visit skips the
   questions ("Continue as <name>", "Not <name>?"). ?fresh=1 forgets them, for the demo. */
(function () {
  "use strict";
  var KEY = "kaki.user";
  var root = document.getElementById("intro");
  if (!root) return;
  var $ = function (id) { return document.getElementById(id); };

  var q = new URLSearchParams(location.search);
  if (q.get("fresh") === "1") { try { localStorage.removeItem(KEY); } catch (e) {} }
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }
  function save(u) { try { localStorage.setItem(KEY, JSON.stringify(u)); } catch (e) {} }
  var clean = function (s, n) { return String(s || "").replace(/[<>"&]/g, "").replace(/\s+/g, " ").trim().slice(0, n); };

  var user = load();
  var draft = { name: (user && user.name) || "", home: (user && user.home) || "Bishan" };
  var STEPS = ["cover", "name", "home", "perms", "ready"];
  var startBtn = $("intro-start"), resetBtn = $("intro-reset"), nameIn = $("intro-name"), homeIn = $("intro-home");

  function show(step) {
    root.dataset.step = step;
    var dots = root.querySelectorAll(".intro-dots i");
    for (var i = 0; i < dots.length; i++) dots[i].classList.toggle("on", dots[i].getAttribute("data-d") === step);
    if (step === "name") { nameIn.value = draft.name; setTimeout(function () { nameIn.focus(); }, 50); }
    if (step === "home") { homeIn.value = draft.home; }
    if (step === "ready") $("intro-hi").textContent = draft.name ? "Hi " + draft.name + "." : "Hi there.";
  }
  function next() {
    var step = root.dataset.step;
    if (step === "name") draft.name = clean(nameIn.value, 30);
    if (step === "home") draft.home = clean(homeIn.value, 40) || "Bishan";
    var i = STEPS.indexOf(step);
    if (i >= 0 && i < STEPS.length - 1) show(STEPS[i + 1]);
  }
  function back() {
    var i = STEPS.indexOf(root.dataset.step);
    if (i > 1) show(STEPS[i - 1]);
  }
  function finish() {
    user = { name: draft.name, home: draft.home || "Bishan" };
    save(user);
    root.classList.add("done");
    setTimeout(function () { root.hidden = true; }, 460);
    document.dispatchEvent(new CustomEvent("kaki:user", { detail: user }));
  }

  // The cover waits for the map and the data (app.js fires kaki:ready); a 6 s safety so it never sticks.
  var readyDone = false;
  function ready() {
    if (readyDone) return; readyDone = true;
    startBtn.disabled = false;
    if (user && user.name) {
      startBtn.textContent = "Continue as " + user.name;
      resetBtn.textContent = "Not " + user.name + "?";
      resetBtn.hidden = false;
    } else startBtn.textContent = "Get started";
  }
  if (window.kaki && window.kaki.ready) ready();
  document.addEventListener("kaki:ready", ready);
  setTimeout(ready, 6000);

  startBtn.addEventListener("click", function () { if (user && user.name) finish(); else show("name"); });
  resetBtn.addEventListener("click", function () {
    try { localStorage.removeItem(KEY); } catch (e) {}
    user = null; draft = { name: "", home: "Bishan" };
    resetBtn.hidden = true; startBtn.textContent = "Get started";
    show("name");
  });
  root.querySelectorAll("[data-next]").forEach(function (b) { b.addEventListener("click", next); });
  root.querySelectorAll("[data-skip]").forEach(function (b) {
    b.addEventListener("click", function () {
      var step = root.dataset.step;
      if (step === "name") nameIn.value = draft.name; // skip keeps what was there (blank on a first visit)
      if (step === "home") homeIn.value = draft.home;
      next();
    });
  });
  $("intro-go").addEventListener("click", finish);
  [nameIn, homeIn].forEach(function (inp) { inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); next(); } }); });

  // Swipe left for Next, right for Back (not on the cover, which waits for the map).
  var x0 = null;
  root.addEventListener("touchstart", function (e) { x0 = e.touches[0].clientX; }, { passive: true });
  root.addEventListener("touchend", function (e) {
    if (x0 == null || root.dataset.step === "cover") { x0 = null; return; }
    var dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (dx < -60) { if (root.dataset.step === "ready") finish(); else next(); }
    else if (dx > 60) back();
  }, { passive: true });

  window.kakiIntro = { user: function () { return load(); }, show: show, finish: finish };
})();
