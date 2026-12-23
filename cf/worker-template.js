const HTML = __HTML__;
const SPLAT = __SPLAT__;
const IMGS = __IMGS__;
const VID = __VID__;
const THREEJS = __THREE__;
let clockSkewSec = 0;
function gec() {
  return generateSecMsGecV2(Date.now() / 1000 + clockSkewSec, TOKEN);
}
async function openTtsSocket() {
  const id = crypto.randomUUID().replaceAll("-", "");
  const url = "https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=" + TOKEN +
    "&Sec-MS-GEC=" + gec() + "&Sec-MS-GEC-Version=2-143.0.3650.75&ConnectionId=" + id;
  const resp = await fetch(url, { headers: { Upgrade: "websocket",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
      "Origin": "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold" } });
  return { id, resp };
}
async function tts(text) {
  let opened = await openTtsSocket();
  if (!opened.resp.webSocket && opened.resp.status === 403) {
    const date = opened.resp.headers.get("Date");
    const server = date ? Date.parse(date) / 1000 : NaN;
    if (Number.isFinite(server)) clockSkewSec += server - Date.now() / 1000;
    opened = await openTtsSocket();
  }
  const id = opened.id;
  const resp = opened.resp;
  const ws = resp.webSocket;
  if (!ws) throw new Error("no websocket " + resp.status);
  ws.accept();
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const ts = new Date().toISOString();
  ws.send("X-Timestamp:" + ts + "\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n" +
    JSON.stringify({ context: { synthesis: { audio: { metadataoptions: { sentenceBoundaryEnabled: "false", wordBoundaryEnabled: "false" }, outputFormat: "audio-24khz-48kbitrate-mono-mp3" } } } }));
  ws.send("X-RequestId:" + id + "\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:" + ts + "Z\r\nPath:ssml\r\n\r\n" +
    "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-CN'><voice name='zh-CN-XiaoxiaoNeural'><prosody pitch='+0Hz' rate='+0%' volume='+0%'>" + esc + "</prosody></voice></speak>");
  const chunks = [];
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("tts timeout")), 8000);
    ws.addEventListener("message", e => {
      if (typeof e.data === "string") {
        if (e.data.includes("Path:turn.end")) { clearTimeout(timer); resolve(); }
      } else {
        const buf = new Uint8Array(e.data);
        const hlen = (buf[0] << 8) | buf[1];
        chunks.push(buf.slice(2 + hlen));
      }
    });
    ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("ws error")); });
    ws.addEventListener("close", () => { clearTimeout(timer); resolve(); });
  });
  try { ws.close(); } catch {}
  const total = chunks.reduce((n, c) => n + c.length, 0);
  if (!total) throw new Error("empty audio");
  const out = new Uint8Array(total);
  let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
function amapConfigJs(env) {
  const amapKey = (env && env.AMAP_KEY) || "";
  const amapSecurityCode = (env && env.AMAP_SECURITY_CODE) || "";
  const cfg = { amapKey, amapSecurityCode };
  if (!amapKey || !amapSecurityCode) {
    cfg.error = "缺少 Worker 环境变量 AMAP_KEY 或 AMAP_SECURITY_CODE";
  }
  return "window.__NAV_CONFIG__ = " + JSON.stringify(cfg) + ";";
}
export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname === "/config.js") {
      return new Response(amapConfigJs(env), { headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" } });
    }
    if (u.pathname === "/tts") {
      const text = (u.searchParams.get("text") || "").slice(0, 100);
      try {
        const audio = await tts(text);
        return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "public, max-age=86400" } });
      } catch (e) {
        return new Response("tts failed: " + e.message, { status: 502 });
      }
    }
    if (IMGS[u.pathname]) {
      const bin = atob(IMGS[u.pathname]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Response(bytes, { headers: { "Content-Type": u.pathname.endsWith(".bin") ? "application/octet-stream" : "image/jpeg", "Cache-Control": "public, max-age=86400" } });
    }
    if (u.pathname === "/three.min.js") {
      return new Response(THREEJS, { headers: { "Content-Type": "application/javascript", "Cache-Control": "public, max-age=86400" } });
    }
    if (u.pathname === "/surround.mp4") {
      const bin = atob(VID);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Response(bytes, { headers: { "Content-Type": "video/mp4", "Cache-Control": "public, max-age=86400" } });
    }
    if (u.pathname === "/splat" || u.pathname === "/splat.html") {
      return new Response(SPLAT, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    if (u.pathname === "/" || u.pathname === "/index.html") {
      return new Response(HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    return new Response("not found", { status: 404 });
  }
};
