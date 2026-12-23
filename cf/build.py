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
    css = read(os.path.join(SHARED, "nav.css"))
    version = read(os.path.join(SHARED, "version.js"))
    road = read(os.path.join(SHARED, "road-math.js"))
    logic = read(os.path.join(SHARED, "nav-logic.js"))
    app = read(os.path.join(SHARED, "nav-app.js"))
    html = html.replace('<link rel="stylesheet" href="/shared/nav.css">', "<style>\n" + css + "\n</style>")
    html = html.replace('<script src="/shared/version.js"></script>', "<script>\n" + version + "\n</script>")
    html = html.replace('<script src="/shared/road-math.js"></script>', "<script>\n" + road + "\n</script>")
    html = html.replace('<script src="/shared/nav-logic.js"></script>', "<script>\n" + logic + "\n</script>")
    html = html.replace('<script src="/shared/nav-app.js"></script>', "<script>\n" + app + "\n</script>")
    return html

tpl = read(os.path.join(CF, "worker-template.js"))
gec = read(os.path.join(SHARED, "tts-gec.mjs")).replace("export function", "function").replace("export {", "const unusedExport = {")
html = inline_page(read(os.path.join(CF, "index.html")))
imgs = {}
for f in sorted(glob.glob(os.path.join(SHARED, "img", "*.jpg"))):
    imgs["/img/" + os.path.basename(f)] = base64.b64encode(open(f, "rb").read()).decode()
for f in sorted(glob.glob(os.path.join(SHARED, "tex", "*.jpg"))):
    imgs["/tex/" + os.path.basename(f)] = base64.b64encode(open(f, "rb").read()).decode()
for f in sorted(glob.glob(os.path.join(SHARED, "models", "*.bin"))) + sorted(glob.glob(os.path.join(SHARED, "models", "*.jpg"))):
    imgs["/models/" + os.path.basename(f)] = base64.b64encode(open(f, "rb").read()).decode()
vid = base64.b64encode(open(os.path.join(SHARED, "surround.mp4"), "rb").read()).decode()
splat = read(os.path.join(CF, "splat.html"))
worker = (
    gec + "\n" + tpl
    .replace("__SPLAT__", json.dumps(splat))
    .replace("__HTML__", json.dumps(html))
    .replace("__IMGS__", json.dumps(imgs))
    .replace("__VID__", json.dumps(vid))
    .replace("__THREE__", json.dumps(read(os.path.join(SHARED, "three.min.js"))))
)
out = os.path.join(CF, "worker.js")
with open(out, "w", encoding="utf-8") as f:
    f.write(worker)
print("worker KB", len(worker) // 1024)
