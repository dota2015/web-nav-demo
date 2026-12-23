import "../shared/road-math.js";

const { headingAt, sampleRoute, ribbonWidth, wrap180 } = globalThis.RoadMath;
const o = [116.397428, 39.90923];
const north = [o[0], o[1] + 100 / 111320];
const west = [north[0] - 100 / (111320 * Math.cos(o[1] * Math.PI / 180)), north[1]];
const pts = [o, north, west];
const cum = [0];
const meters = (a, b) => {
  const RAD = Math.PI / 180;
  const x = (b[0] - a[0]) * RAD * 6378137 * Math.cos(a[1] * RAD);
  const y = (b[1] - a[1]) * RAD * 6378137;
  return Math.hypot(x, y);
};
cum.push(meters(pts[0], pts[1]));
cum.push(cum[1] + meters(pts[1], pts[2]));
const route = { pts, cum, total: cum[2] };

const hBefore = headingAt(route, 99.2);
const hAfter = headingAt(route, 100.8);
const jump = Math.abs(wrap180(hAfter - hBefore));
if (jump > 35) {
  console.error("heading still jumps at vertex", hBefore, hAfter, jump);
  process.exit(1);
}

const samples = sampleRoute(route, 70, headingAt(route, 70));
const width = ribbonWidth(samples, -5.5, 5.5);
if (width.maxW - width.minW > 0.05 || Math.abs(width.minW - 11) > 0.05) {
  console.error("ribbon width not preserved", width);
  process.exit(1);
}

let maxStep = 0;
for (let i = 1; i < samples.length; i++) {
  maxStep = Math.max(maxStep, Math.abs(wrap180((samples[i].hd - samples[i - 1].hd) * 180 / Math.PI)));
}
if (maxStep > 50) {
  console.error("sample heading step too large", maxStep);
  process.exit(1);
}
const behind = sampleRoute(route, 0, headingAt(route, 0));
const collapsed = behind.filter((sample) => sample.d < -4).every((sample, idx, arr) => idx === 0 || Math.hypot(sample.x - arr[idx - 1].x, sample.z - arr[idx - 1].z) > 1);
if (!collapsed) {
  console.error("samples behind route start collapsed onto one point");
  process.exit(1);
}
console.log("road ok", { jump, width, maxStep });
