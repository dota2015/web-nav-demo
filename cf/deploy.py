import json, sys, urllib.request, urllib.error, uuid
sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response
API="https://api.cloudflare.com/client/v4"
ACCOUNT="8428788bd8e589f21d0de5d9c57ef524"
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*a): raise RuntimeError("redirect refused")
def call(method,path,body=None,ct="application/json"):
    data=body if isinstance(body,bytes) else (json.dumps(body).encode() if body is not None else None)
    req=urllib.request.Request(API+path,data=data,method=method,headers={"Content-Type":ct} if data else {})
    add_surrogate_to_request(req,"custom.cloudflare",allowed_hosts=["api.cloudflare.com"])
    try:
        with urllib.request.build_opener(NoRedirect()).open(req,timeout=60) as r: return read_json_response(r)
    except urllib.error.HTTPError as e:
        raw=e.read().decode("utf-8","replace")
        try: return json.loads(raw)
        except Exception: return {"success":False,"http_status":e.code,"raw":raw[:500]}
import os
code=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"worker.js"),"rb").read()
_vars={}
try:
    _vars=json.load(open("/tmp/amap.json"))
except Exception:
    pass
metadata={"main_module":"worker.js","compatibility_date":"2026-01-01","bindings":[{"type":"plain_text","name":k,"text":v} for k,v in _vars.items()]}
b="----muse"+uuid.uuid4().hex
parts=[f"--{b}\r\nContent-Disposition: form-data; name=\"metadata\"\r\nContent-Type: application/json\r\n\r\n{json.dumps(metadata)}\r\n".encode(),
 f"--{b}\r\nContent-Disposition: form-data; name=\"worker.js\"; filename=\"worker.js\"\r\nContent-Type: application/javascript+module\r\n\r\n".encode()+code+b"\r\n",
 f"--{b}--\r\n".encode()]
print("upload:",call("PUT",f"/accounts/{ACCOUNT}/workers/scripts/gps-nav",b"".join(parts),f"multipart/form-data; boundary={b}").get("success"))
print("subdomain enable:",call("POST",f"/accounts/{ACCOUNT}/workers/scripts/gps-nav/subdomain",{"enabled":True}))
print("account subdomain:",call("GET",f"/accounts/{ACCOUNT}/workers/subdomain"))
