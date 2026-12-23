(function (root) {
  const BACKOFF_MS = [5000, 10000, 20000, 30000];
  const SNAP_M = 35;
  const HOLD_BACK_M = 18;
  const RELOCATE_BACK_M = 42;
  const REROUTE_SAY_GAP_MS = 15000;

  function rerouteBackoffMs(failCount) {
    if (!failCount || failCount < 1) return 0;
    return BACKOFF_MS[Math.min(failCount, BACKOFF_MS.length) - 1];
  }

  function canAttemptReroute(now, state) {
    return now >= ((state && state.nextAt) || 0);
  }

  function noteRerouteFailure(now, state) {
    const fails = ((state && state.fails) || 0) + 1;
    return {
      fails,
      nextAt: now + rerouteBackoffMs(fails),
      lastSayAt: (state && state.lastSayAt) || 0,
    };
  }

  function noteRerouteSuccess(state) {
    return { fails: 0, nextAt: 0, lastSayAt: (state && state.lastSayAt) || 0 };
  }

  function shouldAnnounceReroute(now, lastSayAt, minGapMs) {
    const gap = minGapMs == null ? REROUTE_SAY_GAP_MS : minGapMs;
    return !lastSayAt || now - lastSayAt >= gap;
  }

  function evaluateOffRoute(opts) {
    const snap = opts.snapLimit == null ? SNAP_M : opts.snapLimit;
    if (opts.sim) return { joined: !!opts.joined, offCount: 0, reroute: false, onRoute: true };
    const onRoute = opts.dist < snap;
    if (onRoute) return { joined: true, offCount: 0, reroute: false, onRoute: true };
    if (!opts.joined) return { joined: false, offCount: 0, reroute: false, onRoute: false };
    const offCount = (opts.offCount || 0) + 1;
    return { joined: true, offCount, reroute: offCount >= 3, onRoute: false };
  }

  function mergeRouteProgress(currentS, gpsS, options) {
    const holdBackM = (options && options.holdBackM) || HOLD_BACK_M;
    const relocateBackM = (options && options.relocateBackM) || RELOCATE_BACK_M;
    if (!(gpsS < currentS)) return { s: gpsS, held: false };
    const back = currentS - gpsS;
    if (back <= holdBackM) return { s: currentS, held: true };
    if (back >= relocateBackM && options && options.allowRelocate) return { s: gpsS, held: false };
    if (back >= relocateBackM) return { s: gpsS, held: false };
    return { s: currentS, held: true };
  }

  root.NavLogic = {
    SNAP_M,
    HOLD_BACK_M,
    RELOCATE_BACK_M,
    REROUTE_SAY_GAP_MS,
    rerouteBackoffMs,
    canAttemptReroute,
    noteRerouteFailure,
    noteRerouteSuccess,
    shouldAnnounceReroute,
    evaluateOffRoute,
    mergeRouteProgress,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
