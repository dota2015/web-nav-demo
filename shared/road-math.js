(function (root) {
  const RAD = Math.PI / 180;
  const ROAD_HALF = 5.5;
  const WALK_INNER = 5.7;
  const WALK_OUTER = 9.2;
  const WALK_WIDTH = WALK_OUTER - WALK_INNER;
  const RAIL_LAT = 6.35;
  const CURB_LAT = 5.85;
  const LANE_LAT = 1.7;
  const EDGE_LAT = 5.05;
  const TREE_LAT = 13.8;
  const BUSH_LAT = 11.3;
  const LAMP_LAT = 10.15;
  const BUILDING_LAT = 32;
  const TREE_RADIUS = 2.55;
  const BUSH_RADIUS = 0.95;
  const LAMP_RADIUS = 0.38;
  const BUILDING_RADIUS = 8.55;
  const SAFE_MARGIN = 0.55;
  const FILLET_RADIUS = 18;
  const SAMPLE_STEP = 2;
  const VIEW_BACK = 36;
  const VIEW_AHEAD = 320;

  const xy = (p, o) => [(p[0] - o[0]) * RAD * 6378137 * Math.cos(o[1] * RAD), (p[1] - o[1]) * RAD * 6378137];
  const fromXy = (east, north, o) => [
    o[0] + east / (RAD * 6378137 * Math.cos(o[1] * RAD)),
    o[1] + north / (RAD * 6378137),
  ];
  const bearing = (a, b) => {
    const d = xy(b, a);
    return (Math.atan2(d[0], d[1]) / RAD + 360) % 360;
  };
  const wrap180 = (deg) => {
    let x = deg;
    while (x > 180) x -= 360;
    while (x < -180) x += 360;
    return x;
  };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const hypot2 = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
  const hash01 = (n) => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  function metersBetween(a, b) {
    return Math.hypot(...xy(b, a));
  }

  function rebuildCum(pts) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + metersBetween(pts[i - 1], pts[i]));
    return cum;
  }

  function simplifyPolyline(points) {
    if (points.length < 3) return points.map((p) => p.slice());
    const cleaned = [points[0].slice()];
    for (let i = 1; i < points.length; i++) {
      const prev = cleaned[cleaned.length - 1];
      if (hypot2(prev[0], prev[1], points[i][0], points[i][1]) >= 0.6) cleaned.push(points[i].slice());
    }
    if (cleaned.length < 3) return cleaned;
    const out = [cleaned[0]];
    for (let i = 1; i < cleaned.length - 1; i++) {
      const prev = out[out.length - 1], curr = cleaned[i], next = cleaned[i + 1];
      const v1x = curr[0] - prev[0], v1y = curr[1] - prev[1];
      const v2x = next[0] - curr[0], v2y = next[1] - curr[1];
      const len1 = Math.hypot(v1x, v1y), len2 = Math.hypot(v2x, v2y);
      if (len1 < 0.4 || len2 < 0.4) continue;
      const cross = (v1x / len1) * (v2y / len2) - (v1y / len1) * (v2x / len2);
      const dot = clamp((v1x / len1) * (v2x / len2) + (v1y / len1) * (v2y / len2), -1, 1);
      const turn = Math.abs(Math.atan2(cross, dot));
      const chord = hypot2(prev[0], prev[1], next[0], next[1]) || 1;
      const deviation = Math.abs((curr[0] - prev[0]) * (next[1] - prev[1]) - (curr[1] - prev[1]) * (next[0] - prev[0])) / chord;
      if (turn < 6 * RAD && deviation < 0.35) continue;
      out.push(curr.slice());
    }
    out.push(cleaned[cleaned.length - 1].slice());
    return out;
  }

  function filletPolyline(points, radius) {
    if (points.length < 3) return points.map((p) => p.slice());
    const out = [points[0].slice()];
    for (let i = 1; i < points.length - 1; i++) {
      const prev = points[i - 1], curr = points[i], next = points[i + 1];
      const v1x = curr[0] - prev[0], v1y = curr[1] - prev[1];
      const v2x = next[0] - curr[0], v2y = next[1] - curr[1];
      const len1 = Math.hypot(v1x, v1y), len2 = Math.hypot(v2x, v2y);
      if (len1 < 0.4 || len2 < 0.4) {
        out.push(curr.slice());
        continue;
      }
      const u1x = v1x / len1, u1y = v1y / len1;
      const u2x = v2x / len2, u2y = v2y / len2;
      const cross = u1x * u2y - u1y * u2x;
      const dot = clamp(u1x * u2x + u1y * u2y, -1, 1);
      const turn = Math.atan2(cross, dot);
      if (Math.abs(turn) < 8 * RAD) {
        out.push(curr.slice());
        continue;
      }
      const tanHalf = Math.tan(Math.abs(turn) / 2);
      let trim = radius * tanHalf;
      const maxTrim = 0.46 * Math.min(len1, len2);
      let r = radius;
      if (trim > maxTrim) {
        trim = maxTrim;
        r = trim / Math.max(tanHalf, 1e-4);
      }
      if (r < 4 || trim < 0.6) {
        out.push(curr.slice());
        continue;
      }
      const start = [curr[0] - u1x * trim, curr[1] - u1y * trim];
      const end = [curr[0] + u2x * trim, curr[1] + u2y * trim];
      const side = turn > 0 ? 1 : -1;
      const nx = -u1y * side, ny = u1x * side;
      const cx = start[0] + nx * r, cy = start[1] + ny * r;
      const a0 = Math.atan2(start[1] - cy, start[0] - cx);
      const a1 = Math.atan2(end[1] - cy, end[0] - cx);
      let delta = a1 - a0;
      if (side > 0) {
        while (delta < 0) delta += Math.PI * 2;
      } else {
        while (delta > 0) delta -= Math.PI * 2;
      }
      const steps = Math.max(4, Math.ceil(Math.abs(delta) * r / 1.6));
      out.push(start);
      for (let k = 1; k < steps; k++) {
        const a = a0 + delta * (k / steps);
        out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      }
      out.push(end);
    }
    out.push(points[points.length - 1].slice());
    return out;
  }

  function resamplePolyline(points, step) {
    if (points.length < 2) return points.map((p) => p.slice());
    const cum = [0];
    for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + hypot2(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]));
    const total = cum[cum.length - 1];
    const out = [points[0].slice()];
    let target = step;
    let i = 0;
    while (target < total - 0.05) {
      while (i < cum.length - 2 && cum[i + 1] < target) i++;
      const span = (cum[i + 1] - cum[i]) || 1;
      const k = clamp((target - cum[i]) / span, 0, 1);
      out.push([
        points[i][0] + (points[i + 1][0] - points[i][0]) * k,
        points[i][1] + (points[i + 1][1] - points[i][1]) * k,
      ]);
      target += step;
    }
    const last = points[points.length - 1];
    const prev = out[out.length - 1];
    if (hypot2(prev[0], prev[1], last[0], last[1]) > 0.2) out.push(last.slice());
    else out[out.length - 1] = last.slice();
    return out;
  }

  function prepareRoute(route) {
    if (!route || !route.pts || route.pts.length < 2) return route;
    if (route.drive && route.drive.pts && route.drive.pts.length >= 2) return route;
    const origin = route.pts[0];
    const raw = route.pts.map((p) => xy(p, origin));
    const smoothed = resamplePolyline(filletPolyline(simplifyPolyline(raw), FILLET_RADIUS), SAMPLE_STEP);
    const pts = smoothed.map((p) => fromXy(p[0], p[1], origin));
    const cum = rebuildCum(pts);
    const world = pts.map((p) => xy(p, origin));
    route.origin = origin;
    route.rawTotal = route.total;
    route.drive = { pts, cum, total: cum[cum.length - 1], world, origin };
    route.total = route.drive.total;
    if (route.steps && route.steps.length) {
      const scale = route.rawTotal ? route.total / route.rawTotal : 1;
      route.steps.forEach((st) => {
        if (st.endRaw == null) st.endRaw = st.end;
        st.end = Math.min(route.total, st.endRaw * scale);
      });
      route.steps[route.steps.length - 1].end = route.total;
    }
    route.scenery = null;
    return route;
  }

  function pathOf(route) {
    prepareRoute(route);
    return route.drive || route;
  }

  function indexOnPath(path, d) {
    const { cum } = path;
    const dist = clamp(d, 0, path.total);
    let lo = 0, hi = cum.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (cum[mid] <= dist) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  function pointOnPath(path, d) {
    const { pts, cum } = path;
    const dist = clamp(d, 0, path.total);
    const i = indexOnPath(path, dist);
    const a = pts[i], b = pts[i + 1] || pts[i];
    const span = (cum[i + 1] - cum[i]) || 1;
    const k = clamp((dist - cum[i]) / span, 0, 1);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  }

  function headingOnPath(path, d) {
    const back = Math.max(0, d - 3);
    const fwd = Math.min(path.total, d + 3);
    if (fwd - back < 0.3) {
      const p0 = pointOnPath(path, Math.max(0, d - 1));
      const p1 = pointOnPath(path, Math.min(path.total, d + 1));
      return bearing(p0, p1);
    }
    return bearing(pointOnPath(path, back), pointOnPath(path, fwd));
  }

  function pointOnRoute(route, d) {
    return pointOnPath(pathOf(route), d);
  }

  function pointAt(route, d) {
    const path = pathOf(route);
    if (d >= 0 && d <= path.total) return pointOnPath(path, d);
    const atStart = d < 0;
    const base = pointOnPath(path, atStart ? 0 : path.total);
    const h = headingOnPath(path, atStart ? 0 : path.total) * RAD;
    const dist = atStart ? d : d - path.total;
    const east = Math.sin(h) * dist;
    const north = Math.cos(h) * dist;
    return [
      base[0] + east / (RAD * 6378137 * Math.cos(base[1] * RAD)),
      base[1] + north / (RAD * 6378137),
    ];
  }

  function headingAt(route, d) {
    return headingOnPath(pathOf(route), d);
  }

  function curvatureAt(route, d) {
    const path = pathOf(route);
    const back = headingOnPath(path, Math.max(0, d - 2));
    const fwd = headingOnPath(path, Math.min(path.total, d + 2));
    const ds = Math.max(0.4, Math.min(path.total, d + 2) - Math.max(0, d - 2));
    return (wrap180(fwd - back) * RAD) / ds;
  }

  function clampLat(sample, lat) {
    const kappa = sample.kappa || 0;
    if (Math.abs(kappa) < 1e-4) return lat;
    const radius = 1 / Math.abs(kappa);
    const limit = Math.max(0.55, radius - 0.5);
    if (kappa > 0 && lat > limit) return limit;
    if (kappa < 0 && lat < -limit) return -limit;
    return lat;
  }

  function offsetPoint(sample, lat, clampInner) {
    const use = clampInner === false ? lat : clampLat(sample, lat);
    return {
      x: sample.x + Math.cos(sample.hd) * use,
      z: sample.z + Math.sin(sample.hd) * use,
    };
  }

  function sampleRoute(route, s, frameHead) {
    const path = pathOf(route);
    const origin = pointAt(route, s);
    const H = frameHead * RAD;
    const samples = [];
    for (let d = -VIEW_BACK; d <= VIEW_AHEAD + 0.01; d += SAMPLE_STEP) {
      const mileage = s + d;
      const onRoute = clamp(mileage, 0, path.total);
      const p = pointAt(route, mileage);
      const h = headingAt(route, onRoute);
      const en = xy(p, origin);
      const hd = wrap180(h - frameHead) * RAD;
      samples.push({
        d,
        s: onRoute,
        mileage,
        x: en[0] * Math.cos(H) - en[1] * Math.sin(H),
        z: -(en[0] * Math.sin(H) + en[1] * Math.cos(H)),
        hd,
        kappa: curvatureAt(route, onRoute),
      });
    }
    return samples;
  }

  function straightSamples() {
    const samples = [];
    for (let d = -VIEW_BACK; d <= VIEW_AHEAD + 0.01; d += SAMPLE_STEP) {
      samples.push({ d, s: Math.max(0, d), mileage: d, x: 0, z: -d, hd: 0, kappa: 0 });
    }
    return samples;
  }

  function worldSamples(route, fromS, toS) {
    if (!route) return straightSamples();
    const path = pathOf(route);
    const origin = route.origin || route.pts[0];
    const start = fromS == null ? -VIEW_BACK : fromS;
    const end = toS == null ? path.total + VIEW_AHEAD : toS;
    const samples = [];
    for (let d = start; d <= end + 0.01; d += SAMPLE_STEP) {
      const onRoute = clamp(d, 0, path.total);
      const p = pointAt(route, d);
      const h = headingOnPath(path, onRoute);
      const en = xy(p, origin);
      samples.push({
        d,
        s: onRoute,
        mileage: d,
        x: en[0],
        z: -en[1],
        hd: h * RAD,
        kappa: curvatureAt(route, onRoute),
      });
    }
    return samples;
  }

  function carWorldPose(route, s, frameHead) {
    const origin = route.origin || route.pts[0];
    const p = pointAt(route, s);
    const en = xy(p, origin);
    return { east: en[0], north: en[1], head: frameHead };
  }

  function ribbonWidth(samples, lat0, lat1) {
    let minW = Infinity, maxW = 0;
    for (const sample of samples) {
      const a = offsetPoint(sample, lat0);
      const b = offsetPoint(sample, lat1);
      const w = Math.hypot(b.x - a.x, b.z - a.z);
      minW = Math.min(minW, w);
      maxW = Math.max(maxW, w);
    }
    return { minW, maxW };
  }

  function turnMarks(samples) {
    const marks = [];
    for (let i = 2; i < samples.length - 2; i++) {
      const dh = wrap180((samples[i + 2].hd - samples[i - 2].hd) / RAD);
      if (Math.abs(dh) > 48 && samples[i].d > 4) marks.push({ index: i, sample: samples[i], turn: dh });
    }
    const kept = [];
    for (const mark of marks) {
      if (!kept.length || mark.sample.d - kept[kept.length - 1].sample.d > 28) kept.push(mark);
    }
    return kept;
  }

  function laneLayout(roadHalf) {
    const half = roadHalf == null ? ROAD_HALF : roadHalf;
    const laneWidth = Math.max(2.7, Math.min(3.6, half * 0.92));
    return {
      roadHalf: half,
      laneWidth,
      lanes: [
        { center: -laneWidth * 0.5, direction: "forward" },
        { center: laneWidth * 0.5, direction: "forward" },
      ],
      edge: Math.max(0.2, Math.min(0.5, half * 0.08)),
    };
  }

  function routeDetails(samples) {
    return turnMarks(samples).map((mark) => ({
      sample: mark.sample,
      turn: mark.turn,
      crosswalk: Math.abs(mark.turn) > 55,
    }));
  }

  function orient(ax, az, bx, bz, cx, cz) {
    return (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  }

  function segmentsIntersect(a, b, c, d) {
    const o1 = orient(a.x, a.z, b.x, b.z, c.x, c.z);
    const o2 = orient(a.x, a.z, b.x, b.z, d.x, d.z);
    const o3 = orient(c.x, c.z, d.x, d.z, a.x, a.z);
    const o4 = orient(c.x, c.z, d.x, d.z, b.x, b.z);
    return o1 * o2 < 0 && o3 * o4 < 0;
  }

  function polylineSelfIntersects(points) {
    for (let i = 0; i < points.length - 1; i++) {
      for (let j = i + 2; j < points.length - 1; j++) {
        if (i === 0 && j === points.length - 2) continue;
        if (segmentsIntersect(points[i], points[i + 1], points[j], points[j + 1])) return true;
      }
    }
    return false;
  }

  function ribbonEdges(samples, lat0, lat1) {
    return samples.map((sample) => ({
      left: offsetPoint(sample, lat0),
      right: offsetPoint(sample, lat1),
      sample,
    }));
  }

  function ribbonFolded(samples, lat0, lat1) {
    const edges = ribbonEdges(samples, lat0, lat1);
    const left = edges.map((e) => e.left);
    const right = edges.map((e) => e.right);
    if (polylineSelfIntersects(left) || polylineSelfIntersects(right)) return true;
    for (let i = 0; i < edges.length - 1; i++) {
      const a = edges[i].left, b = edges[i].right, c = edges[i + 1].left, d = edges[i + 1].right;
      const w0 = Math.hypot(b.x - a.x, b.z - a.z);
      const w1 = Math.hypot(d.x - c.x, d.z - c.z);
      const expect = Math.abs(lat1 - lat0);
      if (w0 < Math.max(0.04, expect * 0.35) || w1 < Math.max(0.04, expect * 0.35)) return true;
      const cross0 = orient(a.x, a.z, b.x, b.z, c.x, c.z);
      const cross1 = orient(a.x, a.z, b.x, b.z, d.x, d.z);
      if (cross0 * cross1 < 0 && segmentsIntersect(a, b, c, d)) return true;
      if (segmentsIntersect(a, c, b, d)) return true;
    }
    return false;
  }

  function distPointSeg(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay;
    const wx = px - ax, wy = py - ay;
    const span = vx * vx + vy * vy || 1;
    const k = clamp((wx * vx + wy * vy) / span, 0, 1);
    return Math.hypot(px - (ax + vx * k), py - (ay + vy * k));
  }

  function routeWorld(route) {
    const path = pathOf(route);
    if (path.world) return path.world;
    const origin = route.origin || route.pts[0];
    path.world = path.pts.map((p) => xy(p, origin));
    return path.world;
  }

  function minDistToRoute(lngLatOrEn, routeOrNorth, maybeRoute) {
    const numeric = typeof lngLatOrEn === "number";
    const route = numeric ? maybeRoute : routeOrNorth;
    const origin = route.origin || route.pts[0];
    let east, north;
    if (numeric) {
      east = lngLatOrEn;
      north = routeOrNorth;
    } else {
      const en = xy(lngLatOrEn, origin);
      east = en[0];
      north = en[1];
    }
    const world = routeWorld(route);
    let best = Infinity;
    for (let i = 0; i < world.length - 1; i++) {
      const d = distPointSeg(east, north, world[i][0], world[i][1], world[i + 1][0], world[i + 1][1]);
      if (d < best) best = d;
    }
    return best;
  }

  function requiredClearance(radius, onSidewalk) {
    if (onSidewalk) return ROAD_HALF + radius + SAFE_MARGIN;
    return ROAD_HALF + WALK_WIDTH + radius + SAFE_MARGIN;
  }

  function worldFromSampleMileage(route, mileage, lat) {
    const path = pathOf(route);
    const onRoute = clamp(mileage, 0, path.total);
    const p = pointAt(route, mileage);
    const h = headingAt(route, onRoute) * RAD;
    const origin = route.origin || route.pts[0];
    const en = xy(p, origin);
    const east = en[0] + Math.cos(h) * lat;
    const north = en[1] - Math.sin(h) * lat;
    return { east, north, heading: headingAt(route, onRoute), lnglat: fromXy(east, north, origin) };
  }

  function overlapsPlaced(east, north, radius, placed) {
    for (const item of placed) {
      if (Math.hypot(item.east - east, item.north - north) < item.radius + radius + 0.35) return true;
    }
    return false;
  }

  function tryPlace(route, placed, spec, mileage, side) {
    const lat = spec.lat * side;
    const pose = worldFromSampleMileage(route, mileage, lat);
    const need = requiredClearance(spec.radius, spec.onSidewalk);
    if (minDistToRoute(pose.east, pose.north, route) < need) return null;
    if (overlapsPlaced(pose.east, pose.north, spec.radius, placed)) return null;
    const item = {
      id: spec.kind + ":" + mileage.toFixed(2) + ":" + side,
      kind: spec.kind,
      s: mileage,
      side,
      lat,
      east: pose.east,
      north: pose.north,
      lng: pose.lnglat[0],
      latlng: pose.lnglat[1],
      heading: pose.heading,
      radius: spec.radius,
      scale: spec.scale0 + hash01(mileage * 13.7 + side * 9.1) * spec.scale1,
      yaw: hash01(mileage * 4.3 + side * 2.2) * Math.PI * 2,
    };
    placed.push(item);
    return item;
  }

  function buildScenery(route) {
    prepareRoute(route);
    if (route.scenery) return route.scenery;
    const path = pathOf(route);
    const placed = [];
    const specs = [
      { kind: "tree", spacing: 16, lat: TREE_LAT, radius: TREE_RADIUS, onSidewalk: false, scale0: 0.9, scale1: 0.18 },
      { kind: "bush", spacing: 16, lat: BUSH_LAT, radius: BUSH_RADIUS, onSidewalk: false, scale0: 0.85, scale1: 0.25 },
      { kind: "lamp", spacing: 28, lat: LAMP_LAT, radius: LAMP_RADIUS, onSidewalk: false, scale0: 1, scale1: 0 },
      { kind: "building", spacing: 36, lat: BUILDING_LAT, radius: BUILDING_RADIUS, onSidewalk: false, scale0: 0.92, scale1: 0.16 },
    ];
    for (const spec of specs) {
      for (let mileage = spec.spacing; mileage <= path.total - 4; mileage += spec.spacing) {
        tryPlace(route, placed, spec, mileage, -1);
        tryPlace(route, placed, spec, mileage, 1);
      }
    }
    route.scenery = placed;
    return placed;
  }

  function sceneryPose(item, route, s, frameHead) {
    const origin = pointAt(route, s);
    const en = xy([item.lng, item.latlng], origin);
    const H = frameHead * RAD;
    return {
      x: en[0] * Math.cos(H) - en[1] * Math.sin(H),
      z: -(en[0] * Math.sin(H) + en[1] * Math.cos(H)),
      hd: wrap180(item.heading - frameHead) * RAD,
    };
  }

  function lanePoints(samples) {
    const pts = [];
    for (const sample of samples) {
      pts.push({ sample, lat: -LANE_LAT, ...offsetPoint(sample, -LANE_LAT), kind: "dash" });
      pts.push({ sample, lat: LANE_LAT, ...offsetPoint(sample, LANE_LAT), kind: "dash" });
      pts.push({ sample, lat: -EDGE_LAT, ...offsetPoint(sample, -EDGE_LAT), kind: "edge" });
      pts.push({ sample, lat: EDGE_LAT, ...offsetPoint(sample, EDGE_LAT), kind: "edge" });
    }
    return pts;
  }

  function pointInsideRoad(point, samples, halfWidth) {
    const half = halfWidth == null ? ROAD_HALF : halfWidth;
    let best = Infinity;
    for (let i = 0; i < samples.length - 1; i++) {
      const d = distPointSeg(point.x, point.z, samples[i].x, samples[i].z, samples[i + 1].x, samples[i + 1].z);
      if (d < best) best = d;
    }
    return best <= half - 0.02;
  }

  function routeFromLocal(points, origin) {
    const o = origin || [116.397428, 39.90923];
    const pts = points.map((p) => fromXy(p[0], p[1], o));
    const cum = rebuildCum(pts);
    return prepareRoute({ pts, cum, total: cum[cum.length - 1], steps: [{ end: cum[cum.length - 1], action: "", road: "测试路", said: {} }] });
  }

  function makeTestRoute(kind) {
    const origin = [116.397428, 39.90923];
    if (kind === "straight") {
      const pts = [];
      for (let n = 0; n <= 240; n += 8) pts.push([0, n]);
      return routeFromLocal(pts, origin);
    }
    if (kind === "scurve") {
      const pts = [];
      for (let n = 0; n <= 260; n += 6) pts.push([Math.sin(n / 38) * 22, n]);
      return routeFromLocal(pts, origin);
    }
    if (kind === "right90" || kind === "left90") {
      const sign = kind === "right90" ? 1 : -1;
      const pts = [];
      for (let n = 0; n <= 90; n += 8) pts.push([0, n]);
      if (pts[pts.length - 1][1] !== 90) pts.push([0, 90]);
      for (let e = 8; e <= 110; e += 8) pts.push([sign * e, 90]);
      return routeFromLocal(pts, origin);
    }
    if (kind === "uturn") {
      const pts = [];
      for (let n = 0; n <= 80; n += 8) pts.push([0, n]);
      const radius = 14;
      for (let a = 180; a >= 0; a -= 12) {
        const rad = a * RAD;
        pts.push([radius + Math.cos(rad) * radius, 80 + Math.sin(rad) * radius]);
      }
      for (let n = 72; n >= 0; n -= 8) pts.push([radius * 2, n]);
      return routeFromLocal(pts, origin);
    }
    return makeTestRoute("straight");
  }

  function snapToRoute(route, lnglat, aroundS) {
    const path = pathOf(route);
    const { pts, cum } = path;
    let best = { dist: Infinity, s: aroundS || 0 };
    const s = aroundS || 0;
    for (let i = 0; i < pts.length - 1; i++) {
      if (cum[i + 1] < s - 60 || cum[i] > s + 400) continue;
      const b = xy(pts[i + 1], pts[i]), q = xy(lnglat, pts[i]);
      const k = Math.min(1, Math.max(0, (q[0] * b[0] + q[1] * b[1]) / (b[0] * b[0] + b[1] * b[1] || 1)));
      const dist = Math.hypot(q[0] - k * b[0], q[1] - k * b[1]);
      if (dist < best.dist) best = { dist, s: cum[i] + k * (cum[i + 1] - cum[i]) };
    }
    return best;
  }

  root.RoadMath = {
    ROAD_HALF,
    WALK_INNER,
    WALK_OUTER,
    WALK_WIDTH,
    RAIL_LAT,
    CURB_LAT,
    LANE_LAT,
    TREE_LAT,
    pointAt,
    headingAt,
    sampleRoute,
    straightSamples,
    worldSamples,
    carWorldPose,
    offsetPoint,
    ribbonWidth,
    turnMarks,
    laneLayout,
    routeDetails,
    wrap180,
    bearing,
    prepareRoute,
    curvatureAt,
    clampLat,
    ribbonEdges,
    ribbonFolded,
    polylineSelfIntersects,
    minDistToRoute,
    requiredClearance,
    buildScenery,
    sceneryPose,
    lanePoints,
    pointInsideRoad,
    makeTestRoute,
    snapToRoute,
    xy,
  };
})(typeof window !== "undefined" ? window : globalThis);
