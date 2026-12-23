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
    def tts(self):
        text = parse_qs(urlparse(self.path).query).get("text", [""])[0][:100]
        try:
            audio = tts_cache.get(text) or asyncio.run(asyncio.wait_for(synth(text), 8))
        except Exception as e:
            print("TTS 失败:", e)
            return self.send_error(502)
        tts_cache[text] = audio
        self.send_response(200)
        self.send_header("Content-Type", "audio/mpeg")
        self.send_header("Content-Length", str(len(audio)))
        self.end_headers()
        self.wfile.write(audio)

    def send_shared(self, path):
        name = os.path.basename(path)
        if name not in ("road-math.js", "nav-app.js"):
            return self.send_error(404)
        fp = os.path.join(ROOT, "shared", name)
        data = open(fp, "rb").read()
        self.send_response(200)
        self.send_header("Content-Type", "application/javascript; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/tts" or self.path.startswith("/tts?"):
            self.tts()
        elif path == "/pos":
            p = pos
            if p.get("fix") and time.time() - p.get("t", 0) > 5:
                p = {"fix": False}
            body = json.dumps(p).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif path in ("/", "/index.html"):
            self.path = "/index.html"
            super().do_GET()
        elif path.startswith("/shared/"):
            self.send_shared(path)
        else:
            super().do_GET()

    def log_message(self, *args):
        pass

if __name__ == "__main__":
    threading.Thread(target=sim_loop if "--sim" in sys.argv else gps_loop, daemon=True).start()
    print("打开 http://127.0.0.1:8000")
    ThreadingHTTPServer(("127.0.0.1", 8000), partial(Handler, directory=HERE)).serve_forever()
