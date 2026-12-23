#!/usr/bin/env python3
"""从仓库根目录生成 cf/worker.js。任意机器可运行: python3 cf/build.py"""
import json, base64, glob, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CF = os.path.join(ROOT, "cf")
SHARED = os.path.join(ROOT, "shared")

def read(path):
    with open(path, "r", encoding="utf-8") as f:
        return f.read()

def inline_page(html):
    road = read(os.path.join(SHARED, "road-math.js"))
    app = read(os.path.join(SHARED, "nav-app.js"))
    html = html.replace('<script src="/shared/road-math.js"></script>', "<script>\n" + road + "\n</script>")
    html = html.replace('<script src="/shared/nav-app.js"></script>', "<script>\n" + app + "\n</script>")
    return html

tpl = read(os.path.join(CF, "worker-template.js"))
gec = read(os.path.join(SHARED, "tts-gec.mjs")).replace("export function", "function").replace("export {", "const unusedExport = {")
html = inline_page(read(os.path.join(CF, "index.html")))
imgs = {}
for f in sorted(glob.glob(os.path.join(CF, "img", "*.jpg"))):
    imgs["/img/" + os.path.basename(f)] = base64.b64encode(open(f, "rb").read()).decode()
for f in sorted(glob.glob(os.path.join(CF, "tex", "*.jpg"))):
    imgs["/tex/" + os.path.basename(f)] = base64.b64encode(open(f, "rb").read()).decode()
for f in sorted(glob.glob(os.path.join(CF, "models", "*.bin"))) + sorted(glob.glob(os.path.join(CF, "models", "*.jpg"))):
    imgs["/models/" + os.path.basename(f)] = base64.b64encode(open(f, "rb").read()).decode()
vid = base64.b64encode(open(os.path.join(CF, "surround.mp4"), "rb").read()).decode()
splat = read(os.path.join(CF, "splat.html"))
worker = (
    gec + "\n" + tpl
    .replace("__SPLAT__", json.dumps(splat))
    .replace("__HTML__", json.dumps(html))
    .replace("__IMGS__", json.dumps(imgs))
    .replace("__VID__", json.dumps(vid))
    .replace("__THREE__", json.dumps(read(os.path.join(CF, "three.min.js"))))
)
out = os.path.join(CF, "worker.js")
with open(out, "w", encoding="utf-8") as f:
    f.write(worker)
print("worker KB", len(worker) // 1024)
