import "../shared/nav-logic.js";

const L = globalThis.NavLogic;
const fail = (msg, extra) => {
  console.error(msg, extra ?? "");
  process.exit(1);
};

if (L.rerouteBackoffMs(1) !== 5000) fail("first backoff", L.rerouteBackoffMs(1));
if (L.rerouteBackoffMs(2) !== 10000) fail("second backoff", L.rerouteBackoffMs(2));
if (L.rerouteBackoffMs(3) !== 20000) fail("third backoff", L.rerouteBackoffMs(3));
if (L.rerouteBackoffMs(4) !== 30000) fail("cap backoff", L.rerouteBackoffMs(4));
if (L.rerouteBackoffMs(9) !== 30000) fail("cap stays", L.rerouteBackoffMs(9));

let state = { fails: 0, nextAt: 0, lastSayAt: 0 };
if (!L.canAttemptReroute(1000, state)) fail("fresh state should allow reroute");
state = L.noteRerouteFailure(1000, state);
if (state.fails !== 1 || state.nextAt !== 6000) fail("failure arms 5s cooldown", state);
if (L.canAttemptReroute(5999, state)) fail("cooldown should block retry");
if (!L.canAttemptReroute(6000, state)) fail("cooldown should expire");
state = L.noteRerouteFailure(6000, state);
if (state.nextAt !== 16000) fail("second failure waits 10s", state);
state = L.noteRerouteSuccess(state);
if (state.fails !== 0 || state.nextAt !== 0) fail("success clears backoff", state);

if (!L.shouldAnnounceReroute(20000, 0)) fail("first reroute announce");
if (L.shouldAnnounceReroute(20000, 10000)) fail("reroute announce should throttle");
if (!L.shouldAnnounceReroute(26000, 10000)) fail("reroute announce after gap");

const preview = L.evaluateOffRoute({ dist: 80, joined: false, offCount: 0 });
if (preview.reroute || preview.joined || preview.offCount) fail("unjoined preview must not reroute", preview);
const join = L.evaluateOffRoute({ dist: 10, joined: false, offCount: 2 });
if (!join.joined || !join.onRoute || join.offCount) fail("snap joins route", join);
let off = L.evaluateOffRoute({ dist: 80, joined: true, offCount: 0 });
off = L.evaluateOffRoute({ dist: 80, joined: true, offCount: off.offCount });
off = L.evaluateOffRoute({ dist: 80, joined: true, offCount: off.offCount });
if (!off.reroute || off.offCount !== 3) fail("joined off-route reroutes after 3 hits", off);
const sim = L.evaluateOffRoute({ dist: 80, joined: true, offCount: 2, sim: true });
if (sim.reroute) fail("sim playback ignores gps off-route", sim);

const hold = L.mergeRouteProgress(120, 108);
if (!hold.held || hold.s !== 120) fail("small gps lag must not reverse", hold);
const fwd = L.mergeRouteProgress(120, 126);
if (fwd.held || fwd.s !== 126) fail("forward gps updates progress", fwd);
const reverse = L.mergeRouteProgress(120, 70);
if (reverse.held || reverse.s !== 70) fail("large reverse relocates", reverse);

console.log("nav logic ok");
