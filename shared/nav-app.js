(function () {
  const INJECTED = window.__NAV_CONFIG__ || {};
  const CFG = Object.assign({ locate: "geolocation" }, window.NAV_CONFIG || {}, INJECTED);
  const KEY = CFG.amapKey || "";
  const SECURITY = CFG.amapSecurityCode || "";
  if (SECURITY) window._AMapSecurityConfig = { securityJsCode: SECURITY };
  const ROT_SIGN = -1;
  const $ = (id) => document.getElementById(id);
  const RAD = Math.PI / 180;
  const RM = window.RoadMath;
  const NL = window.NavLogic;

  const xy = (p, o) => [(p[0] - o[0]) * RAD * 6378137 * Math.cos(o[1] * RAD), (p[1] - o[1]) * RAD * 6378137];
  const meters = (a, b) => Math.hypot(...xy(b, a));
  const bearing = (a, b) => { const d = xy(b, a); return (Math.atan2(d[0], d[1]) / RAD + 360) % 360; };
  const turnTo = (from, to, k) => from + RM.wrap180(to - from) * k;
  const setText = (id, value) => {
    const el = $(id);
    if (el && el.textContent !== value) el.textContent = value;
  };
  const setHtml = (id, value) => {
    const el = $(id);
    if (el && el.innerHTML !== value) el.innerHTML = value;
  };

  function toGcj(lng, lat) {
    const x = lng - 105, y = lat - 35, PI = Math.PI;
    const w = (v) => (20 * Math.sin(6 * v * PI) + 20 * Math.sin(2 * v * PI)) * 2 / 3;
    let dLat = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x)) + w(x)
      + (20 * Math.sin(y * PI) + 40 * Math.sin(y / 3 * PI)) * 2 / 3 + (160 * Math.sin(y / 12 * PI) + 320 * Math.sin(y * PI / 30)) * 2 / 3;
    let dLng = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x)) + w(x)
      + (20 * Math.sin(x * PI) + 40 * Math.sin(x / 3 * PI)) * 2 / 3 + (150 * Math.sin(x / 12 * PI) + 300 * Math.sin(x / 30 * PI)) * 2 / 3;
    const a = 6378245, ee = 0.00669342162296594;
    const m = 1 - ee * Math.sin(lat * RAD) ** 2;
    dLat = dLat * 180 / ((a * (1 - ee)) / (m * Math.sqrt(m)) * PI);
    dLng = dLng * 180 / (a / Math.sqrt(m) * Math.cos(lat * RAD) * PI);
    return [lng + dLng, lat + dLat];
  }

  const voice = {
    on: true,
    pending: null,
    speaking: false,
    audio: null,
    fails: 0,
    degradeUntil: 0,
  };
  function stopVoice() {
    voice.pending = null;
    voice.speaking = false;
    if (voice.audio) {
      voice.audio.onended = voice.audio.onerror = null;
      voice.audio.pause();
      voice.audio.src = "";
      voice.audio = null;
    }
    if (window.speechSynthesis) speechSynthesis.cancel();
  }
  function say(text) {
    if (!voice.on || !text) return;
    voice.pending = text;
    if (!voice.speaking) playNext();
  }
  function playNext() {
    const text = voice.pending;
    voice.pending = null;
    voice.speaking = !!text;
    if (!text) return;
    const done = () => { voice.speaking = false; if (voice.pending) playNext(); };
    const speakLocal = () => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "zh-CN";
      u.onend = u.onerror = done;
      speechSynthesis.speak(u);
    };
    if (Date.now() < voice.degradeUntil) { speakLocal(); return; }
    const audio = new Audio("/tts?text=" + encodeURIComponent(text));
    voice.audio = audio;
    let settled = false;
    const fail = () => {
      if (settled) return;
      settled = true;
      voice.fails += 1;
      if (voice.fails >= 2) voice.degradeUntil = Date.now() + 20000;
      speakLocal();
    };
    audio.onended = () => { if (settled) return; settled = true; voice.fails = 0; voice.audio = null; done(); };
    audio.onerror = fail;
    audio.play().catch(fail);
  }

  function isTurnAction(act) {
    return /左转|右转|掉头|左后|右后|向左|向右|靠左|靠右|环岛/.test(act || "");
  }
  function setJunctionVisible(show) {
    const box = $("junction");
    box.classList.toggle("show", !!show);
    box.setAttribute("aria-hidden", show ? "false" : "true");
    box.style.display = show ? "" : "none";
  }

  if (!KEY || !SECURITY) {
    $("tip").textContent = CFG.error || "未配置高德地图密钥，请设置 AMAP_KEY 与 AMAP_SECURITY_CODE";
  } else {
    const script = document.createElement("script");
    script.src = "https://webapi.amap.com/maps?v=2.0&key=" + encodeURIComponent(KEY) + "&plugin=AMap.Driving,AMap.AutoComplete,AMap.PlaceSearch";
    script.onload = () => {
      let tries = 0;
      const wait = () => {
        if (window.AMap && AMap.Map && AMap.Driving) start();
        else if (++tries < 100) setTimeout(wait, 100);
        else $("tip").textContent = "地图加载失败，请刷新重试";
      };
      wait();
    };
    script.onerror = () => { $("tip").textContent = "地图加载失败，请检查网络"; };
    document.head.appendChild(script);
  }

  function start() {
    const map = new AMap.Map("map", {
      viewMode: "3D", zoom: 17.5, pitch: 55, rotation: 0,
      center: [116.397428, 39.90923], mapStyle: "amap://styles/darkblue",
      features: ["bg", "road", "building", "point"],
    });
    const trafficLayer = new AMap.TileLayer.Traffic({ zIndex: 10, opacity: 0.9 });
    const satLayer = new AMap.TileLayer.Satellite({ zIndex: 1 });
    let jmap = null, jline = null, jcar = null, jMapFailed = false, jHealthAt = 0;
    const jcanvas = $("jcanvas");
    const carHud = document.createElement("div");
    carHud.id = "carHud";
    carHud.innerHTML = '<svg width="64" height="64" viewBox="0 0 64 64"><circle class="carpulse" cx="32" cy="32" r="26" fill="#2f7bff"/><circle cx="32" cy="32" r="17" fill="#fff"/><path d="M32 17 L43 45 L32 38 L21 45 Z" fill="#1677ff"/></svg>';
    $("map").appendChild(carHud);
    setJunctionVisible(false);
    const junctionAmapHealthy = () => {
      if (!jmap) return false;
      const host = $("jmap");
      if (!host || host.clientWidth < 8 || host.clientHeight < 8) return false;
      const canvas = host.querySelector("canvas");
      if (canvas) return canvas.width >= 8 && canvas.height >= 8 && canvas.clientWidth >= 8 && canvas.clientHeight >= 8;
      const tiles = [...host.querySelectorAll(".amap-layer-tile img")];
      return tiles.some((img) => img.naturalWidth > 8 && img.clientWidth > 4);
    };
    const markJunctionHealth = () => {
      const box = $("junction");
      const ok = junctionAmapHealthy();
      box.classList.toggle("amap-ok", ok);
      return ok;
    };
    const ensureJunctionMap = () => {
      if (jMapFailed) return false;
      const host = $("jmap");
      if (!host || host.clientWidth < 8 || host.clientHeight < 8) return false;
      try {
        if (!jmap) {
          jmap = new AMap.Map("jmap", {
            viewMode: "2D", zoom: 18.5, pitch: 0, rotation: 0,
            center: [116.397428, 39.90923], mapStyle: "amap://styles/darkblue",
            features: ["bg", "road", "building", "point"],
            dragEnable: false, zoomEnable: false, scrollWheel: false, doubleClickZoom: false, keyboardEnable: false,
            animateEnable: false,
          });
          jline = new AMap.Polyline({ strokeColor: "#19b96b", strokeWeight: 10, showDir: true, lineJoin: "round", zIndex: 50 });
          jcar = new AMap.Marker({
            anchor: "center", zIndex: 300,
            content: '<svg width="40" height="40" viewBox="0 0 64 64"><circle cx="32" cy="32" r="17" fill="#fff"/><path d="M32 17 L43 45 L32 38 L21 45 Z" fill="#1677ff"/></svg>',
          });
          jline.setMap(jmap);
          jcar.setMap(jmap);
        }
        jmap.resize();
        if (route && route.pts) jline.setPath(route.pts);
        return true;
      } catch (e) {
        console.error(e);
        jMapFailed = true;
        $("junction").classList.remove("amap-ok");
        return false;
      }
    };
    const syncMaps = () => {
      try { map.resize(); } catch (e) {}
      if ($("junction").classList.contains("show")) {
        ensureJunctionMap();
        markJunctionHealth();
      } else {
        try { if (jmap) jmap.resize(); } catch (e) {}
      }
    };
    const onViewportChange = () => {
      requestAnimationFrame(() => {
        syncMaps();
        setTimeout(syncMaps, 80);
        setTimeout(syncMaps, 240);
      });
    };
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("orientationchange", onViewportChange);
    if (window.visualViewport) visualViewport.addEventListener("resize", onViewportChange);
    const portraitMq = window.matchMedia("(orientation: portrait) and (max-width: 900px)");
    if (portraitMq.addEventListener) portraitMq.addEventListener("change", onViewportChange);
    else if (portraitMq.addListener) portraitMq.addListener(onViewportChange);
    onViewportChange();
    const car = new AMap.Marker({
      position: map.getCenter(), anchor: "center", zIndex: 300,
      content: '<svg width="64" height="64" viewBox="0 0 64 64"><circle class="carpulse" cx="32" cy="32" r="26" fill="#2f7bff"/><circle cx="32" cy="32" r="17" fill="#fff"/><path d="M32 17 L43 45 L32 38 L21 45 Z" fill="#1677ff"/></svg>',
    });
    car.setMap(map);
    car.hide();
    carHud.classList.add("show");
    const casing = new AMap.Polyline({ strokeColor: "#ffffff", strokeWeight: 21, lineJoin: "round", zIndex: 49 });
    const line = new AMap.Polyline({ strokeColor: "#19b96b", strokeWeight: 15, showDir: true, lineJoin: "round", zIndex: 50 });
    const driving = new AMap.Driving({});

    let pos = [116.397428, 39.90923], head = 0, speed = 0;
    let route = null, dest = null, s = 0, target = 0, sim = false, follow = true;
    let off = 0, planning = false, hasFix = false, last = performance.now(), pendingSim = false;
    let waitingDestination = null, lastGpsPoint = null;
    let joined = false, rerouteState = { fails: 0, nextAt: 0, lastSayAt: 0 };
    let lastHudAt = 0, lastJunctionAt = 0, lastZoom = 0, followUi = null;
    let lastGuide = { st: null, left: 0 };
    $("tip").textContent = KEY && SECURITY ? "请选择目的地" : (CFG.error || "未配置高德地图密钥，请设置 AMAP_KEY 与 AMAP_SECURITY_CODE");

    function clearRouteView() {
      route = null;
      joined = false;
      off = 0;
      window.__routeAhead = null;
      window.__navRoute = null;
      setJunctionVisible(false);
    }

    function plan(to, rerouting) {
      if (planning) return;
      if (rerouting && NL && !NL.canAttemptReroute(Date.now(), rerouteState)) return;
      if (!rerouting && CFG.locate === "geolocation" && !hasFix && !pendingSim) {
        dest = to;
        waitingDestination = to;
        $("tip").textContent = "正在获取当前位置…";
        $("eta").textContent = "请允许浏览器使用位置后开始导航";
        return;
      }
      planning = true; dest = to;
      driving.search(pos, to, (status, result) => {
        planning = false;
        if (status !== "complete") {
          if (pendingSim && !plan.retried) {
            plan.retried = true;
            pos = [116.397428, 39.90923];
            setTimeout(() => plan([pos[0] + 0.045, pos[1] - 0.03]), 300);
            return;
          }
          pendingSim = false;
          if (rerouting && NL) rerouteState = NL.noteRerouteFailure(Date.now(), rerouteState);
          $("tip").textContent = (rerouting ? "偏航重规划失败，稍后重试" : "路线规划失败") + (result && result.info ? "：" + result.info : "");
          return;
        }
        plan.retried = false;
        if (rerouting && NL) rerouteState = NL.noteRerouteSuccess(rerouteState);
        joined = false;
        off = 0;
        const pts = [], cum = [], steps = [];
        for (const st of result.routes[0].steps) {
          for (const p of st.path) {
            const q = [p.lng, p.lat];
            const d = pts.length ? meters(pts[pts.length - 1], q) : 0;
            if (pts.length && d < 0.5) continue;
            cum.push(pts.length ? cum[cum.length - 1] + d : 0);
            pts.push(q);
          }
          steps.push({ end: cum[cum.length - 1], action: st.action || "", road: st.road, said: {} });
        }
        steps.forEach((st, i) => {
          const next = steps[i + 1];
          st.text = !next ? "到达目的地" : (st.action || "继续行驶") + (next.road ? "，进入" + next.road : "");
        });
        route = { pts, cum, steps, total: cum[cum.length - 1], time: result.routes[0].time || 0 };
        RM.prepareRoute(route);
        RM.buildScenery(route);
        window.__navRoute = route;
        s = target = 0; off = 0;
        // A newly planned route defines the initial 3D frame. Without this,
        // the world keeps the previous heading until movement starts.
        pos = RM.pointAt(route, 0);
        head = RM.headingAt(route, 0);
        route.headingReady = true;
        casing.setPath(pts); casing.setMap(map); line.setPath(pts); line.setMap(map);
        if (jline) jline.setPath(pts);
        follow = true;
        if (pendingSim) { pendingSim = false; sim = true; speed = 0; $("sim").textContent = "停止模拟"; say("开始模拟导航"); }
        if (rerouting) {
          const now = Date.now();
          if (!NL || NL.shouldAnnounceReroute(now, rerouteState.lastSayAt)) {
            say("您已偏航，已为您重新规划路线");
            rerouteState.lastSayAt = now;
          }
        } else say(`路线规划完成，全程${(route.total / 1000).toFixed(1)}公里`);
      });
    }

    function snap(p) {
      return RM.snapToRoute(route, p, s);
    }

    function drawJunctionView(turn) {
      if (!jcanvas) return;
      const box = $("junction");
      const cssW = box.clientWidth;
      const cssH = box.clientHeight;
      if (cssW < 8 || cssH < 8) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pw = Math.round(cssW * dpr), ph = Math.round(cssH * dpr);
      if (jcanvas.width !== pw || jcanvas.height !== ph) {
        jcanvas.width = pw;
        jcanvas.height = ph;
      }
      const g = jcanvas.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = "#10202c";
      g.fillRect(0, 0, cssW, cssH);
      g.strokeStyle = "rgba(255,255,255,.06)";
      g.lineWidth = 1;
      for (let x = 16; x < cssW; x += 22) {
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x, cssH); g.stroke();
      }
      for (let y = 16; y < cssH; y += 22) {
        g.beginPath(); g.moveTo(0, y); g.lineTo(cssW, y); g.stroke();
      }
      if (!route || !turn) return;
      const origin = turn;
      const rot = -head * RAD;
      const scale = Math.min(cssW, cssH) / 168;
      const project = (p) => {
        const d = xy(p, origin);
        const xr = d[0] * Math.cos(rot) - d[1] * Math.sin(rot);
        const yr = d[0] * Math.sin(rot) + d[1] * Math.cos(rot);
        return [cssW * 0.5 + xr * scale, cssH * 0.58 - yr * scale];
      };
      const drawPath = (pts, color, width) => {
        if (!pts.length) return;
        g.beginPath();
        pts.forEach((p, i) => {
          const q = project(p);
          if (i) g.lineTo(q[0], q[1]);
          else g.moveTo(q[0], q[1]);
        });
        g.strokeStyle = color;
        g.lineWidth = width;
        g.lineJoin = "round";
        g.lineCap = "round";
        g.stroke();
      };
      const nearby = [];
      const from = Math.max(0, s - 50);
      const to = Math.min(route.total, s + 180);
      for (let d = from; d <= to; d += 3) nearby.push(RM.pointAt(route, d));
      nearby.push(RM.pointAt(route, to));
      drawPath(nearby, "#d9e4ea", 16);
      drawPath(nearby, "#19b96b", 10);
      const turnPt = project(turn);
      g.fillStyle = "rgba(255,194,51,.92)";
      g.beginPath();
      g.arc(turnPt[0], turnPt[1], 5, 0, Math.PI * 2);
      g.fill();
      const carPt = project(pos);
      g.save();
      g.translate(carPt[0], carPt[1]);
      g.fillStyle = "#ffffff";
      g.beginPath();
      g.arc(0, 0, 11, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#1677ff";
      g.beginPath();
      g.moveTo(0, -9);
      g.lineTo(7, 8);
      g.lineTo(0, 4);
      g.lineTo(-7, 8);
      g.closePath();
      g.fill();
      g.restore();
    }

    function updateJunctionView(st, left) {
      const showJ = !!(st && isTurnAction(st.action) && left < 300 && route && route.total - s > 30);
      setJunctionVisible(showJ);
      if (!showJ) {
        $("junction").classList.remove("amap-ok");
        return false;
      }
      const turn = RM.pointAt(route, st.end);
      setText("jlabel", `${Math.round(left)} 米后 ${st.text}`);
      drawJunctionView(turn);
      const ready = ensureJunctionMap();
      if (ready && jmap && turn && Number.isFinite(turn[0]) && Number.isFinite(turn[1]) && Number.isFinite(pos[0]) && Number.isFinite(pos[1])) {
        try {
          jmap.setCenter(turn, true);
          jmap.setRotation(ROT_SIGN * head, true);
          jcar.setPosition(pos);
          jcar.setAngle(0);
        } catch (e) {
          console.error(e);
        }
      }
      const nowMs = performance.now();
      if (nowMs - jHealthAt >= 240) {
        markJunctionHealth();
        jHealthAt = nowMs;
      }
      return true;
    }

    function guide() {
      const st = route.steps.find((x) => x.end > s + 1) || route.steps[route.steps.length - 1];
      const left = Math.max(0, st.end - s);
      const distHtml = left > 1000 ? (left / 1000).toFixed(1) + " <small>公里</small>" : Math.round(left / 10) * 10 + " <small>米</small>";
      setHtml("dist", distHtml);
      setText("tip", st.text);
      const act = st.action || "";
      const deg = /掉头/.test(act) ? 180 : /左后/.test(act) ? -135 : /右后/.test(act) ? 135
        : /左转|向左/.test(act) ? -90 : /右转|向右/.test(act) ? 90
        : /左前方|靠左/.test(act) ? -45 : /右前方|靠右/.test(act) ? 45 : 0;
      const arrow = document.querySelector("#arrow svg");
      const arrowTf = `rotate(${deg}deg)`;
      if (arrow && arrow.style.transform !== arrowTf) arrow.style.transform = arrowTf;
      const remainKm = (route.total - s) / 1000;
      const remainMin = route.time ? Math.max(1, Math.round(route.time * (route.total - s) / route.total / 60)) : 0;
      const arr = new Date(Date.now() + remainMin * 60000);
      setText("eta", remainMin ? `${remainMin} 分钟 · ${String(arr.getHours()).padStart(2, "0")}:${String(arr.getMinutes()).padStart(2, "0")} 到达` : "导航中");
      setText("sub", `剩余 ${remainKm.toFixed(1)} 公里`);
      const pct = route.total ? (s / route.total * 100) : 0;
      setText("statKm", (s / 1000).toFixed(2));
      setText("statPct", pct.toFixed(2) + "%");
      setText("roadPct", pct.toFixed(2) + "%");
      const fillH = pct + "%";
      if ($("progressFill").style.height !== fillH) $("progressFill").style.height = fillH;
      if (st.road) { setText("roadName", st.road); setText("taskname", st.road); }
      setHtml("remain", `${remainKm.toFixed(2)} 公里 <b>${remainMin ? Math.floor(remainMin / 60) + "小时" + (remainMin % 60) + "分钟" : "--"}</b>`);
      setText("sweepState", speed > 0.5 ? "清扫中" : "待作业");
      const showJ = updateJunctionView(st, left);
      lastJunctionAt = performance.now();
      const wantZoom = follow ? (showJ && left < 120 ? 18.5 : 17.5) : lastZoom;
      if (follow && wantZoom !== lastZoom) {
        map.setZoom(wantZoom);
        lastZoom = wantZoom;
      }
      for (const m of [500, 200, 40]) {
        if (left > m || st.said[m]) continue;
        st.said[m] = true;
        if (m > 40 && left < m * 0.7) continue;
        say(m === 40 ? st.text : `前方${m}米，${st.text}`);
        break;
      }
      return { st, left };
    }

    function publishRoute() {
      if (!route) {
        window.__routeAhead = null;
        window.__navRoute = null;
        return;
      }
      window.__navHead = head;
      window.__navS = s;
      window.__navRoute = route;
    }

    function frame(now) {
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      try { frameBody(dt); } catch (e) { console.error(e); }
      requestAnimationFrame(frame);
    }
    function frameBody(dt) {
      if (route) {
        const nowMs = performance.now();
        const hudDue = nowMs - lastHudAt >= 100;
        if (sim) {
          if (hudDue || !lastGuide.st) lastGuide = guide();
          const st = lastGuide.st || route.steps[0];
          const left = Math.max(0, (st.end || 0) - s);
          const want = left < 60 && isTurnAction(st.action) ? 5 : 16;
          speed += Math.max(-4 * dt, Math.min(2.5 * dt, want - speed));
          s = target = Math.min(route.total, s + speed * dt);
        } else if (hasFix) {
          target = Math.min(route.total, target + speed * dt);
          s += (target - s) * Math.min(1, dt * 3);
          if (hudDue || !lastGuide.st) lastGuide = guide();
        }
        if (hudDue) lastHudAt = nowMs;
        if (sim || (hasFix && joined && off === 0)) {
          pos = RM.pointAt(route, s);
          const want = RM.headingAt(route, s);
          if (!route.headingReady) { head = want; route.headingReady = true; }
          else head = turnTo(head, want, Math.min(1, dt * 6));
          publishRoute();
        }
        if (route.total - s < 8 && (sim || hasFix)) {
          sim = false; speed = 0;
          line.setMap(null); casing.setMap(null);
          $("sim").textContent = "模拟行驶"; $("dist").textContent = "到达"; $("eta").textContent = "已到达目的地"; $("sub").textContent = "";
          say("已到达目的地，本次导航结束");
          clearRouteView();
        }
      } else {
        window.__routeAhead = null;
      }
      if (follow) {
        if (followUi !== true) {
          car.hide();
          carHud.classList.add("show");
          followUi = true;
        }
        map.setRotation(ROT_SIGN * head, true);
        map.setCenter(pos, true);
      } else {
        if (followUi !== false) {
          carHud.classList.remove("show");
          car.show();
          followUi = false;
        }
        car.setPosition(pos);
        car.setAngle(head - ROT_SIGN * map.getRotation());
      }
      if (route && lastGuide.st && performance.now() - lastJunctionAt >= 32) {
        const left = Math.max(0, (lastGuide.st.end || 0) - s);
        updateJunctionView(lastGuide.st, left);
        lastJunctionAt = performance.now();
      }
      const shown = route || sim ? speed : 0;
      setText("speed", String(Math.round(shown * 3.6)));
      window.__navSpeed = shown;
      window.__navHead = head;
    }
    requestAnimationFrame(frame);
    setInterval(() => { if (performance.now() - last > 600) frame(performance.now()); }, 300);

    function onGps(g, error) {
      if (sim) return;
      hasFix = g.fix;
      if (!g.fix) {
        speed = 0;
        const message = error && error.code === 1 ? "请允许浏览器使用位置" : error && error.code === 2 ? "暂时无法获取位置" : "GPS 无定位信号";
        $("eta").textContent = message;
        return;
      }
      const p = toGcj(g.lon, g.lat);
      speed = g.speed || 0;
      const movedHead = lastGpsPoint && meters(lastGpsPoint, p) > 2 ? bearing(lastGpsPoint, p) : null;
      if (Number.isFinite(g.heading) && g.heading >= 0) head = g.heading;
      else if (movedHead != null && speed > 1.5) head = movedHead;
      lastGpsPoint = p;
      if (!route) {
        pos = p;
        if (waitingDestination) {
          const next = waitingDestination;
          waitingDestination = null;
          plan(next);
        }
        $("eta").textContent = "已获取当前位置，请选择目的地";
      } else {
        const m = snap(p);
        const ev = NL
          ? NL.evaluateOffRoute({ dist: m.dist, joined, offCount: off, sim })
          : { joined: m.dist < 35, offCount: m.dist < 35 ? 0 : off + 1, reroute: m.dist >= 35 && off + 1 >= 3, onRoute: m.dist < 35 };
        joined = ev.joined;
        off = ev.offCount;
        if (ev.onRoute) {
          const merged = NL ? NL.mergeRouteProgress(s, m.s) : { s: m.s, held: false };
          if (merged.held) target = Math.max(target, s);
          else if (merged.s + 1 < s) { s = target = merged.s; }
          else target = merged.s;
        } else {
          pos = p;
          if (joined) speed = 0;
          if (ev.reroute) plan(dest, true);
        }
      }
    }

    if (CFG.locate === "pos") {
      const poll = async () => {
        try {
          const g = await (await fetch("/pos", { cache: "no-store" })).json();
          onGps(g);
        } catch (e) { hasFix = false; speed = 0; }
        setTimeout(poll, 1000);
      };
      poll();
    } else if (navigator.geolocation) {
      navigator.geolocation.watchPosition(
        (p) => onGps({
          fix: true,
          lat: p.coords.latitude,
          lon: p.coords.longitude,
          speed: p.coords.speed || 0,
          heading: p.coords.heading,
        }),
        (error) => onGps({ fix: false }, error),
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 },
      );
    } else $("eta").textContent = "浏览器不支持定位，可使用模拟行驶";

    map.on("click", (e) => { sim = false; speed = 0; $("sim").textContent = "模拟行驶"; plan([e.lnglat.lng, e.lnglat.lat]); });
    map.on("dragstart", () => { follow = false; carHud.classList.remove("show"); car.show(); });
    $("follow").onclick = () => { follow = true; map.setZoom(17.5); map.setPitch(50); car.hide(); carHud.classList.add("show"); map.setCenter(pos, true); map.setRotation(ROT_SIGN * head, true); };
    $("voice").onclick = () => {
      voice.on = !voice.on;
      $("voice").classList.toggle("on", voice.on);
      if (!voice.on) stopVoice();
    };
    $("traffic").onclick = () => {
      const on = $("traffic").classList.toggle("on");
      if (on) trafficLayer.setMap(map); else trafficLayer.setMap(null);
    };
    $("sat").onclick = () => {
      const on = $("sat").classList.toggle("on");
      if (on) { satLayer.setMap(map); map.setMapStyle("amap://styles/normal"); }
      else { satLayer.setMap(null); map.setMapStyle("amap://styles/darkblue"); }
    };
    const placeSearch = new AMap.PlaceSearch({ city: "全国" });
    const autoComplete = new AMap.AutoComplete({ city: "全国" });
    const suggestionBox = $("suggestions");
    let suggestionTips = [];
    const escapeHtml = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[char]));
    const hideSuggestions = () => {
      if (!suggestionBox) return;
      suggestionBox.classList.remove("show");
      suggestionBox.innerHTML = "";
      suggestionTips = [];
    };
    const tipLocation = (tip) => {
      if (!tip || !tip.location) return null;
      const lng = typeof tip.location.getLng === "function" ? tip.location.getLng() : tip.location.lng;
      const lat = typeof tip.location.getLat === "function" ? tip.location.getLat() : tip.location.lat;
      return Number.isFinite(Number(lng)) && Number.isFinite(Number(lat)) ? [Number(lng), Number(lat)] : null;
    };
    const chooseTip = (tip) => {
      if (!tip) return;
      $("q").value = tip.name || $("q").value;
      hideSuggestions();
      const location = tipLocation(tip);
      if (location) {
        sim = false; speed = 0; $("sim").textContent = "模拟行驶";
        plan(location);
        return;
      }
      placeSearch.search(tip.name || $("q").value, (status, result) => {
        const poi = result && result.poiList && result.poiList.pois && result.poiList.pois[0];
        const location = tipLocation(poi);
        if (status === "complete" && location) plan(location);
        else $("tip").textContent = "没找到这个地点";
      });
    };
    const renderSuggestions = (tips) => {
      if (!suggestionBox) return;
      suggestionTips = (tips || []).filter((tip) => tip && tip.name).slice(0, 6);
      suggestionBox.innerHTML = suggestionTips.map((tip, i) => (
        `<button type="button" data-suggestion="${i}"><b>${escapeHtml(tip.name)}</b><small>${escapeHtml(tip.district || tip.address || "")}</small></button>`
      )).join("");
      suggestionBox.classList.toggle("show", suggestionTips.length > 0);
      suggestionBox.querySelectorAll("button").forEach((button) => {
        button.onclick = () => chooseTip(suggestionTips[Number(button.dataset.suggestion)]);
      });
    };
    $("q").oninput = () => {
      const value = $("q").value.trim();
      if (!value) { hideSuggestions(); return; }
      autoComplete.search(value, (status, result) => {
        if (status === "complete") renderSuggestions(result && result.tips);
        else hideSuggestions();
      });
    };
    $("q").onfocus = () => {
      if ($("q").value.trim()) autoComplete.search($("q").value.trim(), (status, result) => {
        if (status === "complete") renderSuggestions(result && result.tips);
      });
    };
    document.addEventListener("click", (event) => {
      if (!$("search").contains(event.target)) hideSuggestions();
    });
    const doSearch = () => {
      const kw = $("q").value.trim(); if (!kw) return;
      hideSuggestions();
      placeSearch.search(kw, (status, result) => {
        const poi = result && result.poiList && result.poiList.pois && result.poiList.pois[0];
        const location = tipLocation(poi);
        if (status === "complete" && location) { sim = false; speed = 0; $("sim").textContent = "模拟行驶"; plan(location); }
        else $("tip").textContent = "没找到这个地点";
      });
    };
    $("go").onclick = doSearch;
    $("q").onkeydown = (e) => { if (e.key === "Enter") doSearch(); };
    document.querySelectorAll("#views button").forEach((b) => {
      b.onclick = () => {
        document.querySelectorAll("#views button").forEach((x) => x.classList.remove("on"));
        b.classList.add("on");
        if (window.__setCamMode) window.__setCamMode(b.dataset.v);
      };
    });
    $("brushL").onclick = () => { $("brushL").classList.add("on"); $("brushR").classList.remove("on"); say("贴左清扫"); };
    $("brushR").onclick = () => { $("brushR").classList.add("on"); $("brushL").classList.remove("on"); say("贴右清扫"); };
    $("sim").onclick = () => {
      if (!route && !sim) {
        pendingSim = true;
        $("tip").textContent = "正在规划演示路线";
        plan([pos[0] + 0.045, pos[1] - 0.03]);
        return;
      }
      sim = !sim; speed = 0; follow = true;
      $("sim").textContent = sim ? "停止模拟" : "模拟行驶";
      if (sim) say("开始模拟导航");
    };
  }

  startScene();

  function startScene() {
    window.__rvErr = "";
    window.addEventListener("error", (e) => { window.__rvErr = (e.message || "") + " @" + (e.lineno || ""); });
    const host = document.getElementById("right");
    const canvas = document.createElement("canvas");
    canvas.id = "realview";
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;z-index:1;";
    host.insertBefore(canvas, host.children[1]);
    const loadMask = document.createElement("div");
    loadMask.style.cssText = "position:absolute;inset:0;z-index:3;background:#101c28;color:#cfe3f2;display:flex;align-items:center;justify-content:center;font-size:18px;";
    loadMask.textContent = "正在加载 3D 场景…";
    host.appendChild(loadMask);
    setTimeout(() => loadMask.remove(), 9000);
    const vid = document.getElementById("surround");
    if (vid) vid.style.display = "none";
    if (!window.THREE) { canvas.remove(); return; }
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); }
    catch (e) { canvas.remove(); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;

    const scene = new THREE.Scene();
    const world = new THREE.Group();
    world.matrixAutoUpdate = false;
    scene.add(world);
    const skyGeo = new THREE.SphereGeometry(420, 24, 14);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { top: { value: new THREE.Color(0x7d9fc4) }, mid: { value: new THREE.Color(0xe8c9a8) }, bot: { value: new THREE.Color(0xf7ddba) } },
      vertexShader: "varying vec3 vP; void main(){vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
      fragmentShader: "uniform vec3 top;uniform vec3 mid;uniform vec3 bot;varying vec3 vP;void main(){float h=normalize(vP).y;vec3 c=h>0.18?mix(mid,top,smoothstep(0.18,0.75,h)):mix(bot,mid,smoothstep(-0.05,0.18,h));gl_FragColor=vec4(c,1.0);}",
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));
    scene.fog = new THREE.FogExp2(0xdcc7ae, 0.0042);
    let qualityMode = localStorage.getItem("nav-quality") || "auto";
    const qualityButton = document.getElementById("quality");
    const applyQuality = () => {
      const low = qualityMode === "low" || (qualityMode === "auto" && window.innerWidth < 900);
      renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.shadowMap.enabled = !low;
      scene.fog.density = low ? 0.0055 : 0.0042;
      if (qualityButton) qualityButton.textContent = low ? "流畅" : qualityMode === "high" ? "高画质" : "自动";
    };
    if (qualityButton) qualityButton.onclick = () => {
      qualityMode = qualityMode === "auto" ? "high" : qualityMode === "high" ? "low" : "auto";
      localStorage.setItem("nav-quality", qualityMode);
      applyQuality();
    };
    window.addEventListener("resize", applyQuality);
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 900);
    scene.add(new THREE.HemisphereLight(0xd8ecff, 0x3d4a42, 1.05));
    const fill = new THREE.DirectionalLight(0xb7d7ef, 0.42);
    fill.position.set(36, 18, 42);
    scene.add(fill);
    const sun = new THREE.DirectionalLight(0xffd9a8, 2.25);
    sun.position.set(-42, 26, -60); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 34, bottom: -30, near: 5, far: 150 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    scene.add(sun);
    applyQuality();

    const tl = new THREE.TextureLoader();
    function pbr(name, rx, ry) {
      const load = (suffix, srgb) => {
        const t = tl.load("tex/" + name + "_" + suffix + ".jpg");
        t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8;
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        return t;
      };
      const diffuse = load("Diffuse", true);
      const normal = load("nor_gl");
      const roughness = load("Rough");
      // The source asphalt scan has long cracks along its vertical axis. Turn
      // the maps across the lane so they do not become continuous road streaks.
      if (name === "asphalt") {
        [diffuse, normal, roughness].forEach((texture) => {
          texture.center.set(0.5, 0.5);
          texture.rotation = Math.PI / 2;
        });
      }
      return new THREE.MeshStandardMaterial({ map: diffuse, normalMap: normal, roughnessMap: roughness, roughness: 0.88, metalness: 0 });
    }
    const asphaltMat = pbr("asphalt", 2, 18);
    const grassMat = pbr("grass", 8, 18);
    const walkMat = pbr("walk", 1.2, 18);
    const lineMat = new THREE.MeshStandardMaterial({ color: 0xe9edee, roughness: 0.8 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0xd7dde2, roughness: 0.35, metalness: 0.7 });
    const curbMat = new THREE.MeshStandardMaterial({ color: 0xb4b9bd, roughness: 0.9 });

    function makeBuildingMaterial() {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 512;
      const g = canvas.getContext("2d");
      const gradient = g.createLinearGradient(0, 0, 0, 512);
      gradient.addColorStop(0, "#d5d0c7");
      gradient.addColorStop(0.55, "#aeb4b9");
      gradient.addColorStop(1, "#777f86");
      g.fillStyle = gradient;
      g.fillRect(0, 0, 512, 512);
      g.fillStyle = "rgba(35,48,58,.62)";
      for (let y = 28; y < 480; y += 48) {
        for (let x = 24; x < 500; x += 44) {
          const w = 24 + ((x * 13 + y * 7) % 12);
          const h = 20 + ((x * 5 + y * 11) % 10);
          g.fillRect(x, y, w, h);
          g.fillStyle = "rgba(225,235,236,.25)";
          g.fillRect(x + 3, y + 3, Math.max(3, w - 6), 2);
          g.fillStyle = "rgba(35,48,58,.62)";
        }
      }
      g.strokeStyle = "rgba(255,255,255,.16)";
      g.lineWidth = 3;
      for (let y = 18; y < 512; y += 48) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = 8;
      return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.76, metalness: 0.04 });
    }
    const buildingMat = makeBuildingMaterial();

    function makeRibbon(mat) {
      const geo = new THREE.BufferGeometry();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      mesh.userData.n = 0;
      world.add(mesh);
      return mesh;
    }
    function ensureRibbon(mesh, n, stride) {
      if (mesh.userData.n === n && mesh.userData.stride === stride) return;
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(n * stride * 3);
      const uv = new Float32Array(n * stride * 2);
      const idx = [];
      for (let i = 0; i < n - 1; i++) {
        for (let k = 0; k < stride - 1; k++) {
          const a = i * stride + k, b = a + 1, c = a + stride, d = c + 1;
          idx.push(a, b, c, b, d, c);
        }
        if (stride > 2) {
          const a = i * stride + (stride - 1), b = i * stride, c = a + stride, d = b + stride;
          idx.push(a, b, c, b, d, c);
        }
      }
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      geo.setIndex(idx);
      mesh.geometry.dispose();
      mesh.geometry = geo;
      mesh.userData.n = n;
      mesh.userData.stride = stride;
      mesh.userData.normalsReady = false;
    }
    const roadMesh = makeRibbon(asphaltMat);
    const walkL = makeRibbon(walkMat);
    const walkR = makeRibbon(walkMat);
    const grassL = makeRibbon(grassMat);
    const grassR = makeRibbon(grassMat);
    const crossMesh = makeRibbon(asphaltMat);
    world.remove(crossMesh);
    scene.add(crossMesh);
    crossMesh.visible = false;
    crossMesh.frustumCulled = false;
    const railL = makeRibbon(railMat);
    const railR = makeRibbon(railMat);
    const railL2 = makeRibbon(railMat);
    const railR2 = makeRibbon(railMat);
    const curbL = makeRibbon(curbMat);
    const curbR = makeRibbon(curbMat);
    const detailRoot = new THREE.Group();
    world.add(detailRoot);
    const detailMaterials = {
      stop: new THREE.MeshStandardMaterial({ color: 0xf4f5ef, roughness: 0.72, transparent: true, opacity: 0.92 }),
      crosswalk: new THREE.MeshStandardMaterial({ color: 0xf4f5ef, roughness: 0.72, transparent: true, opacity: 0.85 }),
      arrow: new THREE.MeshStandardMaterial({ color: 0xe7edf0, roughness: 0.65, transparent: true, opacity: 0.9 }),
    };

    function makeLaneTexture() {
      const canvas = document.createElement("canvas");
      canvas.width = 256;
      canvas.height = 256;
      const g = canvas.getContext("2d");
      g.clearRect(0, 0, 256, 256);
      const laneLayout = RM.laneLayout();
      const uOf = (lat) => ((lat + RM.ROAD_HALF) / (RM.ROAD_HALF * 2)) * 256;
      g.fillStyle = "#e9edee";
      const band = (lat, half) => {
        const x0 = uOf(lat - half), x1 = uOf(lat + half);
        g.fillRect(x0, 0, Math.max(2, x1 - x0), 256);
      };
      band(-(laneLayout.roadHalf - laneLayout.edge), 0.11);
      band(laneLayout.roadHalf - laneLayout.edge, 0.11);
      const dashH = 256 * (2.8 / 8);
      const dashBand = (lat, half) => {
        const x0 = uOf(lat - half), x1 = uOf(lat + half);
        g.fillRect(x0, 0, Math.max(2, x1 - x0), dashH);
      };
      laneLayout.lanes.forEach((lane) => dashBand(lane.center, 0.09));
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 8;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    }
    const laneMat = new THREE.MeshBasicMaterial({
      map: makeLaneTexture(),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const laneMesh = makeRibbon(laneMat);
    laneMesh.renderOrder = 2;
    laneMesh.visible = true;
    const SHOW_ROUTE_MARKINGS = true;

    function headingStep(a, b) {
      let d = b - a;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return Math.abs(d);
    }

    function sharpJoin(samples, i) {
      if (i <= 0 || i >= samples.length - 1) return false;
      return headingStep(samples[i - 1].hd, samples[i].hd) > 0.12 || headingStep(samples[i].hd, samples[i + 1].hd) > 0.12;
    }

    function writeRibbon(mesh, samples, lat0, lat1, y, uvMode) {
      const n = samples.length;
      ensureRibbon(mesh, n, 2);
      const pos = mesh.geometry.attributes.position.array;
      const uv = mesh.geometry.attributes.uv.array;
      for (let i = 0; i < n; i++) {
        const sample = samples[i];
        const broken = uvMode === "lane" && sharpJoin(samples, i);
        const a = broken ? { x: sample.x, z: sample.z } : RM.offsetPoint(sample, lat0);
        const b = broken ? { x: sample.x, z: sample.z } : RM.offsetPoint(sample, lat1);
        const o = i * 6;
        pos[o] = a.x; pos[o + 1] = y; pos[o + 2] = a.z;
        pos[o + 3] = b.x; pos[o + 4] = y; pos[o + 5] = b.z;
        const along = sample.s || 0;
        if (uvMode === "lane") {
          uv[i * 4] = 0; uv[i * 4 + 1] = along / 8;
          uv[i * 4 + 2] = 1; uv[i * 4 + 3] = along / 8;
        } else {
          const v = along / 18;
          uv[i * 4] = 0; uv[i * 4 + 1] = v; uv[i * 4 + 2] = 1; uv[i * 4 + 3] = v;
        }
      }
      mesh.geometry.attributes.position.needsUpdate = true;
      mesh.geometry.attributes.uv.needsUpdate = true;
      if (!mesh.userData.normalsReady || mesh.userData.n !== n) {
        mesh.geometry.computeVertexNormals();
        mesh.userData.normalsReady = true;
      } else {
        mesh.geometry.attributes.normal.needsUpdate = true;
      }
      mesh.geometry.computeBoundingSphere();
    }

    function writeProfile(mesh, samples, lat, halfW, y0, y1) {
      const n = samples.length;
      ensureRibbon(mesh, n, 4);
      const pos = mesh.geometry.attributes.position.array;
      const uv = mesh.geometry.attributes.uv.array;
      for (let i = 0; i < n; i++) {
        const sample = samples[i];
        const broken = sharpJoin(samples, i);
        const centerLat = RM.clampLat(sample, lat);
        const inner = broken ? { x: sample.x, z: sample.z } : RM.offsetPoint(sample, centerLat - halfW, false);
        const outer = broken ? { x: sample.x, z: sample.z } : RM.offsetPoint(sample, centerLat + halfW, false);
        const o = i * 12;
        pos[o] = inner.x; pos[o + 1] = y0; pos[o + 2] = inner.z;
        pos[o + 3] = outer.x; pos[o + 4] = y0; pos[o + 5] = outer.z;
        pos[o + 6] = outer.x; pos[o + 7] = y1; pos[o + 8] = outer.z;
        pos[o + 9] = inner.x; pos[o + 10] = y1; pos[o + 11] = inner.z;
        const v = (sample.s || 0) / 4;
        for (let k = 0; k < 4; k++) {
          uv[i * 8 + k * 2] = k / 3;
          uv[i * 8 + k * 2 + 1] = v;
        }
      }
      mesh.geometry.attributes.position.needsUpdate = true;
      mesh.geometry.attributes.uv.needsUpdate = true;
      if (!mesh.userData.normalsReady || mesh.userData.n !== n) {
        mesh.geometry.computeVertexNormals();
        mesh.userData.normalsReady = true;
      } else {
        mesh.geometry.attributes.normal.needsUpdate = true;
      }
      mesh.geometry.computeBoundingSphere();
    }

    function clearRouteDetails() {
      while (detailRoot.children.length) {
        const child = detailRoot.children.pop();
        if (child.geometry && child.userData.ownGeometry) child.geometry.dispose();
      }
    }

    function addRoadDetails(samples) {
      clearRouteDetails();
      if (!SHOW_ROUTE_MARKINGS) return;
      const details = RM.routeDetails(samples);
      for (const detail of details) {
        const sample = detail.sample;
        const heading = sample.hd || 0;
        const stop = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.035, 0.16), detailMaterials.stop);
        stop.position.set(sample.x, 0.045, sample.z);
        stop.rotation.y = -heading;
        stop.userData.ownGeometry = true;
        detailRoot.add(stop);
        if (detail.crosswalk) {
          for (let i = -2; i <= 2; i++) {
            const stripe = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.032, 0.32), detailMaterials.crosswalk);
            stripe.position.set(sample.x + Math.cos(heading) * i * 0.7, 0.048, sample.z + Math.sin(heading) * i * 0.7);
            stripe.rotation.y = -heading;
            stripe.userData.ownGeometry = true;
            detailRoot.add(stripe);
          }
        }
        const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.55, 3), detailMaterials.arrow);
        arrow.rotation.set(-Math.PI / 2, 0, heading + (detail.turn > 0 ? Math.PI / 2 : -Math.PI / 2));
        arrow.position.set(sample.x, 0.052, sample.z - 3.5);
        arrow.userData.ownGeometry = true;
        detailRoot.add(arrow);
        const signPoint = RM.offsetPoint(sample, 8.6);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.065, 2.8, 8), detailMaterials.stop);
        post.position.set(signPoint.x, 1.4, signPoint.z);
        post.userData.ownGeometry = true;
        detailRoot.add(post);
        const sign = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.72, 0.08), detailMaterials.arrow);
        sign.position.set(signPoint.x, 2.55, signPoint.z);
        sign.rotation.y = -heading;
        sign.userData.ownGeometry = true;
        detailRoot.add(sign);
      }
    }

    const dummy = new THREE.Object3D();
    const sceneryRoot = new THREE.Group();
    world.add(sceneryRoot);
    let pineAsset = null;
    let builtRoute = undefined;
    let worldReady = false;
    let sceneryS = -999;
    let ribbonS = -999;
    let ribbonHead = 999;
    let sceneryMeshes = [];

    function idleScenery() {
      if (idleScenery.cache) return idleScenery.cache;
      const items = [];
      const push = (kind, s, side, lat, radius, scale) => {
        items.push({
          id: kind + ":" + s + ":" + side,
          kind, s, side, lat, radius, scale, yaw: (s * 0.17 + side) % (Math.PI * 2),
          heading: 0, east: lat, north: s, idle: true,
        });
      };
      for (let s = 16; s <= 320; s += 16) {
        push("tree", s, -1, -RM.TREE_LAT, 2.55, 1);
        push("tree", s, 1, RM.TREE_LAT, 2.55, 1);
        push("bush", s, -1, -11.3, 0.95, 1);
        push("bush", s, 1, 11.3, 0.95, 1);
      }
      for (let s = 28; s <= 320; s += 28) {
        push("lamp", s, -1, -10.15, 0.38, 1);
        push("lamp", s, 1, 10.15, 0.38, 1);
      }
      for (let s = 36; s <= 320; s += 36) {
        push("building", s, -1, -32, 8.55, 1);
        push("building", s, 1, 32, 8.55, 1);
      }
      idleScenery.cache = items;
      return items;
    }

    function clearSceneryMeshes() {
      for (const mesh of sceneryMeshes) {
        sceneryRoot.remove(mesh);
        if (mesh.geometry && mesh.userData.ownGeo) mesh.geometry.dispose();
      }
      sceneryMeshes = [];
    }

    function addInstances(geo, mat, items, y, extraYaw, chunkSize) {
      if (!items.length) return;
      const chunks = new Map();
      for (const item of items) {
        const key = chunkSize ? Math.floor((item.s || 0) / chunkSize) : 0;
        if (!chunks.has(key)) chunks.set(key, []);
        chunks.get(key).push(item);
      }
      for (const group of chunks.values()) {
        const mesh = new THREE.InstancedMesh(geo, mat, group.length);
        mesh.castShadow = itemKindCanCastShadow(items) && items.length < 80;
        mesh.receiveShadow = false;
        mesh.frustumCulled = true;
        for (let i = 0; i < group.length; i++) {
          const item = group[i];
          dummy.position.set(item.east, y, -item.north);
          dummy.rotation.set(0, -(item.heading || 0) * RAD + (extraYaw ? item.yaw || 0 : 0), 0);
          dummy.scale.setScalar(item.scale || 1);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        sceneryRoot.add(mesh);
        sceneryMeshes.push(mesh);
      }
    }

    function itemKindCanCastShadow(items) {
      return items.length > 0 && items[0].kind === "tree";
    }

    function rebuildScenery(route, carS) {
      clearSceneryMeshes();
      sceneryS = carS || 0;
      const raw = route ? RM.buildScenery(route) : idleScenery();
      const items = route
        ? raw.filter((item) => item.s >= sceneryS - 48 && item.s <= sceneryS + 340)
        : raw;
      const trees = items.filter((item) => item.kind === "tree");
      const bushes = items.filter((item) => item.kind === "bush");
      const lamps = items.filter((item) => item.kind === "lamp");
      const buildings = items.filter((item) => item.kind === "building");
      const lodS = route ? sceneryS : 0;
      const nearTrees = trees.filter((item) => item.s <= lodS + 96);
      const farTrees = trees.filter((item) => item.s > lodS + 96);
      if (pineAsset) addInstances(pineAsset.geo, pineAsset.mat, nearTrees, 0, true, 48);
      const coneTrees = pineAsset ? farTrees : trees;
      if (coneTrees.length) {
        const trunkGeo = new THREE.CylinderGeometry(0.14, 0.22, 1.6, 6);
        trunkGeo.translate(0, 0.8, 0);
        addInstances(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x5d4230 }), coneTrees, 0, true);
        sceneryMeshes[sceneryMeshes.length - 1].userData.ownGeo = true;
        [[2.0, 2.6, 0x3e7a3c], [1.55, 4.1, 0x4c8a44], [1.05, 5.5, 0x356e35]].forEach((spec) => {
          const cone = new THREE.ConeGeometry(spec[0], 3.0, 8);
          cone.translate(0, spec[1], 0);
          addInstances(cone, new THREE.MeshStandardMaterial({ color: spec[2] }), coneTrees, 0, true);
          sceneryMeshes[sceneryMeshes.length - 1].userData.ownGeo = true;
        });
      }
      if (bushes.length) {
        const bushGeo = new THREE.SphereGeometry(0.85, 8, 6);
        bushGeo.scale(1, 0.72, 1);
        addInstances(bushGeo, new THREE.MeshStandardMaterial({ color: 0x3f7a38, roughness: 0.95 }), bushes, 0.55, true);
        sceneryMeshes[sceneryMeshes.length - 1].userData.ownGeo = true;
      }
      if (lamps.length) {
        const lampGeo = new THREE.CylinderGeometry(0.07, 0.11, 7.2, 6);
        lampGeo.translate(0, 3.6, 0);
        addInstances(lampGeo, new THREE.MeshStandardMaterial({ color: 0x5d666e, metalness: 0.6, roughness: 0.45 }), lamps, 0, false);
        sceneryMeshes[sceneryMeshes.length - 1].userData.ownGeo = true;
      }
      const bldgGeo = new THREE.BoxGeometry(12, 16, 12);
      const bldgMesh = buildings.length ? new THREE.InstancedMesh(bldgGeo, buildingMat, buildings.length) : null;
      if (bldgMesh) {
        bldgMesh.userData.ownGeo = true;
        bldgMesh.castShadow = false;
        bldgMesh.receiveShadow = true;
        const colors = [0xc9bda9, 0xaebfca, 0xd3c4ae, 0x9fb4c2];
        for (let i = 0; i < buildings.length; i++) {
          const item = buildings[i];
          dummy.position.set(item.east, 8, -item.north);
          dummy.rotation.set(0, -(item.heading || 0) * RAD, 0);
          dummy.scale.setScalar(item.scale || 1);
          dummy.updateMatrix();
          bldgMesh.setMatrixAt(i, dummy.matrix);
          bldgMesh.setColorAt(i, new THREE.Color(colors[i % 4]));
        }
        bldgMesh.instanceMatrix.needsUpdate = true;
        if (bldgMesh.instanceColor) bldgMesh.instanceColor.needsUpdate = true;
        bldgMesh.computeBoundingSphere();
        sceneryRoot.add(bldgMesh);
        sceneryMeshes.push(bldgMesh);
      }
    }

    function writeRouteRibbons(samples) {
      writeRibbon(roadMesh, samples, -5.5, 5.5, 0.01);
      if (SHOW_ROUTE_MARKINGS) writeRibbon(laneMesh, samples, -5.5, 5.5, 0.028, "lane");
      writeRibbon(walkL, samples, -9.2, -5.7, 0.08);
      writeRibbon(walkR, samples, 5.7, 9.2, 0.08);
      writeRibbon(grassL, samples, -22, -9.3, -0.02);
      writeRibbon(grassR, samples, 9.3, 22, -0.02);
      writeProfile(railL, samples, -RM.RAIL_LAT, 0.06, 0.62, 0.94);
      writeProfile(railR, samples, RM.RAIL_LAT, 0.06, 0.62, 0.94);
      writeProfile(railL2, samples, -RM.RAIL_LAT, 0.045, 0.34, 0.5);
      writeProfile(railR2, samples, RM.RAIL_LAT, 0.045, 0.34, 0.5);
      writeProfile(curbL, samples, -RM.CURB_LAT, 0.21, 0.02, 0.24);
      writeProfile(curbR, samples, RM.CURB_LAT, 0.21, 0.02, 0.24);
      addRoadDetails(samples);
    }

    function applyWorldPose(route, carS, carHead) {
      if (!route) {
        world.matrix.identity();
        world.matrixWorldNeedsUpdate = true;
        return;
      }
      const pose = RM.carWorldPose(route, carS, carHead);
      const H = carHead * RAD;
      const c = Math.cos(H), sn = Math.sin(H);
      const e = pose.east, n = pose.north;
      const tx = -(e * c - n * sn);
      const tz = e * sn + n * c;
      world.matrix.set(
        c, 0, sn, tx,
        0, 1, 0, 0,
        -sn, 0, c, tz,
        0, 0, 0, 1
      );
      world.matrixWorldNeedsUpdate = true;
    }

    function rebuildRibbons(route, carS) {
      const samples = route ? RM.worldSamples(route, carS - 36, carS + 320) : RM.straightSamples();
      writeRouteRibbons(samples);
      ribbonS = carS || 0;
    }

    function rebuildWorld(route, carS, carHead) {
      rebuildRibbons(route, carS || 0);
      rebuildScenery(route, carS || 0);
      builtRoute = route;
      ribbonHead = carHead || 0;
      worldReady = true;
    }

    async function loadModel(name) {
      const buf = await (await fetch("models/" + name + ".bin?v=vehiclefix")).arrayBuffer();
      const dv = new DataView(buf);
      const hlen = dv.getUint32(0, true);
      const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hlen)));
      let off = 4 + hlen;
      const qpos = new Uint16Array(buf.slice(off, off + head.nv * 3 * 2)); off += head.nv * 3 * 2;
      const qnor = new Int8Array(buf, off, head.nv * 3); off += head.nv * 3;
      const quv = new Uint16Array(buf.slice(off, off + head.nv * 2 * 2)); off += head.nv * 2 * 2;
      const idx = new Uint32Array(buf.slice(off, off + head.ni * 4));
      const pos = new Float32Array(head.nv * 3), nor = new Float32Array(head.nv * 3), uv = new Float32Array(head.nv * 2);
      for (let i = 0; i < head.nv * 3; i++) { const a = i % 3; pos[i] = head.mn[a] + qpos[i] / 65535 * (head.mx[a] - head.mn[a]); nor[i] = qnor[i] / 127; }
      for (let i = 0; i < head.nv * 2; i++) uv[i] = quv[i] / 65535;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      const tex = new THREE.TextureLoader().load("models/" + name + ".jpg");
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.flipY = false;
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 }));
      mesh.castShadow = true;
      return { mesh, height: head.mx[1] - head.mn[1], length: head.mx[2] - head.mn[2], width: head.mx[0] - head.mn[0], minY: head.mn[1] };
    }

    const truck = new THREE.Group();
    scene.add(truck);
    const shadowCanvas = document.createElement("canvas");
    shadowCanvas.width = shadowCanvas.height = 128;
    const shadowContext = shadowCanvas.getContext("2d");
    const shadowGradient = shadowContext.createRadialGradient(64, 64, 8, 64, 64, 62);
    shadowGradient.addColorStop(0, "rgba(5,10,12,.55)");
    shadowGradient.addColorStop(0.55, "rgba(5,10,12,.25)");
    shadowGradient.addColorStop(1, "rgba(5,10,12,0)");
    shadowContext.fillStyle = shadowGradient;
    shadowContext.fillRect(0, 0, 128, 128);
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 9.2),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowCanvas), transparent: true, depthWrite: false })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.018;
    contactShadow.renderOrder = 1;
    truck.add(contactShadow);
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.19, 0.27, 12), new THREE.MeshStandardMaterial({ color: 0xff8a1e, emissive: 0xd96a00, emissiveIntensity: 0.8 }));
    beacon.position.set(0, 2.7, -1.6);
    truck.add(beacon);

    const lampMat = new THREE.MeshStandardMaterial({ color: 0xffe7b0, emissive: 0xffb84d, emissiveIntensity: 1.8 });
    const brakeMat = new THREE.MeshStandardMaterial({ color: 0xff3028, emissive: 0x991b15, emissiveIntensity: 0.9 });
    [-1.05, 1.05].forEach((x) => {
      const headlamp = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), lampMat);
      headlamp.position.set(x, 1.0, -3.9);
      truck.add(headlamp);
      const brake = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), brakeMat);
      brake.position.set(x, 1.0, 3.9);
      truck.add(brake);
    });

    loadModel("tanker").then(({ mesh, length, width, minY }) => {
      const scale = 8.1 / Math.max(length, 0.2);
      mesh.scale.setScalar(scale);
      mesh.rotation.y = Math.PI;
      mesh.position.set(0, -minY * scale, 0.2);
      if (mesh.material) {
        mesh.material.roughness = 0.62;
        mesh.material.metalness = 0.16;
        mesh.material.envMapIntensity = 0.8;
      }
      truck.add(mesh);
      loadMask.remove();
    }).catch((e) => { window.__rvErr = "tanker " + e.message; loadMask.remove(); });

    loadModel("pine").then(({ mesh, height, minY }) => {
      const k = 7.2 / Math.max(height, 0.2);
      const geo = mesh.geometry.clone();
      geo.scale(k, k, k);
      geo.translate(0, -minY * k, 0);
      pineAsset = { geo, mat: mesh.material };
      worldReady = false;
    }).catch(() => {});

    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      envScene.add(new THREE.Mesh(skyGeo, skyMat.clone()));
      scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    } catch (e) {}

    let camMode = "前视";
    let freeOrbit = false;
    let orbitYaw = 0;
    let orbitPitch = 0.18;
    let orbitDistance = 18;
    let orbitDragging = false;
    let orbitPointerX = 0;
    let orbitPointerY = 0;
    const activateViewButton = (mode) => {
      document.querySelectorAll("#views button").forEach((button) => button.classList.toggle("on", button.dataset.v === mode));
    };
    window.__setCamMode = (m) => {
      camMode = m;
      freeOrbit = m === "自由";
      if (freeOrbit) {
        orbitYaw = 0;
        orbitPitch = 0.18;
        orbitDistance = 18;
      }
    };
    const camDefs = {
      "前视": [new THREE.Vector3(0, 4.8, 15.5), new THREE.Vector3(0, 1.3, -18)],
      "后视": [new THREE.Vector3(0, 4.4, -12.5), new THREE.Vector3(0, 1.2, 10)],
      "左视": [new THREE.Vector3(-11, 6.4, 12), new THREE.Vector3(0, 1.2, -12)],
      "右视": [new THREE.Vector3(11, 6.4, 12), new THREE.Vector3(0, 1.2, -12)],
    };
    const camPos = camDefs["前视"][0].clone();
    const camTarget = camDefs["前视"][1].clone();
    let lastT = performance.now();

    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", (event) => {
      orbitDragging = true;
      orbitPointerX = event.clientX;
      orbitPointerY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
      freeOrbit = true;
      camMode = "自由";
      activateViewButton("自由");
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!orbitDragging) return;
      const dx = event.clientX - orbitPointerX;
      const dy = event.clientY - orbitPointerY;
      orbitPointerX = event.clientX;
      orbitPointerY = event.clientY;
      orbitYaw += dx * 0.008;
      orbitPitch = Math.max(-0.28, Math.min(0.95, orbitPitch + dy * 0.006));
    });
    const endOrbitDrag = (event) => {
      orbitDragging = false;
      if (event && canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };
    canvas.addEventListener("pointerup", endOrbitDrag);
    canvas.addEventListener("pointercancel", endOrbitDrag);
    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      freeOrbit = true;
      camMode = "自由";
      activateViewButton("自由");
      orbitDistance = Math.max(9, Math.min(34, orbitDistance * Math.exp(event.deltaY * 0.001)));
    }, { passive: false });

    function resize() {
      const w = host.clientWidth, h = host.clientHeight;
      if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) {
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }
    }

    let lastCrossS = -999, lastCrossHead = 999;
    function updateCross(route, carS, carHead) {
      if (!SHOW_ROUTE_MARKINGS) {
        crossMesh.visible = false;
        return;
      }
      if (!route) {
        crossMesh.visible = false;
        return;
      }
      if (Math.abs(carS - lastCrossS) < 1.5 && Math.abs(RM.wrap180(carHead - lastCrossHead)) < 1.2) return;
      lastCrossS = carS;
      lastCrossHead = carHead;
      const samples = RM.sampleRoute(route, carS, carHead);
      const marks = RM.turnMarks(samples);
      if (!marks.length) {
        crossMesh.visible = false;
        return;
      }
      const mark = marks[0].sample;
      const cross = [];
      for (let i = 0; i < samples.length; i++) {
        const lat = -18 + (36 * i) / (samples.length - 1);
        cross.push({
          s: mark.s,
          x: mark.x + Math.sin(mark.hd) * lat,
          z: mark.z - Math.cos(mark.hd) * lat,
          hd: mark.hd + Math.PI / 2,
          kappa: 0,
        });
      }
      writeRibbon(crossMesh, cross, -5.5, 5.5, 0.015);
      crossMesh.visible = true;
    }

    function animate(now) {
      requestAnimationFrame(animate);
      try {
      const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
      resize();
      const route = window.__navRoute;
      const carS = window.__navS || 0;
      const carHead = window.__navHead || 0;
      if (!worldReady || route !== builtRoute) rebuildWorld(route, carS, carHead);
      else {
        if (route && (Math.abs(carS - ribbonS) > 2 || Math.abs(RM.wrap180(carHead - ribbonHead)) > 1.4)) {
          rebuildRibbons(route, carS);
          ribbonHead = carHead;
        }
        if (route && Math.abs(carS - sceneryS) > 28) rebuildScenery(route, carS);
      }
      applyWorldPose(route, carS, carHead);
      updateCross(route, carS, carHead);

      const v = Math.max(window.__navSpeed || 0, 0);
      beacon.material.emissiveIntensity = 0.35 + 0.85 * Math.abs(Math.sin(now * 0.007));
      let desiredPos, desiredTarget;
      if (freeOrbit) {
        const horizontal = orbitDistance * Math.cos(orbitPitch);
        desiredPos = new THREE.Vector3(
          Math.sin(orbitYaw) * horizontal,
          1.35 + Math.sin(orbitPitch) * orbitDistance,
          Math.cos(orbitYaw) * horizontal,
        );
        desiredTarget = new THREE.Vector3(0, 1.25, 0);
      } else {
        const def = camDefs[camMode] || camDefs["前视"];
        if (camMode === "前视") {
          const curve = route ? Math.min(1, Math.abs(RM.curvatureAt(route, carS)) * 12) : 0;
          const lookAhead = 18 + Math.min(8, v * 0.35);
          desiredPos = new THREE.Vector3(0, 4.8 + curve * 0.8, 15.5 + Math.min(4, v * 0.12));
          desiredTarget = new THREE.Vector3(0, 1.3 + curve * 0.25, -lookAhead);
        } else {
          desiredPos = def[0];
          desiredTarget = def[1];
        }
      }
      camPos.lerp(desiredPos, 0.08);
      camTarget.lerp(desiredTarget, 0.08);
      camera.position.copy(camPos);
      camera.lookAt(camTarget);
      renderer.render(scene, camera);
      } catch (e) {
        window.__rvErr = String(e && e.stack || e);
        document.title = "RVERR " + (e && e.message || e);
      }
    }
    requestAnimationFrame(animate);
    window.__debugDrive = (kind, atS) => {
      const route = RM.makeTestRoute(kind || "straight");
      const s = Math.max(0, Math.min(route.total, atS || 0));
      const head = RM.headingAt(route, s);
      window.__navRoute = route;
      window.__navS = s;
      window.__navHead = head;
      window.__navSpeed = 8;
      window.__routeAhead = null;
      return { total: route.total, s, scenery: RM.buildScenery(route).length };
    };
  }
})();
