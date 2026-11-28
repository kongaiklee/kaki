/* Kaki - the demo friend, Sam (simulated; Kong says so on stage). Built only on window.kaki, like email.js.
   Tap "Add demo friend" (#friend-btn):
   - Play: Sam walks Research's leg (data/friend_leg.geojson: Holland Village MRT to the corridor under the Holland Road
     bridge, 1,615 m, routing.openstreetmap.de) in step with your progress, so you both reach the meet point together.
     If you are already past it, he waits a little ahead on your route.
   - Live: Sam appears about 300 m away and walks toward you at about 1.3 m/s (?sam=N sets the speed in m/s).
   Kaki is told when he sets off and when he is within 20 m; then he walks with you. Tap again to send Sam home. */
(function () {
  "use strict";
  var k = window.kaki, btn = document.getElementById("friend-btn");
  if (!k || !btn) return;

  var SPEED = Number(new URLSearchParams(location.search).get("sam")) || 1.3; // m/s, Live
  var MEET_M = 20, START_AWAY_M = 300, AHEAD_M = 400;
  var leg = null, legCum = [0], legLen = 0, legFrom = "Holland Village MRT";
  var sam = null, pendingStart = false;

  fetch("data/friend_leg.geojson").then(function (r) { return r.ok ? r.json() : null; }).then(function (g) {
    if (!g) return;
    g.features.forEach(function (f) {
      if (f.geometry.type === "LineString") leg = f.geometry.coordinates.map(function (c) { return [c[1], c[0]]; });
      else if (f.properties && f.properties.id === "F0" && f.properties.name) legFrom = f.properties.name.replace(/\s*\(.*\)\s*$/, "");
    });
    if (leg) for (var i = 1; i < leg.length; i++) legCum.push(legCum[i - 1] + k.haversine(leg[i - 1], leg[i]));
    legLen = legCum[legCum.length - 1] || 0;
  }).catch(function (e) { console.warn("friend_leg.geojson not loaded", e); });

  // ---------- geometry ----------
  function lerp(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
  function along(line, cum, m) {
    if (m <= 0) return line[0].slice();
    if (m >= cum[cum.length - 1]) return line[line.length - 1].slice();
    var i = 1; while (i < cum.length && cum[i] < m) i++;
    return lerp(line[i - 1], line[i], (m - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1));
  }
  function offset(ll, metres, bearingDeg) {
    var R = 6371000, br = bearingDeg * Math.PI / 180, lat = ll[0] * Math.PI / 180;
    return [ll[0] + (metres * Math.cos(br) / R) * 180 / Math.PI, ll[1] + (metres * Math.sin(br) / (R * Math.cos(lat))) * 180 / Math.PI];
  }
  function stepToward(from, to, metres) {
    var d = k.haversine(from, to);
    return d <= metres ? to.slice() : lerp(from, to, metres / d);
  }
  function routeMetresAt(ll) {
    var route = k.route, cum = k.S.cum, best = 0, bd = Infinity;
    for (var i = 0; i < route.length; i++) { var d = k.haversine(route[i], ll); if (d < bd) { bd = d; best = i; } }
    return cum[best] || 0;
  }
  function routePointAt(m) { return along(k.route, k.S.cum, Math.min(m, (k.S.totalM || 0) - 10)); }

  // ---------- the button ----------
  function setBtn(on, text) {
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    var s = btn.querySelector(".btn-text"); if (s) s.textContent = text;
  }

  function start() {
    var me = k.position();
    if (!me) { pendingStart = true; k.setCaption("Sam will head over once your position is in.", "Kaki"); return; }
    pendingStart = false;
    var mode = k.mode();
    sam = { state: "walking", mode: mode, lastTs: performance.now() };
    var prog = k.S.progress || 0;
    if (mode === "play" && leg && legLen && k.route.length) {
      var meetM = routeMetresAt(leg[leg.length - 1]);
      if (prog < meetM - 120) {
        // Sam's leg, paced so he reaches the meet point as you come within about 40 m of it (where the stop-3
        // story holds your dot).
        sam.kind = "leg"; sam.startProg = prog; sam.arriveProg = meetM - 40; sam.pos = leg[0].slice();
        sam.lineId = k.addLine("friend", leg);
      } else {
        sam.kind = "ahead"; sam.pos = routePointAt(prog + AHEAD_M); // already past the meet point: he waits ahead
      }
    } else {
      sam.kind = "approach"; sam.pos = offset(me, START_AWAY_M, 45);
    }
    sam.markerId = k.addMarker("friend", sam.pos, { label: "Sam" });
    setBtn(true, "Sam coming");
    var where = sam.kind === "leg" ? " He's coming from " + legFrom + " and will meet you under the Holland Road bridge."
      : sam.kind === "ahead" ? " He's a little way ahead on your route."
      : " He's about 300 m away.";
    k.sendContext("Sam (a demo friend, simulated) has just finished work and is walking over to meet you." + where, { speak: true });
    if (sam.kind === "approach") sam.timer = setInterval(tick, 250);
  }

  function stop() {
    if (!sam) { pendingStart = false; setBtn(false, "Add friend"); return; }
    clearInterval(sam.timer);
    if (sam.markerId) k.removeMarker(sam.markerId);
    if (sam.lineId) k.removeMarker(sam.lineId);
    sam = null; pendingStart = false;
    setBtn(false, "Add friend");
  }

  // Live (and Play's no-leg case): Sam walks toward you at SPEED.
  function tick() {
    if (!sam || sam.state !== "walking" || sam.kind !== "approach") return;
    var now = performance.now(), dt = Math.min(2, (now - sam.lastTs) / 1000); sam.lastTs = now;
    var me = k.position(); if (!me) return;
    sam.pos = stepToward(sam.pos, me, SPEED * dt);
    k.moveMarker(sam.markerId, sam.pos);
    checkMeet(me);
  }

  function checkMeet(me) {
    if (!sam || sam.state !== "walking") return;
    var close = k.haversine(sam.pos, me) <= MEET_M;
    var legDone = sam.kind === "leg" && (k.S.progress || 0) >= sam.arriveProg;
    if (!close && !legDone) return;
    sam.state = "together"; clearInterval(sam.timer);
    if (sam.lineId) { k.removeMarker(sam.lineId); sam.lineId = null; }
    setBtn(true, "With Sam");
    // CD6 1: walking together, Sam sits on your position but drawn 16 px to your right with his pill beside him, so
    // his dot never hides under yours and his pill never reads as your label.
    if (k.markerClass) k.markerClass(sam.markerId, "friend-beside", true);
    k.sendContext("Sam has reached the user and is walking with them.", { speak: true });
  }

  k.onPosition(function (ll) {
    if (pendingStart && !sam) { start(); return; }
    if (!sam) return;
    if (k.mode() !== sam.mode) { stop(); return; } // switched Play <-> Live: start over
    if (sam.mode === "play") {
      var prog = k.S.progress || 0;
      if (sam.lastProg != null && prog < sam.lastProg - 200) { stop(); return; } // Replay
      sam.lastProg = prog;
      if (sam.state === "walking" && sam.kind === "leg") {
        var share = Math.max(0, Math.min(1, (prog - sam.startProg) / ((sam.arriveProg - sam.startProg) || 1)));
        sam.pos = along(leg, legCum, share * legLen);
        k.moveMarker(sam.markerId, sam.pos);
      }
    }
    if (sam.state === "together") { sam.pos = ll.slice(); k.moveMarker(sam.markerId, sam.pos); return; }
    checkMeet(ll);
  });

  btn.addEventListener("click", function () { if (sam || pendingStart) stop(); else start(); });

  window.kakiFriend = { state: function () { return sam && { state: sam.state, kind: sam.kind, pos: sam.pos }; }, start: start, stop: stop };
})();
