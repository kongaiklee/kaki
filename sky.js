/* Kaki sky - Golden Hour's colours follow the real sky (CD4; Kong, hack-cpo 19:1x and 19:2x, verbatim in
   nodes/cd/STATUS.md and nodes/cpo/MANDATES_2026-11-28.md). Standalone, no dependencies.
   Load after styles.css, before app.js:  <script src="sky.js"></script>

   HOW: the sky is the sun's height. The phone's own clock (new Date()) and a location give the sun's elevation by the
   NOAA solar position formula, so it is right on any day in any country. Location: the GPS fix when Live mode has one
   (hooked to window.kaki.onPosition, or call setLocation), otherwise a representative point for the phone's own time
   zone (Intl.DateTimeFormat().resolvedOptions().timeZone). Nothing assumes Singapore.

   Stops, by sun elevation (degrees): day >= 20, golden 8, sunset -0.833 (official sunset), dusk -6 (civil twilight
   end), night <= -12. Dawn runs the same stops in reverse. Stop colours live in styles.css as
   :root[data-brand="golden-hour"][data-sky="day|golden|sunset|dusk|night"]; this file reads them once and blends.
   Surfaces and the map tone move smoothly; each text colour snaps to whichever neighbouring stop reads better on the
   blended surface, so text is never caught mid-fade. Map line colours are one set across the sky, so Leaflet
   polylines never need restyling.

   API (window.kakiSky):
     set(date)               paint the sky at that instant (a Date) and pause the real clock.
                             Play loop: kakiSky.set(walkClock), walkClock = today 18:05 in the phone's zone + walk time.
     auto()                  back to the real clock, repainted every minute. Default on load; call when Play ends / Live.
     setLocation(lat, lng)   use this point (GPS). Repaints.
     elevation(date)         the sun's elevation in degrees at the current location.
     times(date)             {sunrise, sunset, dusk} as Dates for that day at the current location (dusk = civil end).
     sweep(from, to, s)      demo: run the sky from Date `from` to Date `to` over `s` seconds.
     where()                 {lat, lng, source, zone}.
   Fires document event "kaki:sky" with {elevation, sky, at} after each paint. Does nothing unless
   data-brand="golden-hour". */
(function () {
  "use strict";
  var root = document.documentElement;

  // ---------- where the phone is ----------
  // Representative points per IANA time zone (a city in that zone). Unknown zone: longitude from the UTC offset.
  var ZONES = {
    "Asia/Singapore": [1.2903, 103.8520], "Asia/Kuala_Lumpur": [3.1390, 101.6869], "Asia/Jakarta": [-6.2088, 106.8456],
    "Asia/Bangkok": [13.7563, 100.5018], "Asia/Ho_Chi_Minh": [10.8231, 106.6297], "Asia/Saigon": [10.8231, 106.6297],
    "Asia/Manila": [14.5995, 120.9842], "Asia/Hong_Kong": [22.3193, 114.1694], "Asia/Shanghai": [31.2304, 121.4737],
    "Asia/Taipei": [25.0330, 121.5654], "Asia/Tokyo": [35.6762, 139.6503], "Asia/Seoul": [37.5665, 126.9780],
    "Asia/Kolkata": [19.0760, 72.8777], "Asia/Calcutta": [19.0760, 72.8777], "Asia/Dubai": [25.2048, 55.2708],
    "Asia/Riyadh": [24.7136, 46.6753], "Asia/Jerusalem": [31.7683, 35.2137], "Asia/Karachi": [24.8607, 67.0011],
    "Asia/Dhaka": [23.8103, 90.4125], "Asia/Yangon": [16.8409, 96.1735], "Asia/Kathmandu": [27.7172, 85.3240],
    "Asia/Colombo": [6.9271, 79.8612], "Australia/Sydney": [-33.8688, 151.2093], "Australia/Melbourne": [-37.8136, 144.9631],
    "Australia/Brisbane": [-27.4698, 153.0251], "Australia/Perth": [-31.9505, 115.8605], "Australia/Adelaide": [-34.9285, 138.6007],
    "Pacific/Auckland": [-36.8485, 174.7633], "Europe/London": [51.5074, -0.1278], "Europe/Dublin": [53.3498, -6.2603],
    "Europe/Paris": [48.8566, 2.3522], "Europe/Berlin": [52.5200, 13.4050], "Europe/Amsterdam": [52.3676, 4.9041],
    "Europe/Madrid": [40.4168, -3.7038], "Europe/Rome": [41.9028, 12.4964], "Europe/Zurich": [47.3769, 8.5417],
    "Europe/Stockholm": [59.3293, 18.0686], "Europe/Istanbul": [41.0082, 28.9784], "Europe/Moscow": [55.7558, 37.6173],
    "Africa/Lagos": [6.5244, 3.3792], "Africa/Nairobi": [-1.2921, 36.8219], "Africa/Johannesburg": [-26.2041, 28.0473],
    "Africa/Cairo": [30.0444, 31.2357], "America/New_York": [40.7128, -74.0060], "America/Toronto": [43.6532, -79.3832],
    "America/Chicago": [41.8781, -87.6298], "America/Denver": [39.7392, -104.9903], "America/Phoenix": [33.4484, -112.0740],
    "America/Los_Angeles": [34.0522, -118.2437], "America/Vancouver": [49.2827, -123.1207], "America/Mexico_City": [19.4326, -99.1332],
    "America/Bogota": [4.7110, -74.0721], "America/Lima": [-12.0464, -77.0428], "America/Sao_Paulo": [-23.5505, -46.6333],
    "America/Argentina/Buenos_Aires": [-34.6037, -58.3816], "Pacific/Honolulu": [21.3069, -157.8583]
  };
  var zone = "";
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { zone = ""; }
  var here = (function () {
    if (ZONES[zone]) return { lat: ZONES[zone][0], lng: ZONES[zone][1], source: "time zone " + zone };
    var lng = -new Date().getTimezoneOffset() / 4; // minutes east of UTC / 4 = degrees
    return { lat: 15, lng: lng, source: "UTC offset (zone " + (zone || "unknown") + ")" };
  })();

  // ---------- the sun: NOAA solar position (General Solar Position, NOAA Global Monitoring Division) ----------
  var R = Math.PI / 180;
  function elevation(date, lat, lng) {
    var jd = date.getTime() / 86400000 + 2440587.5;
    var jc = (jd - 2451545) / 36525;
    var L0 = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360;
    var M = 357.52911 + jc * (35999.05029 - 0.0001537 * jc);
    var e = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);
    var C = Math.sin(M * R) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) + Math.sin(2 * M * R) * (0.019993 - 0.000101 * jc) + Math.sin(3 * M * R) * 0.000289;
    var appLong = L0 + C - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * jc) * R);
    var obliq = 23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60 + 0.00256 * Math.cos((125.04 - 1934.136 * jc) * R);
    var dec = Math.asin(Math.sin(obliq * R) * Math.sin(appLong * R)) / R;
    var y = Math.pow(Math.tan(obliq * R / 2), 2);
    var eqTime = 4 / R * (y * Math.sin(2 * L0 * R) - 2 * e * Math.sin(M * R) + 4 * e * y * Math.sin(M * R) * Math.cos(2 * L0 * R) - 0.5 * y * y * Math.sin(4 * L0 * R) - 1.25 * e * e * Math.sin(2 * M * R));
    var utcMin = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
    var tst = ((utcMin + eqTime + 4 * lng) % 1440 + 1440) % 1440;
    var ha = tst / 4 < 0 ? tst / 4 + 180 : tst / 4 - 180;
    var cosZ = Math.sin(lat * R) * Math.sin(dec * R) + Math.cos(lat * R) * Math.cos(dec * R) * Math.cos(ha * R);
    return 90 - Math.acos(Math.max(-1, Math.min(1, cosZ))) / R;
  }
  // Crossings of an elevation on the local calendar day of `date`, to the minute.
  function crossings(date, target) {
    var d0 = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0);
    var up = null, down = null, prev = elevation(d0, here.lat, here.lng) - target;
    for (var m = 1; m <= 1440; m++) {
      var t = new Date(d0.getTime() + m * 60000), v = elevation(t, here.lat, here.lng) - target;
      if (prev < 0 && v >= 0 && !up) up = t;
      if (prev >= 0 && v < 0) down = t;
      prev = v;
    }
    return { up: up, down: down };
  }

  // ---------- the palette ----------
  var STOPS = [
    { el: -90, sky: "night" }, { el: -12, sky: "night" }, { el: -6, sky: "dusk" },
    { el: -0.833, sky: "sunset" }, { el: 8, sky: "golden" }, { el: 20, sky: "day" }, { el: 90, sky: "day" }
  ];
  var SKIES = ["day", "golden", "sunset", "dusk", "night"];
  var SURF = ["--paper", "--page", "--track", "--glow", "--accent", "--goal", "--map-bg"];
  var NUM = ["--sky-g", "--sky-s", "--sky-h", "--sky-x", "--sky-b", "--sky-c"];
  var TEXT = [["--ink", "--paper"], ["--mute", "--paper"], ["--label", "--paper"], ["--on-ink", "--ink"], ["--on-accent", "--accent"]];
  var ALL = SURF.concat(NUM, TEXT.map(function (p) { return p[0]; }));
  var cache = null, timer = null, sweepTimer = null, last = null;

  function readStops() {
    var prev = root.getAttribute("data-sky");
    ALL.forEach(function (k) { root.style.removeProperty(k); });
    cache = {};
    SKIES.forEach(function (name) {
      root.setAttribute("data-sky", name);
      var cs = getComputedStyle(root), o = {};
      ALL.forEach(function (k) { o[k] = cs.getPropertyValue(k).trim(); });
      cache[name] = o;
    });
    if (prev == null) root.removeAttribute("data-sky"); else root.setAttribute("data-sky", prev);
  }
  function hex(h) {
    h = h.replace("#", "");
    if (h.length === 3) h = h.split("").map(function (c) { return c + c; }).join("");
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function toHex(c) { return "#" + c.map(function (v) { return Math.round(v).toString(16).padStart(2, "0"); }).join(""); }
  function mix(a, b, t) { var A = hex(a), B = hex(b); return toHex([0, 1, 2].map(function (i) { return A[i] + (B[i] - A[i]) * t; })); }
  function lum(h) {
    var c = hex(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }

  function paint(date) {
    last = date;
    if (root.getAttribute("data-brand") !== "golden-hour") return;
    if (!cache) readStops();
    var el = elevation(date, here.lat, here.lng), i = 0;
    while (i < STOPS.length - 2 && el >= STOPS[i + 1].el) i++;
    var a = STOPS[i], b = STOPS[i + 1];
    var t = Math.min(1, Math.max(0, (el - a.el) / (b.el - a.el)));
    t = t * t * (3 - 2 * t); // ease, so each stop holds a moment
    var A = cache[a.sky], B = cache[b.sky], out = {};
    SURF.forEach(function (k) { out[k] = mix(A[k], B[k], t); });
    NUM.forEach(function (k) { out[k] = String(+(parseFloat(A[k]) + (parseFloat(B[k]) - parseFloat(A[k])) * t).toFixed(3)); });
    TEXT.forEach(function (p) {
      var k = p[0], against = out[p[1]];
      out[k] = contrast(A[k], against) >= contrast(B[k], against) ? A[k] : B[k];
    });
    var sky = t < 0.5 ? a.sky : b.sky;
    root.setAttribute("data-sky", sky);
    Object.keys(out).forEach(function (k) { root.style.setProperty(k, out[k]); });
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", out["--paper"]);
    document.dispatchEvent(new CustomEvent("kaki:sky", { detail: { elevation: el, sky: sky, at: date } }));
  }

  function stopTimers() { clearInterval(timer); timer = null; clearInterval(sweepTimer); sweepTimer = null; }

  var api = {
    set: function (date) { stopTimers(); paint(date instanceof Date ? date : new Date(date)); },
    auto: function () {
      stopTimers();
      paint(new Date());
      timer = setInterval(function () { paint(new Date()); }, 60000);
    },
    setLocation: function (lat, lng) {
      if (typeof lat !== "number" || typeof lng !== "number") return;
      here = { lat: lat, lng: lng, source: "GPS" };
      paint(last || new Date());
    },
    elevation: function (date) { return elevation(date || new Date(), here.lat, here.lng); },
    times: function (date) {
      date = date || new Date();
      var s = crossings(date, -0.833), c = crossings(date, -6);
      return { sunrise: s.up, sunset: s.down, dusk: c.down };
    },
    sweep: function (from, to, seconds) {
      stopTimers();
      var a = +from, b = +to, t0 = performance.now(), ms = (seconds || 15) * 1000;
      sweepTimer = setInterval(function () {
        var k = Math.min(1, (performance.now() - t0) / ms);
        paint(new Date(a + (b - a) * k));
        if (k >= 1) { clearInterval(sweepTimer); sweepTimer = null; }
      }, 100);
    },
    where: function () { return { lat: here.lat, lng: here.lng, source: here.source, zone: zone }; },
    reload: function () { cache = null; }
  };
  window.kakiSky = api;

  // Live mode: follow the GPS fix when app.js exposes window.kaki.onPosition (it loads after this file).
  function hookGps() {
    var k = window.kaki;
    if (k && typeof k.onPosition === "function") {
      try {
        k.onPosition(function (p) {
          var lat = p && (p.lat != null ? p.lat : (p.coords && p.coords.latitude) || (Array.isArray(p) && p[0]));
          var lng = p && (p.lng != null ? p.lng : (p.coords && p.coords.longitude) || (Array.isArray(p) && p[1]));
          if (typeof lat === "number" && typeof lng === "number" && (!api._gps || Math.abs(lat - here.lat) + Math.abs(lng - here.lng) > 0.05)) {
            api._gps = true; api.setLocation(lat, lng);
          }
        });
      } catch (e) { /* hooks optional */ }
      return true;
    }
    return false;
  }
  if (!hookGps()) window.addEventListener("load", hookGps);

  api.auto();
})();
