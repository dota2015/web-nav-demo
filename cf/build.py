import json, base64, glob, os
tpl=open('/home/hatch/workspace/gps-nav-demo/cf/worker-template.js').read()
html=open('/home/hatch/workspace/gps-nav-demo/cf/index.html').read()
imgs={}
for f in sorted(glob.glob('/home/hatch/workspace/gps-nav-demo/cf/img/*.jpg')):
    imgs['/img/'+os.path.basename(f)]=base64.b64encode(open(f,'rb').read()).decode()
for f in sorted(glob.glob('/home/hatch/workspace/gps-nav-demo/cf/tex/*.jpg')):
    imgs['/tex/'+os.path.basename(f)]=base64.b64encode(open(f,'rb').read()).decode()
for f in sorted(glob.glob('/home/hatch/workspace/gps-nav-demo/cf/models/*.bin'))+sorted(glob.glob('/home/hatch/workspace/gps-nav-demo/cf/models/*.jpg')):
    imgs['/models/'+os.path.basename(f)]=base64.b64encode(open(f,'rb').read()).decode()
vid=base64.b64encode(open('/home/hatch/workspace/gps-nav-demo/cf/surround.mp4','rb').read()).decode()
splat=open('/home/hatch/workspace/gps-nav-demo/cf/splat.html').read()
worker=tpl.replace('__SPLAT__', json.dumps(splat)).replace('__HTML__', json.dumps(html)).replace('__IMGS__', json.dumps(imgs)).replace('__VID__', json.dumps(vid)).replace('__THREE__', json.dumps(open('/home/hatch/workspace/gps-nav-demo/cf/three.min.js').read()))
open('/home/hatch/workspace/gps-nav-demo/cf/worker.js','w').write(worker)
print('worker KB', len(worker)//1024)
