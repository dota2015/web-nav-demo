import "../shared/road-math.js";

const RM = globalThis.RoadMath;
const fail = (msg, extra) => {
  console.error(msg, extra ?? "");
  process.exit(1);
};

const kinds = ["straight", "scurve", "right90", "left90", "uturn"];
const lanes = RM.laneLayout();
if (lanes.lanes.length !== 2 || lanes.laneWidth < 2.7 || lanes.laneWidth > 3.6) fail("invalid lane layout", lanes);

function worldSamples(route) {
  const samples = [];
  for (let s = 0; s <= route.total; s += 2) {
    const p = RM.pointAt(route, s);
    const origin = route.origin || route.pts[0];
    const en = RM.xy(p, origin);
    const h = RM.headingAt(route, s);
    samples.push({
      s,
      x: en[0],
      z: -en[1],
      hd: h * Math.PI / 180,
      kappa: RM.curvatureAt(route, s),
    });
  }
  return samples;
}

for (const kind of kinds) {
  const route = RM.makeTestRoute(kind);
  const samples = worldSamples(route);
  if (samples.length < 20) fail(kind + " too few samples", samples.length);

  if (RM.ribbonFolded(samples, -RM.ROAD_HALF, RM.ROAD_HALF)) fail(kind + " road ribbon folded");
  if (!Array.isArray(RM.routeDetails(samples))) fail(kind + " route details missing");
  const railLine = (lat) => samples.map((sample) => RM.offsetPoint(sample, RM.clampLat(sample, lat), false));
  if (RM.polylineSelfIntersects(railLine(-RM.RAIL_LAT))) fail(kind + " left rail folded");
  if (RM.polylineSelfIntersects(railLine(RM.RAIL_LAT))) fail(kind + " right rail folded");
  if (RM.ribbonFolded(samples, -RM.RAIL_LAT - 0.08, -RM.RAIL_LAT + 0.08) && kind === "straight") fail(kind + " left rail ribbon folded");
  if (RM.ribbonFolded(samples, -RM.WALK_OUTER, -RM.WALK_INNER)) fail(kind + " left walk folded");
  if (RM.ribbonFolded(samples, RM.WALK_INNER, RM.WALK_OUTER)) fail(kind + " right walk folded");

  const left = samples.map((sample) => RM.offsetPoint(sample, -RM.RAIL_LAT));
  const right = samples.map((sample) => RM.offsetPoint(sample, RM.RAIL_LAT));
  if (RM.polylineSelfIntersects(left) || RM.polylineSelfIntersects(right)) fail(kind + " rail self-intersects");

  const lanes = RM.lanePoints(samples);
  for (const pt of lanes) {
    if (!RM.pointInsideRoad(pt, samples, RM.ROAD_HALF)) fail(kind + " lane point left asphalt", pt);
    const dist = RM.minDistToRoute(pt.x, -pt.z, route);
    if (dist > RM.ROAD_HALF - 0.05) fail(kind + " lane point outside road width", { dist, pt });
  }

  const scenery = RM.buildScenery(route);
  if (!scenery.length) fail(kind + " produced no scenery");
  for (const item of scenery) {
    const dist = RM.minDistToRoute(item.east, item.north, route);
    const need = RM.requiredClearance(item.radius, false);
    if (dist + 1e-6 < need) fail(kind + " scenery clips route", { item, dist, need });
    if (dist < item.radius) fail(kind + " scenery intersects centerline", { item, dist });
  }
  for (let i = 0; i < scenery.length; i++) {
    for (let j = i + 1; j < scenery.length; j++) {
      const a = scenery[i], b = scenery[j];
      const gap = Math.hypot(a.east - b.east, a.north - b.north);
      if (gap < a.radius + b.radius + 0.2) fail(kind + " scenery overlap", { a: a.id, b: b.id, gap });
    }
  }

  const trees = scenery.filter((item) => item.kind === "tree");
  if (!trees.length) fail(kind + " has no trees after clearance");
  const tree = trees[Math.min(2, trees.length - 1)];
  const sStart = Math.max(0, tree.s - 30);
  let prev = RM.sceneryPose(tree, route, sStart, RM.headingAt(route, sStart));
  const world0 = { east: tree.east, north: tree.north };
  for (let step = 1; step <= 24; step++) {
    const s = sStart + step * 1.0;
    const pose = RM.sceneryPose(tree, route, s, RM.headingAt(route, s));
    const jump = Math.hypot(pose.x - prev.x, pose.z - prev.z);
    if (jump > 2.4) fail(kind + " tree jumped between frames", { id: tree.id, s, jump, prev, pose });
    if (tree.east !== world0.east || tree.north !== world0.north) fail(kind + " tree world pose mutated", tree);
    prev = pose;
  }

  const again = RM.buildScenery(route);
  if (again !== scenery) fail(kind + " scenery rebuilt instead of cached");
  if (again.map((item) => item.id).join() !== scenery.map((item) => item.id).join()) fail(kind + " scenery ids changed");
}

const sharp = RM.makeTestRoute("right90");
const view = RM.sampleRoute(sharp, 70, RM.headingAt(sharp, 70));
if (RM.ribbonFolded(view, -5.5, 5.5)) fail("view ribbon folded on 90 deg");
const width = RM.ribbonWidth(view, -5.5, 5.5);
if (width.minW < 8) fail("road pinched too far", width);

console.log("road geometry ok", kinds.join(","));
