(function (root) {
  const RAD = Math.PI / 180;
  const xy = (p, o) => [(p[0] - o[0]) * RAD * 6378137 * Math.cos(o[1] * RAD), (p[1] - o[1]) * RAD * 6378137];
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

  function pointOnRoute(route, d) {
    const { pts, cum } = route;
    const dist = clamp(d, 0, route.total);
    let i = 0;
    while (i < cum.length - 2 && cum[i + 1] < dist) i++;
    const a = pts[i], b = pts[i + 1] || pts[i];
    const span = (cum[i + 1] - cum[i]) || 1;
    const k = clamp((dist - cum[i]) / span, 0, 1);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  }

  function pointAt(route, d) {
    if (d >= 0 && d <= route.total) return pointOnRoute(route, d);
    const atStart = d < 0;
    const base = pointOnRoute(route, atStart ? 0 : route.total);
    const h = headingAt(route, atStart ? 0 : route.total) * RAD;
    const dist = atStart ? d : d - route.total;
    const east = Math.sin(h) * dist;
    const north = Math.cos(h) * dist;
    return [
      base[0] + east / (RAD * 6378137 * Math.cos(base[1] * RAD)),
      base[1] + north / (RAD * 6378137),
    ];
  }

  function headingAt(route, d) {
    const back = Math.max(0, d - 6);
    const fwd = Math.min(route.total, d + 6);
    if (fwd - back < 0.4) {
      const p0 = pointOnRoute(route, Math.max(0, d - 1));
      const p1 = pointOnRoute(route, Math.min(route.total, d + 1));
      return bearing(p0, p1);
    }
    return bearing(pointOnRoute(route, back), pointOnRoute(route, fwd));
  }

  function sampleRoute(route, s, frameHead) {
    const origin = pointAt(route, s);
    const H = frameHead * RAD;
    const samples = [];
    for (let d = -36; d <= 320; d += 4) {
      const mileage = s + d;
      const onRoute = clamp(mileage, 0, route.total);
      const p = pointAt(route, mileage);
      const h = headingAt(route, onRoute);
      const en = xy(p, origin);
      const hd = wrap180(h - frameHead) * RAD;
      samples.push({
        d,
        s: onRoute,
        x: en[0] * Math.cos(H) - en[1] * Math.sin(H),
        z: -(en[0] * Math.sin(H) + en[1] * Math.cos(H)),
        hd,
      });
    }
    return samples;
  }

  function straightSamples() {
    const samples = [];
    for (let d = -36; d <= 320; d += 4) samples.push({ d, s: d, x: 0, z: -d, hd: 0 });
    return samples;
  }

  function offsetPoint(sample, lat) {
    return {
      x: sample.x + Math.cos(sample.hd) * lat,
      z: sample.z + Math.sin(sample.hd) * lat,
    };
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

  root.RoadMath = { pointAt, headingAt, sampleRoute, straightSamples, offsetPoint, ribbonWidth, turnMarks, wrap180, bearing };
})(typeof window !== "undefined" ? window : globalThis);
