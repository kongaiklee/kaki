/* Kaki - the page. No framework, no build step.
   Voice: OpenAI Realtime over WebRTC (brief VOICE_PLATFORMS.md 7a). The page asks /api/session for an ephemeral
   key, posts its SDP offer to /v1/realtime/calls, and talks on the "oai-events" data channel. The four tools run
   here, answered from data/route.geojson and data/stories.json.
   Debug without voice: double-click the "kaki" mark, or press P, to fire plan_walk as if Kaki had called it. */
(() => {
  "use strict";

  // ---------- Numbers (TOOLS.md, SPEC.md, ROUTE_AND_STORIES.md) ----------
  const GOAL = 10000;
  const START_STEPS = 2140;
  const WALK_STEPS = 6579;
  const HOME_STEPS = 1322;
  const FINAL_STEPS = START_STEPS + WALK_STEPS + HOME_STEPS; // 10,041
  const PLAN = {
    route_id: "rail-corridor-1",
    summary: "Through one-north to Buona Vista, then north on the Rail Corridor past the old Bukit Timah Railway Station to King Albert Park MRT",
    walk_km: 5.26,
    walk_minutes: 71,
    walk_steps: WALK_STEPS,
    end_station: "King Albert Park MRT, Exit A",
    train: "Downtown Line to Botanic Gardens, Circle Line to Bishan, about 24 minutes",
    last_mile_km: 1.06,
    last_mile_steps: HOME_STEPS,
    total_steps_at_home: FINAL_STEPS,
    stops: ["JTC LaunchPad", "Buona Vista", "Under the Holland Road bridge", "Former Bukit Timah Railway Station", "Bukit Timah Truss Bridge", "King Albert Park MRT"],
  };
  // Short names for the map pills, and which stops send Kaki a "user is now at" update (the demo script tells
  // stories at stop 2 and stop 4; stop 5 is 240 m past stop 4, so it stays quiet).
  const STOP_META = {
    S1: { pill: "Start: JTC LaunchPad", short: "Start", say: "JTC LaunchPad", story: false },
    S2: { pill: "Buona Vista", short: "Buona Vista", say: "Buona Vista, where the walk joins the Rail Corridor", story: true },
    S3: { pill: "Holland Road bridge", short: "Holland Rd bridge", say: "under the Holland Road bridge", story: true },
    S4: { pill: "Old Bukit Timah Station", short: "Old railway station", say: "the former Bukit Timah Railway Station", story: true }, // CD6 2: pill on the right (it ran off the left edge)
    S5: { pill: null, say: "the Bukit Timah Truss Bridge", story: false },
    S6: { pill: "King Albert Park MRT", short: "King Albert Park", say: "King Albert Park MRT, Exit A", story: false },
  };

  // Timing of Play, in ms. ?speed=2 doubles the pace.
  const speed = Number(new URLSearchParams(location.search).get("speed")) || 1;
  const WALK_MS = 30000 / speed;
  const TRAIN_MS = 3000 / speed;
  const HOME_MS = 4000 / speed;
  const STORY_HOLD_MAX_MS = 30000; // with live voice, the dot waits at a story stop while Kaki talks (4-6 sentences), up to this long

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const body = document.body;
  const el = {
    count: $("steps-count"), sub: $("steps-sub"),
    barToday: $("bar-today"), barWalk: $("bar-walk"), barHome: $("bar-home"), tick: $("bar-tick"),
    rowToday: $("row-today"), rowWalk: $("row-walk"), rowHome: $("row-home"), rowTotal: $("row-total"),
    chips: $("chips"), caption: $("caption"), captionLabel: $("caption-label"),
    talk: $("talk-btn"), play: $("play-btn"), placeTime: $("place-time"), mark: $("mark"),
  };
  const fmt = (n) => Math.round(n).toLocaleString("en-US");

  // ---------- State ----------
  const S = {
    moment: "ready",
    steps: START_STEPS,
    walked: 0, home: 0,
    plan: null, mood: null, minutes: null, topic: null,
    line: [], cum: [], totalM: 0, stops: [], stories: {},
    phase: "idle", // idle | walk | train | home | done
    progress: 0, // metres walked along the line
    playing: false, holdUntil: 0, lastTs: 0, phaseT: 0,
    extraPlaces: [],
  };

  function setMoment(m) { S.moment = m; body.dataset.moment = m; }
  function setVoice(v) { body.dataset.voice = v; }
  function setCaption(text, label, opts) {
    if (label != null) el.captionLabel.textContent = label;
    if (text != null) {
      el.caption.textContent = text;
      // Talk view's transcript keeps every line; Kaki's live speech updates its own open line (voice module).
      if (!(opts && opts.noLog)) addLine(text, (opts && opts.who) || "kaki");
    }
  }
  // ---------- The transcript (Talk view) ----------
  const transcriptEl = $("transcript");
  let liveLine = null;
  function lineEl(who) {
    const d = document.createElement("div");
    d.className = "t-line " + who;
    d.innerHTML = `<span class="who">${who === "kaki" ? "Kaki" : who === "you" ? "You" : "Walk"}</span><span class="say"></span>`;
    transcriptEl.appendChild(d);
    while (transcriptEl.children.length > 60) transcriptEl.removeChild(transcriptEl.firstChild);
    return d;
  }
  function scrollTranscript() { transcriptEl.scrollTop = transcriptEl.scrollHeight; }
  function addLine(text, who) {
    if (!transcriptEl) return;
    const last = transcriptEl.lastElementChild;
    if (last && last.classList.contains(who) && last.querySelector(".say").textContent === text) return;
    lineEl(who).querySelector(".say").textContent = text;
    scrollTranscript();
  }
  // Kaki speaking: one line per response, filled as the transcript streams in.
  function kakiLine(text, done) {
    if (!transcriptEl) return;
    if (!liveLine) liveLine = lineEl("kaki");
    liveLine.querySelector(".say").textContent = text;
    scrollTranscript();
    if (done) liveLine = null;
  }

  // ---------- Counter and bar ----------
  function renderSteps() {
    const steps = START_STEPS + S.walked + S.home;
    S.steps = steps;
    el.count.textContent = fmt(steps);
    const chipN = $("step-chip-n"); if (chipN) chipN.textContent = fmt(steps);
    const left = Math.max(0, GOAL - steps);
    const hit = steps >= GOAL;
    body.classList.toggle("goal-hit", hit);
    if (hit) el.sub.textContent = S.phase === "done" ? "Goal of 10,000 reached at your door" : "Goal of 10,000 reached";
    else el.sub.textContent = `of 10,000 · ${fmt(left)} to go`;
    if (engine.mode === "live") el.sub.textContent += " · estimated from distance";
    const pct = (n) => (100 * n / FINAL_STEPS).toFixed(2) + "%";
    el.barToday.style.width = pct(START_STEPS);
    el.barWalk.style.width = pct(S.walked);
    el.barHome.style.width = pct(S.home);
    el.tick.style.left = `calc(${pct(START_STEPS + WALK_STEPS)} - 1px)`;
  }
  function renderRows() {
    el.rowToday.querySelector(".val").textContent = fmt(START_STEPS);
    el.rowWalk.querySelector(".val").textContent = S.plan ? "+" + fmt(WALK_STEPS) : "-";
    el.rowHome.querySelector(".val").textContent = S.plan ? "+" + fmt(HOME_STEPS) : "-";
    el.rowTotal.querySelector(".val").textContent = S.plan ? fmt(FINAL_STEPS) : "-";
  }
  const TRAIN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c-4 0-8 .5-8 4v9.5A3.5 3.5 0 0 0 7.5 19L6 20.5v.5h2.2l2-2h3.6l2 2H18v-.5L16.5 19a3.5 3.5 0 0 0 3.5-3.5V6c0-3.5-4-4-8-4ZM7.5 17a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm3.5-7H6V6h5v4Zm2 0V6h5v4h-5Zm3.5 7a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z"/></svg>';
  const MOOD_LABEL = { scenic: "Scenic", quick: "Quick", sheltered: "Sheltered", coffee: "Coffee stop" };
  const TOPIC_LABEL = { singapore_history: "Singapore history", business_history: "Business history" };
  function renderChips() {
    if (!S.plan) { el.chips.innerHTML = '<span class="chip empty">No walk planned yet</span>'; return; }
    const parts = [];
    parts.push(`<span class="chip">${MOOD_LABEL[S.mood] || "Scenic"}</span>`);
    parts.push(`<span class="chip">${PLAN.walk_minutes} min walk</span>`);
    parts.push(`<span class="chip">${TRAIN_SVG}King Albert Park MRT</span>`);
    if (S.topic) parts.push(`<span class="chip topic">${TOPIC_LABEL[S.topic]}</span>`);
    el.chips.innerHTML = parts.join("");
  }
  function setPlayButton() {
    const b = el.play, t = b.querySelector(".btn-text");
    b.disabled = !S.plan || engine.mode === "live";
    let icon = "play", text = "Play";
    if (S.phase === "done") { icon = "replay"; text = "Replay"; }
    else if (S.playing) { icon = "pause"; text = "Pause"; }
    b.dataset.icon = icon; t.textContent = text;
  }

  // ---------- Clock ----------
  function tickClock() {
    const d = new Date();
    el.placeTime.textContent = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Singapore" });
  }

  // ---------- Map ----------
  let map = null, layers = {}, youMarker = null, stopMarkers = {};
  const isPhone = () => window.matchMedia("(max-width: 899px)").matches;
  // Map view: the map fills the screen; only the top chips and the floating voice pill sit over it.
  const TOP_H = 64;
  const dockH = () => { const d = document.getElementById("dock"); return d && body.dataset.view !== "talk" ? d.getBoundingClientRect().height + 12 : 84; };
  // Centre a point in the part of the map the chips and the pill leave free.
  function viewAbove(ll, zoom) {
    if (!map) return;
    map.setView(ll, zoom, { animate: false });
    map.panBy([0, (dockH() - TOP_H) / 2], { animate: false });
  }
  function initMap() {
    if (!window.L) { setCaption("Map could not load (Leaflet). The walk still runs.", null); return; }
    map = L.map("map", { zoomControl: false, attributionControl: true, zoomSnap: 0.25 });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      className: "tiles-muted",
    }).addTo(map);
    map.attributionControl.setPrefix(false);
    const start = S.stops[0] ? S.stops[0].ll : [1.2974, 103.7874];
    map.attributionControl.setPosition("topright"); // the voice pill owns the bottom; views.css puts the credit under the mark
    viewAbove(start, isPhone() ? 15 : 15);
    layers.start = L.marker(start, { icon: L.divIcon({ className: "", html: '<div class="start-marker"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), interactive: false }).addTo(map);
    youMarker = L.marker(start, { icon: L.divIcon({ className: "", html: '<div class="you-marker"></div>', iconSize: [26, 26], iconAnchor: [13, 13] }), interactive: false, zIndexOffset: 1000 }).addTo(map);
  }
  // Line colours come from CSS vars (DOM contract), so a brand swap in styles.css recolours the map.
  function lineColours() {
    const cs = getComputedStyle(document.documentElement);
    const v = (name, dflt) => (cs.getPropertyValue(name) || "").trim() || dflt;
    return { route: v("--route", "#FF5A36"), casing: v("--route-casing", "#FFFFFF"), friend: v("--friend", "#2F6FDE"), train: v("--train", "#0E7C6B") };
  }
  function fitRoute() {
    if (!map || !layers.casing) return;
    const b = layers.casing.getBounds();
    // The whole screen minus the top chips and the voice pill, with room beside the line for the stop pills.
    // Phone: every pill sits to the right of its stop (CD6 2), so the room goes on the right.
    if (isPhone()) map.fitBounds(b, { paddingTopLeft: [40, TOP_H + 30], paddingBottomRight: [160, dockH() + 28] });
    else map.fitBounds(b, { paddingTopLeft: [220, 110], paddingBottomRight: [220, dockH() + 50] });
  }
  function drawRoute() {
    if (!map || layers.casing || !S.line.length) { fitRoute(); return; }
    const ll = S.line;
    const c = lineColours();
    layers.casing = L.polyline(ll, { color: c.casing, weight: 11, opacity: 1, lineCap: "round", lineJoin: "round" }).addTo(map);
    layers.ahead = L.polyline(ll, { color: c.route, weight: 6, opacity: 1, dashArray: "1 11", lineCap: "round", lineJoin: "round" }).addTo(map);
    layers.walked = L.polyline([], { color: c.route, weight: 6, opacity: 1, lineCap: "round", lineJoin: "round" }).addTo(map);
    S.stops.forEach((s, i) => {
      const meta = STOP_META[s.id] || {};
      if (i === 0) { /* start dot already drawn */ }
      else if (i === S.stops.length - 1) {
        // CD2 item 4: the end station sits above stop 4 and 5 where they crowd at the north end.
        L.marker(s.ll, { icon: L.divIcon({ className: "", html: `<div class="end-marker">${TRAIN_SVG}</div>`, iconSize: [40, 40], iconAnchor: [20, 20] }), interactive: false, zIndexOffset: 500 }).addTo(map);
      } else {
        const m = L.marker(s.ll, { icon: L.divIcon({ className: "", html: `<div class="stop-marker" data-stop="${s.id}">${s.order}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }), interactive: false }).addTo(map);
        stopMarkers[s.id] = m;
      }
      if (meta.pill) {
        // Zero-size anchor at the stop; the pill sits beside it, to the right (or left for crowded stops).
        const side = meta.pillLeft ? "right:24px" : "left:26px";
        pillMarkers[s.id] = L.marker(s.ll, {
          icon: L.divIcon({ className: "pill-icon", html: `<span class="stop-pill" data-stop="${s.id}" style="position:absolute;${side};top:-14px"><span class="pill-full">${meta.pill}</span><span class="pill-short">${meta.short || meta.pill}</span></span>`, iconSize: [0, 0], iconAnchor: [0, 0] }),
          interactive: false,
        }).addTo(map);
      }
    });
    youMarker.setZIndexOffset(1000);
    updateNextPill();
    fitRoute();
  }
  // CD2 item 4: while walking on the phone only the next stop's pill shows (sheet.css hides .stop-pill:not(.next)).
  const pillMarkers = {};
  function updateNextPill() {
    const next = S.stops.find((s) => s.order > 1 && !engine.visited.has(s.id) && pillMarkers[s.id]);
    for (const id of Object.keys(pillMarkers)) {
      const el = pillMarkers[id].getElement && pillMarkers[id].getElement();
      const pill = el && el.querySelector(".stop-pill");
      if (pill) pill.classList.toggle("next", !!next && next.id === id);
    }
  }
  // Keep a point in the part of the map the sheet does not cover; pan only when it drifts near an edge.
  function keepInView(ll) {
    if (!map || !ll) return;
    if (body.dataset.view === "talk") return; // the map is under Talk view; it refits when Map view returns
    const pt = map.latLngToContainerPoint(ll), size = map.getSize(), bottom = size.y - dockH();
    if (pt.x < 40 || pt.x > size.x - 40 || pt.y < TOP_H + 30 || pt.y > bottom - 30) viewAbove(ll, map.getZoom());
  }
  function markPassed(id) {
    const m = stopMarkers[id];
    if (m && m.getElement()) { const d = m.getElement().querySelector(".stop-marker"); if (d) d.classList.add("passed"); }
  }
  function pointAt(metres) {
    const { line, cum } = S;
    if (!line.length) return null;
    if (metres <= 0) return line[0];
    if (metres >= S.totalM) return line[line.length - 1];
    let i = 1;
    while (i < cum.length && cum[i] < metres) i++;
    const t = (metres - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
  }

  // ---------- Data ----------
  function haversine(a, b) {
    const R = 6371000, toR = Math.PI / 180;
    const dLat = (b[0] - a[0]) * toR, dLon = (b[1] - a[1]) * toR;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  async function loadData() {
    try {
      const g = await (await fetch("data/route.geojson")).json();
      for (const f of g.features) {
        if (f.geometry.type === "LineString") S.line = f.geometry.coordinates.map(([x, y]) => [y, x]);
        else if (f.geometry.type === "Point") S.stops.push({ id: f.properties.id, name: f.properties.name, order: f.properties.order, km: f.properties.km_from_start, ll: [f.geometry.coordinates[1], f.geometry.coordinates[0]] });
      }
      S.stops.sort((a, b) => a.order - b.order);
      S.cum = [0];
      for (let i = 1; i < S.line.length; i++) S.cum.push(S.cum[i - 1] + haversine(S.line[i - 1], S.line[i]));
      S.totalM = S.cum[S.cum.length - 1] || 1;
      // Where each stop falls along the line (nearest vertex), so arrival events fire at the right moment.
      for (const s of S.stops) {
        let best = 0, bd = Infinity;
        S.line.forEach((p, i) => { const d = haversine(p, s.ll); if (d < bd) { bd = d; best = i; } });
        s.atM = S.cum[best]; s.offM = bd;
      }
    } catch (e) { console.error("route.geojson failed", e); }
    // RS6 places (the Launchpad blocks): [{place_id, name, lat, lng, facts: [{text, source, as_of}]}]. Optional.
    try {
      const r = await fetch("data/places.json");
      if (r.ok) {
        const list = await r.json();
        for (const p of (Array.isArray(list) ? list : list.places || [])) {
          if (typeof p.lat !== "number" || typeof p.lng !== "number") continue;
          S.extraPlaces.push({ id: String(p.place_id), name: p.name, ll: [p.lat, p.lng], radius: p.radius_m || 35, kind: "place", facts: p.facts || [] });
        }
      }
    } catch (e) { console.warn("places.json not loaded", e); }
    try {
      const r = await fetch("data/stories.json");
      if (r.ok) {
        const j = await r.json();
        const list = Array.isArray(j) ? j : (j.stops || []);
        // Only primary-sourced facts go on stage (CPO, after RS11's audit): a bracketed aside marked [secondary] is
        // cut out of a primary fact, and a fact still marked [secondary] after that is dropped.
        for (const s of list) {
          for (const t of ["singapore_history", "business_history"]) {
            if (!Array.isArray(s[t])) continue;
            s[t] = s[t].map((f) => (typeof f === "string" ? f.replace(/\s*\([^()]*\[secondary\][^()]*\)/gi, "") : f))
              .filter((f) => !(typeof f === "string" && /\[secondary\]/i.test(f)));
          }
          S.stories[s.stop_id] = s;
        }
      }
    } catch (e) { console.warn("stories.json not loaded", e); }
  }
  // Turns a filed fact into what Kaki may say: the text with every source taken out (URLs, "Source: ...", inline
  // "(https://...)", "(same ... source)"), and the sources kept beside it. Kaki never reads a URL or a source aloud.
  function splitSource(f) {
    if (typeof f !== "string") return f;
    const sources = [];
    const text = f
      .replace(/\s*\(same [^()]*source\)/gi, "")
      .replace(/\s*\((https?:\/\/[^)\s]+)\)/g, (m, url) => { sources.push(url); return ""; })
      .replace(/\s*Source:\s*(https?:\/\/\S+?)(?=[\s)]|$)\.?/g, (m, url) => { sources.push(url.replace(/[.,;]$/, "")); return ""; })
      .replace(/\s*Sources?:\s*(.+)$/i, (m, s) => { sources.push(s.trim().replace(/\.$/, "")); return ""; })
      .replace(/\s+([.,;])/g, "$1")
      .replace(/\s+/g, " ").trim();
    return sources.length ? { text, source: sources.join(" ") } : { text };
  }
  function findStop(q) {
    if (!q) return null;
    const k = String(q).toLowerCase().trim();
    return S.stops.find((s) => s.id.toLowerCase() === k)
      || S.stops.find((s) => s.name.toLowerCase() === k)
      || S.stops.find((s) => s.name.toLowerCase().includes(k) || k.includes(s.name.toLowerCase().split(" (")[0].split(" - ")[0]))
      || S.stops.find((s) => PLAN.stops[s.order - 1] && PLAN.stops[s.order - 1].toLowerCase() === k)
      || S.stops.find((s) => { const w = k.split(/\W+/).filter((x) => x.length > 3); return w.length && w.every((x) => s.name.toLowerCase().includes(x)); });
  }

  // ---------- The four tools (answered in the page) ----------
  const TOOLS = {
    get_phone_context() { refreshGpsQuietly(); return phoneContext(); },
    get_step_status() {
      const d = new Date();
      return { steps_today: S.steps, goal: GOAL, steps_left: Math.max(0, GOAL - S.steps), as_of: d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Singapore" }) };
    },
    plan_walk(args = {}) {
      S.plan = PLAN;
      S.mood = args.mood || "scenic";
      S.minutes = args.minutes_available || null;
      if (S.moment === "ready") setMoment("planned");
      setView("map"); // the route draw is the moment to see
      renderRows(); renderChips(); setPlayButton(); // first, so the sheet has its final height before the fit
      drawRoute();
      return PLAN;
    },
    get_place_story(args = {}) {
      const stop = findStop(args.stop_id);
      const topic = args.topic === "business_history" ? "business_history" : "singapore_history";
      if (args.topic) { S.topic = topic; renderChips(); }
      if (!stop) {
        // A Launchpad block from data/places.json: its facts are about the startups there, whatever the topic.
        const k = String(args.stop_id || "").toLowerCase().trim();
        const p = S.extraPlaces.find((x) => x.id.toLowerCase() === k || x.name.toLowerCase() === k || (k.length > 3 && x.name.toLowerCase().includes(k)));
        if (p) return { stop: p.name, place_id: p.id, topic, facts: p.facts.map((f) => (typeof f === "string" ? splitSource(f) : { text: factText(f), source: f.source, as_of: f.as_of })) };
      }
      if (!stop) return { stop: String(args.stop_id || ""), facts: [], note: "Unknown stop. Stop ids: " + S.stops.map((s) => `${s.id} (${s.name})`).join(", ") };
      const rec = S.stories[stop.id];
      // RS2 facts end in "Source: <url>"; split it off so Kaki tells the fact and never reads a URL aloud.
      return { stop: stop.name, stop_id: stop.id, topic, facts: rec && Array.isArray(rec[topic]) ? rec[topic].map(splitSource) : [] };
    },
    show_route() {
      if (!S.plan) TOOLS.plan_walk({ mood: "scenic" });
      drawRoute();
      return { ok: true };
    },
  };

  // ---------- The walk engine: one position in, everything after it ----------
  // Two feeds call engine.position(): Play (points along the route) and Live (the phone's GPS).
  // It moves your dot, counts steps, fires "user is now at <place>" within a place's radius (about 35 m),
  // and calls every onPosition listener (window.kaki.onPosition, used by friend.js).
  const STEPS_PER_M = 1.25; // the brief's 1,250 steps a km
  const LIVE_MAX_ACCURACY_M = 25, LIVE_MIN_MOVE_M = 8;
  const engine = {
    mode: "play", // play | live
    places: [], // {id, name, ll, radius, kind: "stop"|"place", stop?, facts?}
    visited: new Set(),
    listeners: [],
    you: null,
    liveAnchor: null, liveMetres: 0, liveBase: 0,
    position(ll, info = {}) {
      engine.you = ll;
      if (youMarker) youMarker.setLatLng(ll);
      if (engine.mode === "play" && info.metres != null) {
        S.walked = WALK_STEPS * (info.metres / S.totalM);
        renderWalked(info.metres, ll);
      } else if (engine.mode === "live") {
        // Steps only from fixes accurate to 25 m or better and moves over 8 m, so standing still adds nothing.
        const acc = info.accuracy == null ? 0 : info.accuracy;
        if (acc <= LIVE_MAX_ACCURACY_M) {
          if (!engine.liveAnchor) engine.liveAnchor = ll;
          const d = haversine(engine.liveAnchor, ll);
          if (d >= LIVE_MIN_MOVE_M) { engine.liveMetres += d; engine.liveAnchor = ll; }
        }
        S.walked = engine.liveMetres * STEPS_PER_M;
      }
      renderSteps();
      for (const p of engine.places) {
        if (engine.visited.has(p.id)) continue;
        if (p.kind === "place" && engine.mode !== "live") continue; // Launchpad blocks are Live geofences; Play keeps its scripted stops
        // CD2 item 6: in Play a slow frame can jump the dot past a 35 m circle, so a stop also fires once the walk's
        // distance passes it.
        const crossed = p.kind === "stop" && info.metres != null && p.stop.atM <= info.metres;
        if (crossed || haversine(ll, p.ll) <= p.radius) { engine.visited.add(p.id); arrive(p); updateNextPill(); }
      }
      for (const cb of engine.listeners) { try { cb(ll, { mode: engine.mode, steps: S.steps, accuracy: info.accuracy }); } catch (e) { console.warn("onPosition listener", e); } }
    },
    reset() {
      engine.visited.clear(); engine.liveAnchor = null; engine.liveMetres = 0;
      const first = S.stops[0];
      if (first) engine.visited.add(first.id); // you start at stop 1
    },
  };
  function buildPlaces() {
    engine.places = S.stops.map((s) => ({ id: s.id, name: s.name, ll: s.ll, radius: Math.max(35, (s.offM || 0) + 15), kind: "stop", stop: s }));
    for (const p of S.extraPlaces) engine.places.push(p);
    // A route stop within 40 m of a Launchpad place (S1 and the venue, lp-73a) defers to the place in Live mode,
    // so Kaki tells one venue story, not two back to back.
    for (const p of engine.places) if (p.kind === "stop") p.shadowed = S.extraPlaces.some((x) => haversine(x.ll, p.ll) <= 40);
    engine.reset();
  }
  function renderWalked(metres, ll) {
    if (!layers.walked) return;
    let i = 1; while (i < S.cum.length && S.cum[i] < metres) i++;
    const walked = S.line.slice(0, i); walked.push(ll);
    layers.walked.setLatLngs(walked);
  }
  function arrive(p) {
    if (p.kind === "stop") {
      markPassed(p.id);
      const stop = p.stop, meta = STOP_META[stop.id] || {};
      if (engine.mode === "play" && stop.order === S.stops.length) return; // Play: the end station is boardTrain's
      if (!meta.story && engine.mode === "play") return; // a quiet stop: the marker fills, the caption keeps the last story
      if (p.shadowed && engine.mode === "live") return; // the Launchpad place beside it tells the story
      setCaption(null, `Kaki, at stop ${stop.order}`);
      if (voice.live()) {
        voice.context(arrivalContext(p) + " " + phoneLine(), true);
        if (engine.mode === "play") S.holdUntil = performance.now() + STORY_HOLD_MAX_MS;
      } else {
        // Fallback: Kaki's line from the stories file, so the caption tells the story when the voice is down.
        const topic = S.topic || "singapore_history";
        const rec = S.stories[stop.id];
        const facts = rec && rec[topic] && rec[topic].length ? rec[topic] : (rec && (rec.singapore_history || rec.business_history)) || [];
        setCaption(facts.length ? factText(facts[0]) : `Stop ${stop.order}: ${meta.pill || stop.name}.`);
      }
    } else {
      // A place from data/places.json (RS6, the Launchpad blocks).
      setCaption(null, `Kaki, at ${p.name}`);
      if (voice.live()) voice.context(arrivalContext(p) + " " + phoneLine(), true);
      else setCaption(p.facts && p.facts.length ? factText(p.facts[0]) : `You're at ${p.name}.`);
    }
  }
  // The arrival message carries the place's facts, so Kaki can speak at once with no get_place_story round trip
  // (Kong 19:2x: the voice reads off the research, it never waits on it). get_place_story stays as the fallback.
  function arrivalContext(p) {
    // Kong's phone test 19:3x: "the facts are too short ... this is supposed to be a conversation". So the message
    // carries ALL the place's facts, both topics labelled (the chosen one first), and asks for a woven story.
    let where, facts = [], lean = "";
    if (p.kind === "stop") {
      const stop = p.stop, meta = STOP_META[stop.id] || {}, rec = S.stories[stop.id] || {};
      where = `${meta.say || stop.name} (stop_id ${stop.id})`;
      const order = S.topic === "business_history" ? ["business_history", "singapore_history"] : ["singapore_history", "business_history"];
      for (const t of order) for (const f of rec[t] || []) facts.push(`${TOPIC_LABEL[t]}: ${factText(f)}`);
      if (S.topic) lean = ` The user chose ${TOPIC_LABEL[S.topic]}, so lean on those.`;
    } else {
      where = `${p.name} (place_id ${p.id})`;
      // Tenants move (ShopBack left Block 77 in 2022), so each Launchpad fact carries its as-of date.
      facts = (p.facts || []).map((f) => factText(f) + (f && f.as_of ? ` [as of ${f.as_of}]` : ""));
    }
    facts = facts.filter(Boolean);
    return facts.length
      ? `user is now at ${where}. Facts on file (sourced):${facts.map((f, i) => ` (${i + 1}) ${f}`).join("")}.${lean} Weave two or three of them into a short story of four to six sentences, in your own words, then ask the user something.`
      : `user is now at ${where}. No facts on file for this place.`;
  }
  const factText = (f) => (typeof f === "string" ? splitSource(f).text : splitSource((f && f.text) || "").text);

  // ---------- The sky (CD4, sky.js): Play paints the walk's own clock ----------
  // walkClock = today 18:05 in the phone's time zone + walk minutes elapsed: 71 walking, 24 on the train, about 13 for
  // the 1.06 km home (ROUTE_AND_STORIES figures), so the door lands near 19:53, into dusk. Outside Play, and in Live,
  // sky.js follows the real clock (auto). At the door the dusk holds 10 s so it is seen, then the real sky returns.
  const SKY_TRAIN_MIN = 24, SKY_HOME_MIN = 13;
  let skyLastMin = -1, skyAutoTimer = null;
  function walkMinutes() {
    if (S.phase === "walk") return PLAN.walk_minutes * (S.progress / S.totalM);
    if (S.phase === "train") return PLAN.walk_minutes + SKY_TRAIN_MIN * Math.min(1, S.phaseT / TRAIN_MS);
    if (S.phase === "home" || S.phase === "done") return PLAN.walk_minutes + SKY_TRAIN_MIN + SKY_HOME_MIN * (S.home / HOME_STEPS);
    return 0;
  }
  function skyWalk(force) {
    if (!window.kakiSky) return;
    const m = walkMinutes();
    if (!force && Math.abs(m - skyLastMin) < 0.5) return; // repaint every half walk-minute, not every frame
    skyLastMin = m;
    clearTimeout(skyAutoTimer); skyAutoTimer = null;
    const d = new Date(); d.setHours(18, 5, 0, 0);
    window.kakiSky.set(new Date(d.getTime() + m * 60000));
  }
  function skyAuto(delayMs) {
    if (!window.kakiSky) return;
    clearTimeout(skyAutoTimer); skyLastMin = -1;
    if (delayMs) skyAutoTimer = setTimeout(() => { skyAutoTimer = null; window.kakiSky.auto(); }, delayMs);
    else window.kakiSky.auto();
  }

  // ---------- Play feed: the walk, the train, the last stretch home ----------
  function resetWalk() {
    S.phase = "idle"; S.progress = 0; S.walked = 0; S.home = 0; S.holdUntil = 0;
    engine.reset();
    Object.keys(stopMarkers).forEach((id) => { const n = stopMarkers[id].getElement(); n && n.querySelector(".stop-marker").classList.remove("passed"); });
    if (layers.walked) layers.walked.setLatLngs([]);
    if (S.line.length) engine.position(S.line[0], { metres: 0 });
    updateNextPill();
    renderSteps();
  }
  function play() {
    if (!S.plan) return;
    if (engine.mode !== "play") return;
    if (S.phase === "done") { resetWalk(); setMoment("planned"); }
    if (S.phase === "idle") { S.phase = "walk"; setMoment("walking"); }
    S.playing = true; S.lastTs = performance.now();
    setPlayButton();
    skyWalk(true);
    requestAnimationFrame(frame);
  }
  function pause() { S.playing = false; setPlayButton(); }
  function frame(ts) {
    if (!S.playing) return;
    const dt = Math.min(100, ts - S.lastTs); S.lastTs = ts;
    if (S.phase === "walk") {
      const holding = performance.now() < S.holdUntil && voice.speakingOrPending();
      if (!holding) {
        S.progress = Math.min(S.totalM, S.progress + (S.totalM / WALK_MS) * dt);
        engine.position(pointAt(S.progress), { metres: S.progress });
        if (ts - (S.followTs || 0) > 250) { S.followTs = ts; keepInView(engine.you); } // follow the walker
        if (S.progress >= S.totalM) { S.phase = "train"; S.phaseT = 0; boardTrain(); }
      }
    } else if (S.phase === "train") {
      S.phaseT += dt;
      if (S.phaseT >= TRAIN_MS) { S.phase = "home"; S.phaseT = 0; setCaption(null, "Kaki, last stretch home"); }
    } else if (S.phase === "home") {
      S.phaseT += dt;
      S.home = Math.min(HOME_STEPS, HOME_STEPS * (S.phaseT / HOME_MS));
      renderSteps();
      if (S.home >= HOME_STEPS) { finish(); return; }
    }
    skyWalk(false);
    requestAnimationFrame(frame);
  }
  function boardTrain() {
    const end = S.stops[S.stops.length - 1];
    if (end) { engine.visited.add(end.id); markPassed(end.id); }
    setCaption(null, "Kaki, on the train");
    if (voice.live()) voice.context(`user is boarding the train at ${PLAN.end_station}`, false);
    else setCaption(`King Albert Park. ${PLAN.train}. Then ${fmt(HOME_STEPS)} steps from your station to your door.`);
  }
  function finish() {
    S.home = HOME_STEPS; S.phase = "done"; S.playing = false;
    renderSteps(); setMoment("arrived"); setPlayButton();
    skyWalk(true); skyAuto(10000); // dusk at the door, held 10 s, then the real sky
    setCaption(null, "Kaki, at your door");
    if (voice.live()) voice.context(`user has arrived home; steps today ${FINAL_STEPS}`, true);
    else setCaption(`${fmt(FINAL_STEPS)}. You walked home through more than a hundred years of Singapore and never went for a walk.`);
  }

  // ---------- Voice: OpenAI Realtime over WebRTC ----------
  const REALTIME_CALLS_URL = "https://api.openai.com/v1/realtime/calls";
  const voice = (() => {
    let pc = null, dc = null, mic = null, audioEl = null;
    let responseActive = false, speaking = false;
    let pendingCtx = []; // [{text, reply}] waiting for the current response to end
    const handled = new Set();
    let transcript = "";

    const live = () => !!(dc && dc.readyState === "open");
    // A response counts as in flight until response.done, with a 25 s safety so a lost event never wedges the queue.
    let responseSince = 0;
    const inFlight = () => responseActive && (performance.now() - responseSince < 25000);
    const setActive = (v) => { responseActive = v; if (v) responseSince = performance.now(); };
    const speakingOrPending = () => speaking || inFlight() || pendingCtx.length > 0;

    // Half-duplex (Kong's phone test 19:3x: Kaki's own voice from the speaker was cutting her off). The mic is muted
    // while Kaki's audio plays and for a short tail after, so her voice never starts a new turn. Tap the orb to cut
    // her off. ?duplex=full turns the gate off (headphones).
    const HALF_DUPLEX = new URLSearchParams(location.search).get("duplex") !== "full";
    const MIC_TAIL_MS = 400;
    let micTimer = null;
    function micOn(on) {
      clearTimeout(micTimer); micTimer = null;
      const t = mic && mic.getAudioTracks()[0];
      if (!t) return;
      if (on) micTimer = setTimeout(() => { t.enabled = true; micTimer = null; }, MIC_TAIL_MS);
      else t.enabled = false;
    }

    // Data-channel log in the browser console: "[rt ->]" sent, "[rt <-]" received (deltas skipped).
    const LOG_SKIP = /delta$|^rate_limits|^input_audio_buffer\.cleared$/;
    function send(obj) { if (live()) { console.log("[rt ->]", obj.type, obj.item ? obj.item.type : ""); dc.send(JSON.stringify(obj)); } }

    // "Finish, then catch up" (Kong 19:5x): when the server does not reply on its own (page_replies), the page does.
    // Each committed user turn marks userPending; ONE response.create goes out only once nothing is in flight and
    // Kaki's audio has stopped, so she always finishes, then answers everything said meanwhile in one go.
    let pageReplies = false, userPending = false;
    // One response at a time: context that wants a reply waits until Kaki has finished generating AND speaking.
    function context(text, reply) {
      if (inFlight() || speaking || pendingCtx.length) { pendingCtx.push({ text, reply }); return; }
      pushContext(text, reply);
    }
    function pushContext(text, reply) {
      // RS1 section 6: role "system", content input_text; response.create only when Kaki should speak.
      send({ type: "conversation.item.create", item: { type: "message", role: "system", content: [{ type: "input_text", text: "[context] " + text }] } });
      if (reply) { send({ type: "response.create" }); setActive(true); }
    }
    // Once Kaki is quiet: every queued context goes in, then ONE response.create if the user spoke or a context wants
    // a reply, so she answers all of it together.
    function flush() {
      if (inFlight() || speaking) return;
      let want = pageReplies && userPending;
      userPending = false;
      while (pendingCtx.length) { const c = pendingCtx.shift(); pushContext(c.text, false); if (c.reply) want = true; }
      if (want) { send({ type: "response.create" }); setActive(true); }
    }
    // Tap the orb: stop Kaki now (cancel the response, clear the audio already queued), open the mic.
    function interrupt() {
      if (!live()) return;
      if (inFlight()) send({ type: "response.cancel" });
      if (speaking) send({ type: "output_audio_buffer.clear" });
      speaking = false; setActive(false); pendingCtx = [];
      micOn(true); setVoice("listening");
    }

    async function runCalls(calls) {
      for (const c of calls) {
        if (handled.has(c.call_id)) continue;
        handled.add(c.call_id);
        let args = {};
        try { args = c.arguments ? JSON.parse(c.arguments) : {}; } catch { args = {}; }
        let out;
        try { out = TOOLS[c.name] ? TOOLS[c.name](args) : { error: "unknown tool " + c.name }; }
        catch (e) { out = { error: String(e && e.message || e) }; }
        console.log("[tool]", c.name, args, out);
        send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: c.call_id, output: JSON.stringify(out) } });
      }
      send({ type: "response.create" });
      setActive(true);
    }

    // When either side last made a sound (or a response started): the quiet-spell nudge reads it.
    let lastAct = performance.now();
    const ACTIVITY = /^(output_audio_buffer\.(started|stopped)|input_audio_buffer\.speech_(started|stopped)|response\.created)$/;
    // Per-turn latency (Kong 19:5x "the responses come back in spurts"): from the user's speech stopping to Kaki's first
    // audio, split into the turn detector + server part and the model + network part.
    let tStop = null, tCreated = null;
    // What Kaki heard, when ?heard=1 turned on input transcription: one "You" line per item, filled as it streams.
    const heardLines = {};
    function heardLine(id, text, done) {
      if (!transcriptEl || !text) return;
      let el = heardLines[id];
      if (!el) { el = heardLines[id] = lineEl("you"); }
      el.querySelector(".say").textContent = text;
      scrollTranscript();
      if (done) delete heardLines[id];
    }
    function onEvent(ev) {
      if (ACTIVITY.test(ev.type)) lastAct = performance.now();
      if (ev.type === "input_audio_buffer.speech_stopped") { tStop = performance.now(); tCreated = null; }
      else if (ev.type === "response.created" && tStop != null && tCreated == null) tCreated = performance.now();
      else if (ev.type === "output_audio_buffer.started" && tStop != null) {
        const now = performance.now();
        console.log(`[latency] you stopped -> Kaki's first audio: ${Math.round(now - tStop)} ms (turn detector + server: ${tCreated ? Math.round(tCreated - tStop) : "?"} ms, model + network: ${tCreated ? Math.round(now - tCreated) : "?"} ms)`);
        tStop = null;
      }
      if (ev.type === "conversation.item.input_audio_transcription.delta") { const id = ev.item_id || "x"; heardLines["_" + id] = (heardLines["_" + id] || "") + (ev.delta || ""); heardLine(id, heardLines["_" + id], false); }
      else if (ev.type === "conversation.item.input_audio_transcription.completed") { const id = ev.item_id || "x"; delete heardLines["_" + id]; heardLine(id, ev.transcript, true); }
      if (!LOG_SKIP.test(ev.type)) console.log("[rt <-]", ev.type, ev.type === "response.done" ? ((ev.response && ev.response.status) || "") + " " + ((ev.response && ev.response.output) || []).map((o) => o.type + (o.name ? ":" + o.name : "")).join(",") : "");
      switch (ev.type) {
        case "response.created": setActive(true); transcript = ""; break;
        case "response.output_audio_transcript.delta":
        case "response.audio_transcript.delta":
          transcript += ev.delta || ""; setCaption(transcript, null, { noLog: true }); kakiLine(transcript, false); break;
        case "response.output_audio_transcript.done":
        case "response.audio_transcript.done":
          if (ev.transcript) { setCaption(ev.transcript, null, { noLog: true }); kakiLine(ev.transcript, true); } break;
        case "output_audio_buffer.started":
          speaking = true; setVoice("speaking");
          if (HALF_DUPLEX) micOn(false);
          break;
        case "output_audio_buffer.stopped":
        case "output_audio_buffer.cleared":
          speaking = false; setVoice("listening");
          if (HALF_DUPLEX) micOn(true);
          flush();
          break;
        case "input_audio_buffer.speech_started": if (!speaking) setVoice("listening"); break;
        case "input_audio_buffer.committed":
          // A user turn is in the conversation. Page-owned replies: answer it once Kaki is quiet.
          if (pageReplies) { userPending = true; flush(); }
          break;
        case "response.done": {
          setActive(false);
          const out = (ev.response && ev.response.output) || [];
          const calls = out.filter((o) => o.type === "function_call");
          if (calls.length) runCalls(calls);
          else flush();
          if (ev.response && ev.response.status === "failed") console.warn("response failed", ev.response.status_details);
          break;
        }
        case "error":
          console.warn("[realtime error]", ev.error);
          if (ev.error && /active response/i.test(ev.error.message || "")) setActive(true);
          break;
        default: break;
      }
    }

    async function start() {
      body.classList.add("connecting");
      setCaption("Connecting to Kaki...", "Kaki", { noLog: true });
      // Create and unlock the audio element inside the tap, so phones let it play.
      audioEl = document.createElement("audio");
      audioEl.autoplay = true; audioEl.setAttribute("playsinline", "");
      document.body.appendChild(audioEl);
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        refreshGpsQuietly(); // a position for the phone context, only if location is already allowed
        // The one place the session URL is set: <meta name="kaki-session-url"> in index.html (default /api/session).
        const sessionUrl = (document.querySelector('meta[name="kaki-session-url"]') || {}).content || "/api/session";
        // Pass the page's voice switches to the mint: ?turn=low|medium|server, ?heard=1 (Kong 19:5x, compare on the phone).
        const qs = new URLSearchParams(location.search), pass = new URLSearchParams();
        for (const k of ["turn", "heard", "model"]) if (qs.get(k)) pass.set(k, qs.get(k));
        const r = await fetch(sessionUrl + (pass.toString() ? (sessionUrl.includes("?") ? "&" : "?") + pass : ""), { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.value) throw new Error(j.error || `session ${r.status}`);
        pageReplies = !!j.page_replies; userPending = false;
        console.log(`[session] model: ${j.model} | turn mode: ${j.turn_mode} | replies: ${j.page_replies ? "page (finish, then catch up)" : "server (interrupting)"} | heard: ${j.heard ? "on" : "off"} | reasoning low: ${j.reasoning_low ? "on" : "off"} | rung ${j.turn_rung} | ${HALF_DUPLEX ? "half-duplex (speaker)" : "full duplex (earphones)"}`, j.rejected && j.rejected.length ? j.rejected : "");
        pc = new RTCPeerConnection();
        pc.ontrack = (e) => { audioEl.srcObject = e.streams[0]; audioEl.play().catch(() => {}); };
        pc.onconnectionstatechange = () => { if (["failed", "closed", "disconnected"].includes(pc && pc.connectionState)) { console.warn("pc", pc.connectionState); if (pc && pc.connectionState !== "disconnected") stop("Voice dropped. Press Talk to reconnect."); } };
        pc.addTrack(mic.getAudioTracks()[0], mic);
        dc = pc.createDataChannel("oai-events");
        dc.onmessage = (e) => { try { onEvent(JSON.parse(e.data)); } catch (err) { console.warn(err); } };
        dc.onopen = () => {
          body.classList.remove("connecting");
          setVoice("listening");
          el.talk.querySelector(".btn-text").textContent = "End";
          if (j.session_update) send({ type: "session.update", session: j.session_update });
          // Kaki speaks first (AGENT_PROMPT.md first message).
          // The intro's name, if given: "Hey <name>, Kaki here. Done for the day? How was it?"
          const who = introUser().name;
          const first = who ? `Hey ${who}, Kaki here. Done for the day? How was it?` : (j.first_message || "Hey, Kaki here. Done for the day? How was it?");
          send({ type: "response.create", response: { instructions: `Say exactly this, warmly, and nothing else: "${first}"` } });
          setActive(true);
          if (S.plan) pushContext(`the walk is already planned: ${PLAN.summary}. Steps now ${S.steps}.`, false);
          pushContext(phoneLine(), false); // what the phone knows: time, date, zone, country, place, light, battery
        };
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const sdp = await fetch(REALTIME_CALLS_URL, { method: "POST", body: offer.sdp, headers: { Authorization: `Bearer ${j.value}`, "Content-Type": "application/sdp" } });
        if (!sdp.ok) throw new Error(`Realtime call ${sdp.status}: ${(await sdp.text()).slice(0, 200)}`);
        await pc.setRemoteDescription({ type: "answer", sdp: await sdp.text() });
      } catch (e) {
        console.error(e);
        stop(`Voice is off: ${e.message || e}. Play still runs the walk.`);
      }
    }

    function stop(msg) {
      try { dc && dc.close(); } catch {}
      try { pc && pc.close(); } catch {}
      try { mic && mic.getTracks().forEach((t) => t.stop()); } catch {}
      if (audioEl) { audioEl.srcObject = null; audioEl.remove(); }
      clearTimeout(micTimer); micTimer = null;
      pc = dc = mic = audioEl = null;
      responseActive = false; speaking = false; pendingCtx = [];
      body.classList.remove("connecting");
      setVoice("idle");
      el.talk.querySelector(".btn-text").textContent = "Talk";
      if (msg) setCaption(msg, "Kaki");
    }

    return { start, stop, live, context, speakingOrPending, interrupt, isOn: () => !!pc, halfDuplex: HALF_DUPLEX, lastActivity: () => lastAct };
  })();

  // ---------- Wiring ----------
  el.talk.addEventListener("click", () => { if (voice.isOn()) voice.stop("See you on the walk."); else voice.start(); });
  el.play.addEventListener("click", () => { if (S.playing) pause(); else play(); });
  // ---------- Two full-screen views: map | talk (Kong 19:38-19:39, "Map first, voice pill") ----------
  // Map view (default): the map fills the screen, the voice pill floats at the bottom. Tap the pill outside its
  // buttons for Talk view (big orb, transcript, counter, chips, every button). "Map" or a swipe down goes back.
  // A planned route switches to Map view so the draw is seen; arrivals stay in whatever view is open.
  function refitMap() {
    if (!map) return;
    if (engine.mode === "live") { if (engine.you) viewAbove(engine.you, map.getZoom()); }
    else if (S.plan) fitRoute(); // the whole route, walker included, into the whole screen
    else if (S.stops[0]) viewAbove(S.stops[0].ll, map.getZoom());
  }
  function setView(v) {
    if (body.dataset.view === v) return;
    body.dataset.view = v;
    if (v === "talk") { const t = $("talk-view"); if (t) t.scrollTop = 0; scrollTranscript(); requestAnimationFrame(measureBar); }
    else requestAnimationFrame(refitMap);
  }
  // Talk view's scroll area keeps its last row clear of the button bar: --bar-h is the bar's real height.
  function measureBar() {
    const d = $("dock");
    if (d && body.dataset.view === "talk") document.documentElement.style.setProperty("--bar-h", Math.ceil(d.getBoundingClientRect().height) + "px");
  }
  const pillOpen = $("pill-open");
  if (pillOpen) {
    pillOpen.addEventListener("click", () => setView("talk"));
    pillOpen.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setView("talk"); } });
  }
  // "On earphones? Full duplex": toggles ?duplex=full and keeps every other switch (?turn, ?heard, ?speed...).
  const duplexLink = $("duplex-link");
  if (duplexLink) {
    const q = new URLSearchParams(location.search), full = q.get("duplex") === "full";
    if (full) q.delete("duplex"); else q.set("duplex", "full");
    duplexLink.href = location.pathname + (q.toString() ? "?" + q : "");
    duplexLink.textContent = full ? "Full duplex is on (earphones). Back to speaker mode" : "On earphones? Full duplex";
  }
  const mapBack = $("map-back");
  if (mapBack) mapBack.addEventListener("click", () => setView("map"));
  const talkView = $("talk-view");
  let touchY = null;
  if (talkView) {
    talkView.addEventListener("touchstart", (e) => { touchY = talkView.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
    talkView.addEventListener("touchend", (e) => {
      if (touchY == null) return;
      const dy = e.changedTouches[0].clientY - touchY; touchY = null;
      if (dy > 70 && talkView.scrollTop <= 0) setView("map"); // swipe down from the top goes back to the map
    }, { passive: true });
  }
  // Refit when the pill changes height (a longer line) or the window resizes, in Map view only.
  let refitTimer = null;
  const queueRefit = () => { clearTimeout(refitTimer); refitTimer = setTimeout(() => { if (body.dataset.view === "map") refitMap(); else measureBar(); }, 180); };
  if (window.ResizeObserver && $("dock")) new ResizeObserver(queueRefit).observe($("dock"));

  // Tap the orb to cut Kaki off (the mic is muted while she speaks, so this is the way in).
  $("orb").addEventListener("click", () => voice.interrupt());
  $("orb").style.cursor = "pointer";
  // Hidden debug trigger: double-click the mark (or press P) to plan the walk without voice.
  const debugPlan = () => { if (!S.topic) S.topic = "business_history"; TOOLS.plan_walk({ mood: "scenic", minutes_available: 90, steps_left: GOAL - S.steps }); setCaption("Walk planned. Press Play.", "Kaki"); }; // CD2 item 3: no "Debug" on screen in the demo video
  el.mark.addEventListener("dblclick", debugPlan);
  document.addEventListener("keydown", (e) => { if ((e.key === "p" || e.key === "P") && !e.metaKey && !e.ctrlKey && !S.plan) debugPlan(); });
  // ---------- Phone context (Kong 19:4x: "The program cannot see the time ... Let's feed it to the app.") ----------
  // Everything is read in the browser: the clock, the time zone, the language, the GPS fix (only once location is
  // allowed; never prompted for here), the sun from sky.js, the battery if the browser offers it. Kaki gets it as a
  // silent message at session start, inside every arrival, every 5 minutes, and from the get_phone_context tool.
  const ZONE_COUNTRY = {
    "Asia/Singapore": "Singapore", "Asia/Kuala_Lumpur": "Malaysia", "Asia/Jakarta": "Indonesia", "Asia/Bangkok": "Thailand",
    "Asia/Ho_Chi_Minh": "Vietnam", "Asia/Manila": "Philippines", "Asia/Hong_Kong": "Hong Kong", "Asia/Shanghai": "China",
    "Asia/Taipei": "Taiwan", "Asia/Tokyo": "Japan", "Asia/Seoul": "South Korea", "Asia/Kolkata": "India", "Asia/Dubai": "United Arab Emirates",
    "Australia/Sydney": "Australia", "Australia/Melbourne": "Australia", "Australia/Perth": "Australia", "Pacific/Auckland": "New Zealand",
    "Europe/London": "United Kingdom", "Europe/Paris": "France", "Europe/Berlin": "Germany", "America/New_York": "United States",
    "America/Chicago": "United States", "America/Los_Angeles": "United States", "America/Toronto": "Canada",
  };
  let battery = null;
  try { if (navigator.getBattery) navigator.getBattery().then((b) => { battery = b; }).catch(() => {}); } catch {}
  // A GPS fix without asking: only if location is already allowed for this site (Live sets it too).
  function refreshGpsQuietly() {
    try {
      if (!navigator.permissions || !navigator.geolocation) return;
      navigator.permissions.query({ name: "geolocation" }).then((p) => {
        if (p.state !== "granted") return;
        navigator.geolocation.getCurrentPosition((pos) => { if (pos.coords.accuracy <= 150) S.lastGps = [pos.coords.latitude, pos.coords.longitude]; }, () => {}, { maximumAge: 60000, timeout: 8000 });
      }).catch(() => {});
    } catch {}
  }
  const hhmm = (d) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  // The intro's answers (intro.js), kept only in this phone's localStorage.
  function introUser() {
    try { const u = JSON.parse(localStorage.getItem("kaki.user") || "null") || {}; return { name: String(u.name || "").slice(0, 30), home: String(u.home || "").slice(0, 40) }; }
    catch { return { name: "", home: "" }; }
  }
  function phoneContext() {
    const now = new Date();
    let zone = ""; try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch {}
    const lang = navigator.language || "";
    const region = (lang.split("-")[1] || "").toUpperCase();
    let fromRegion = ""; try { if (region) fromRegion = new Intl.DisplayNames(["en"], { type: "region" }).of(region); } catch {}
    // The time zone says where the phone IS; the language region says how it is set up, so the zone comes first.
    const country = ZONE_COUNTRY[zone] || fromRegion || (zone.split("/")[1] || "").replace(/_/g, " ");
    let language = lang; try { language = new Intl.DisplayNames(["en"], { type: "language" }).of(lang.split("-")[0]) || lang; } catch {}
    const c = {
      local_time: hhmm(now),
      day_date: now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", year: "numeric" }),
      time_zone: zone, country, language,
    };
    if (S.lastGps) {
      let best = null, bd = Infinity;
      for (const p of engine.places) { const d = haversine(S.lastGps, p.ll); if (d < bd) { bd = d; best = p; } }
      if (best) c.near = { place: best.kind === "stop" ? ((STOP_META[best.id] || {}).pill || best.name).replace(/^Start: /, "") : best.name, metres: Math.round(bd / 10) * 10 };
    }
    if (window.kakiSky) {
      const el = kakiSky.elevation(now), t = kakiSky.times(now);
      c.light = el >= 8 ? "daylight" : el >= -0.833 ? "golden hour, the sun is low" : el >= -6 ? "dusk, getting dark" : "dark";
      if (t.sunset) c.sunset = (now > t.sunset ? "was " : "at ") + hhmm(t.sunset);
    }
    if (battery) { c.battery_pct = Math.round(battery.level * 100); c.charging = !!battery.charging; }
    const u = introUser();
    if (u.name) c.user_name = u.name;
    if (u.home) c.home_station = u.home;
    if (engine.mode === "play" && S.phase !== "idle") { const d = new Date(); d.setHours(18, 5, 0, 0); c.demo_walk_time = hhmm(new Date(d.getTime() + walkMinutes() * 60000)); }
    return c;
  }
  function phoneLine() {
    const c = phoneContext();
    let s = `Phone context: ${c.day_date}, ${c.local_time} local (${c.time_zone}), ${c.country}, ${c.language}`;
    if (c.near) s += `; near ${c.near.place} (${c.near.metres} m)`;
    if (c.sunset) s += `; sunset ${c.sunset}, it is ${c.light} now`;
    if (c.battery_pct != null) s += `; battery ${c.battery_pct}%${c.charging ? " and charging" : ""}`;
    if (c.user_name) s += `; user's name: ${c.user_name}`;
    if (c.home_station) s += `; home station: ${c.home_station}`;
    if (c.demo_walk_time) s += `. Demo walk time ${c.demo_walk_time} (the walk's story clock; give real phone time when asked the time)`;
    return s + ".";
  }
  setInterval(() => { if (voice.live()) { refreshGpsQuietly(); voice.context(phoneLine(), false); } }, 5 * 60 * 1000);

  // ---------- Quiet-spell nudge (Live only) ----------
  // Kong 19:3x: "not proactive enough". Kaki only speaks when something triggers her, so in Live, after 40 s with no
  // voice from either side, the page tells her it has been quiet and what is nearest next, at most once every 90 s.
  // Play keeps its scripted timing (stories at the stops) so the demo does not stretch.
  const QUIET_MS = 40000, NUDGE_GAP_MS = 90000;
  let lastNudge = -Infinity;
  function quietNudge() {
    if (engine.mode !== "live" || !voice.live()) return;
    const now = performance.now();
    if (now - voice.lastActivity() < QUIET_MS || now - lastNudge < NUDGE_GAP_MS || voice.speakingOrPending()) return;
    lastNudge = now;
    let next = null, nd = Infinity;
    if (engine.you) for (const p of engine.places) { if (engine.visited.has(p.id)) continue; const d = haversine(engine.you, p.ll); if (d < nd) { nd = d; next = p; } }
    voice.context(`quiet spell: the user has been quiet for a while.${next ? ` Nearest next: ${next.name}, about ${Math.round(nd / 10) * 10} m away.` : ""}`, true);
  }

  // ---------- Live feed: the phone's GPS into the same engine ----------
  // Steps = steps so far today + metres walked x 1.25, counted only from fixes at 25 m accuracy or better and moves
  // over 8 m (in engine.position), labelled "estimated from distance". A Wake Lock keeps the screen on, because a
  // locked phone stops GPS in the browser.
  const liveFeed = (() => {
    let watchId = null, wakeLock = null, first = true;
    const btn = $("live-btn"), gps = $("gps-state");
    // CD's shell shows #gps-state only when body[data-mode="live"]; app.js sets the state and the word.
    function setGps(state, text) { gps.dataset.state = state || "searching"; gps.textContent = text || "GPS searching"; }
    const setLiveText = (t) => { const s = btn.querySelector(".btn-text"); if (s) s.textContent = t; else btn.textContent = t; };
    async function keepAwake() {
      try { if ("wakeLock" in navigator && document.visibilityState === "visible") wakeLock = await navigator.wakeLock.request("screen"); }
      catch (e) { console.warn("wake lock", e); }
    }
    document.addEventListener("visibilitychange", () => { if (watchId != null && document.visibilityState === "visible") keepAwake(); });
    function start() {
      if (!("geolocation" in navigator)) { setCaption("This browser has no location. Play still runs the walk."); return; }
      pause();
      engine.mode = "live"; body.dataset.mode = "live";
      btn.setAttribute("aria-pressed", "true"); setLiveText("Live on");
      S.phase = "idle"; S.progress = 0; S.walked = 0; S.home = 0;
      engine.visited.clear(); engine.liveAnchor = null; engine.liveMetres = 0;
      if (layers.walked) layers.walked.setLatLngs([]);
      if (!layers.trail && map) layers.trail = L.polyline([], { color: lineColours().route, weight: 6, opacity: 0.9, lineCap: "round", lineJoin: "round" }).addTo(map);
      if (layers.trail) layers.trail.setLatLngs([]);
      setMoment("walking"); setPlayButton(); renderSteps();
      skyAuto(0); // Live follows the real sky; sky.js takes the GPS fix itself through onPosition
      setGps("searching", "GPS searching");
      setCaption("Live: walk and I'll follow you. Press Talk to chat.", "Kaki, live");
      keepAwake();
      first = true;
      voice.live() && voice.context("user switched to Live mode: they are walking for real now, and the app will tell you the places they pass", false);
      watchId = navigator.geolocation.watchPosition(onFix, onErr, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
    }
    function onFix(pos) {
      quietNudge();
      const ll = [pos.coords.latitude, pos.coords.longitude], acc = pos.coords.accuracy;
      const good = acc <= LIVE_MAX_ACCURACY_M;
      setGps(good ? "live" : "weak", good ? "GPS live" : `GPS weak ${Math.round(acc)} m`);
      if (acc <= 150) S.lastGps = ll; // phone context: where the user is
      const before = engine.liveMetres;
      engine.position(ll, { accuracy: acc });
      if (layers.trail && (engine.liveMetres > before || !layers.trail.getLatLngs().length) && good) layers.trail.addLatLng(ll);
      if (!map) return;
      if (first) { viewAbove(ll, 17); first = false; }
      else keepInView(ll);
    }
    function onErr(err) {
      setGps("weak", err.code === 1 ? "GPS blocked" : "GPS waiting");
      if (err.code === 1) setCaption("Location is blocked. Allow it for this site in the browser settings, or use Play.");
    }
    function stop() {
      if (watchId != null) navigator.geolocation.clearWatch(watchId);
      watchId = null;
      try { wakeLock && wakeLock.release(); } catch {}
      wakeLock = null;
      engine.mode = "play"; body.dataset.mode = "play";
      btn.setAttribute("aria-pressed", "false"); setLiveText("Live walk");
      setGps(null);
      if (layers.trail) layers.trail.setLatLngs([]);
      resetWalk(); setMoment(S.plan ? "planned" : "ready"); setPlayButton();
      if (S.plan) fitRoute(); else if (S.stops[0]) viewAbove(S.stops[0].ll, 15);
      setCaption("Back to the planned walk. Press Play to run it.", "Kaki");
    }
    btn.addEventListener("click", () => (watchId != null ? stop() : start()));
    return { start, stop, on: () => watchId != null, onFix };
  })();

  // ---------- window.kaki: the hooks friend.js (Codex) builds on ----------
  //   onPosition(cb)              cb(latlng [lat, lng], {mode, steps, accuracy}) on every position of your dot;
  //                               returns an unsubscribe function.
  //   sendContext(text, {speak})  tells Kaki something as a silent system message; speak: true makes her reply.
  //                               Returns true if the voice was live, false if it was shown in the caption instead.
  //   addMarker(kind, latlng, {label})  adds a divIcon "<kind>-marker" (e.g. "friend" -> .friend-marker, label in
  //                               .friend-pill); returns an id.
  //   moveMarker(id, latlng)      moves it.   removeMarker(id) removes it.
  //   addLine(kind, latlngs)      draws a dashed line in var(--<kind>) (e.g. "friend"); returns an id for moveLine/removeMarker.
  //   position()                  your dot's current [lat, lng].   mode()  "play" | "live".
  //   route, stops, places, haversine(a, b) in metres, colours() from the CSS vars.
  const extraLayers = {};
  let extraSeq = 0;
  const api = {
    onPosition(cb) { engine.listeners.push(cb); return () => { const i = engine.listeners.indexOf(cb); if (i >= 0) engine.listeners.splice(i, 1); }; },
    sendContext(text, opts = {}) {
      const speak = !!(opts && opts.speak);
      if (voice.live()) { voice.context(text, speak); return true; }
      if (speak) setCaption(text);
      return false;
    },
    addMarker(kind, latlng, opts = {}) {
      if (!map) return null;
      // CD's shell: <div class="friend-marker">S</div> (24x24, anchor 12,12) with <span class="friend-pill">Sam</span>.
      const k = String(kind || "friend").replace(/[^a-z0-9-]/gi, "");
      const clean = (t) => String(t).replace(/[<>&"]/g, "");
      const initial = opts.initial != null ? clean(opts.initial) : (opts.label ? clean(opts.label).charAt(0).toUpperCase() : "");
      const label = opts.label ? `<span class="${k}-pill" style="position:absolute;left:30px;top:-1px;white-space:nowrap">${clean(opts.label)}</span>` : "";
      const m = L.marker(latlng, { icon: L.divIcon({ className: "", html: `<div class="${k}-marker">${initial}</div>${label}`, iconSize: [24, 24], iconAnchor: [12, 12] }), interactive: false, zIndexOffset: 900 }).addTo(map);
      const id = `${k}-${++extraSeq}`; extraLayers[id] = m; return id;
    },
    moveMarker(id, latlng) { const m = extraLayers[id]; if (m && m.setLatLng) m.setLatLng(latlng); },
    // markerClass(id, cls, on): toggle a class on a marker's element (friend.js: "friend-beside" once Sam walks with you).
    markerClass(id, cls, on) { const m = extraLayers[id], e = m && m.getElement && m.getElement(); if (e) e.classList.toggle(String(cls), !!on); },
    addLine(kind, latlngs) {
      if (!map) return null;
      const c = lineColours();
      const col = kind === "friend" ? c.friend : kind === "train" ? c.train : c.route;
      const casing = L.polyline(latlngs, { color: c.casing, weight: 9, opacity: 0.9, lineCap: "round", lineJoin: "round" }).addTo(map);
      const line = L.polyline(latlngs, { color: col, weight: 5, opacity: 1, dashArray: "2 9", lineCap: "round", lineJoin: "round" }).addTo(map);
      const id = `line-${++extraSeq}`; extraLayers[id] = L.layerGroup([casing, line]).addTo(map); return id;
    },
    removeMarker(id) { const m = extraLayers[id]; if (m && map) { map.removeLayer(m); delete extraLayers[id]; } },
    // registerTool(name, fn): answer a session tool from a feature file (email.js answers save_email_draft).
    // fn(args) returns a plain object, which goes back to Kaki as the function_call_output.
    registerTool(name, fn) { if (typeof fn === "function" && /^[a-z_]+$/.test(name)) TOOLS[name] = fn; },
    setCaption(text, label) { setCaption(text, label); },
    position: () => engine.you,
    mode: () => engine.mode,
    get route() { return S.line; },
    get stops() { return S.stops; },
    get places() { return engine.places; },
    haversine,
    colours: lineColours,
    // internals for debugging and for the handoff
    S, TOOLS, voice, engine, play, pause, debugPlan, liveFeed, arrivalContext, phoneLine,
  };
  window.kaki = api;

  (async () => {
    tickClock(); setInterval(tickClock, 15000);
    await loadData();
    buildPlaces();
    // CD6 7: Kaki's hint as the first transcript line, so Talk view at Ready shows where her words will appear.
    addLine("Press Talk and tell me you're done for the day. I'll plan a walk home that gets you past 10,000 steps.", "kaki");
    initMap();
    if (S.line.length) engine.position(S.line[0], { metres: 0 });
    renderSteps(); renderRows(); renderChips(); setPlayButton();
    window.addEventListener("resize", () => { if (map) { map.invalidateSize(); if (S.plan) fitRoute(); } });
    // The map and the data are in: the cover's "Get started" wakes up (intro.js).
    api.ready = true;
    document.dispatchEvent(new CustomEvent("kaki:ready"));
  })();
})();
