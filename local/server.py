#!/usr/bin/env python3
"""读取 gpsd，并向网页提供位置。用法: python3 server.py  (加 --sim 为模拟轨迹)"""
import json, os, socket, sys, threading, time
from functools import partial
from urllib.parse import urlparse, parse_qs
import asyncio
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

pos = {"fix": False}
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SHARED = os.path.join(ROOT, "shared")

MIME = {
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".bin": "application/octet-stream",
    ".mp4": "video/mp4",
    ".glb": "model/gltf-binary",
}

def load_env():
    for path in (os.path.join(ROOT, ".env"), os.path.join(HERE, ".env")):
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as f:
            for raw in f:
                line = raw.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))

def amap_config():
    key = os.environ.get("AMAP_KEY", "").strip()
    code = os.environ.get("AMAP_SECURITY_CODE", "").strip()
    cfg = {"amapKey": key, "amapSecurityCode": code}
    if not key or not code:
        cfg["error"] = "缺少 AMAP_KEY 或 AMAP_SECURITY_CODE，请在环境变量或 .env 中配置"
    return cfg

def safe_shared(rel):
    fp = os.path.realpath(os.path.join(SHARED, rel))
    root = os.path.realpath(SHARED)
    if fp != root and not fp.startswith(root + os.sep):
        return None
    return fp

def gps_loop():
    global pos
    while True:
        try:
            with socket.create_connection(("127.0.0.1", 2947), timeout=10) as s:
                s.sendall(b'?WATCH={"enable":true,"json":true}\n')
                for line in s.makefile():
                    d = json.loads(line)
                    if d.get("class") != "TPV":
                        continue
                    if d.get("mode", 0) >= 2 and "lat" in d and "lon" in d:
                        pos = {"fix": True, "lat": d["lat"], "lon": d["lon"],
                               "speed": d.get("speed", 0), "t": time.time()}
                    else:
                        pos = {"fix": False}
        except (OSError, ValueError) as e:
            print("gpsd 连接失败，3 秒后重试:", e)
        pos = {"fix": False}
        time.sleep(3)

def sim_loop():
    global pos
    i = 0
    while True:
        pos = {"fix": True, "lat": 39.9087, "lon": 116.3975 + (i % 300) * 0.00012,
               "speed": 10, "t": time.time()}
        i += 1
        time.sleep(1)

VOICE = "zh-CN-XiaoxiaoNeural"
tts_cache = {}

async def synth(text):
    import edge_tts
    buf = bytearray()
    async for c in edge_tts.Communicate(text, VOICE).stream():
        if c["type"] == "audio":
            buf += c["data"]
    return bytes(buf)

class Handler(SimpleHTTPRequestHandler):
    def send_bytes(self, data, ctype):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def send_path(self, fp):
        if not fp or not os.path.isfile(fp):
            return self.send_error(404)
        ext = os.path.splitext(fp)[1].lower()
        with open(fp, "rb") as f:
            data = f.read()
        self.send_bytes(data, MIME.get(ext, "application/octet-stream"))

    def tts(self):
        text = parse_qs(urlparse(self.path).query).get("text", [""])[0][:100]
        try:
            audio = tts_cache.get(text) or asyncio.run(asyncio.wait_for(synth(text), 8))
        except Exception as e:
            print("TTS 失败:", e)
            return self.send_error(502)
        tts_cache[text] = audio
        self.send_bytes(audio, "audio/mpeg")

    def send_shared(self, path):
        name = os.path.basename(path)
        if name not in ("road-math.js", "nav-app.js", "nav-logic.js", "nav.css", "version.js"):
            return self.send_error(404)
        self.send_path(os.path.join(SHARED, name))

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/tts" or self.path.startswith("/tts?"):
            self.tts()
        elif path == "/config.js":
            body = ("window.__NAV_CONFIG__ = " + json.dumps(amap_config(), ensure_ascii=False) + ";").encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif path == "/pos":
            p = pos
            if p.get("fix") and time.time() - p.get("t", 0) > 5:
                p = {"fix": False}
            self.send_bytes(json.dumps(p).encode(), "application/json")
        elif path in ("/", "/index.html"):
            self.path = "/index.html"
            super().do_GET()
        elif path.startswith("/shared/"):
            self.send_shared(path)
        elif path in ("/three.min.js", "/surround.mp4"):
            self.send_path(safe_shared(path.lstrip("/")))
        elif path.startswith("/tex/") or path.startswith("/models/") or path.startswith("/img/"):
            self.send_path(safe_shared(path.lstrip("/")))
        else:
            super().do_GET()

    def log_message(self, *args):
        pass

if __name__ == "__main__":
    load_env()
    if not os.environ.get("AMAP_KEY") or not os.environ.get("AMAP_SECURITY_CODE"):
        print("警告: 未配置 AMAP_KEY / AMAP_SECURITY_CODE，地图将无法加载。见 .env.example")
    threading.Thread(target=sim_loop if "--sim" in sys.argv else gps_loop, daemon=True).start()
    host = os.environ.get("NAV_HOST", "127.0.0.1")
    print(f"打开 http://{host}:8000")
    ThreadingHTTPServer((host, 8000), partial(Handler, directory=HERE)).serve_forever()
