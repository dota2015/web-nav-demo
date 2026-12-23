# web-nav-demo

Linux 车机导航 demo：高德 JS API 2.0 导航（左栏地图/引导/路口放大）+ Three.js 清扫车作业引导 3D 场景（右侧）。

- `shared/`：`cf/` 与 `local/` 共用的导航、3D 道路和语音逻辑。定位源由页面配置区分：Cloudflare 版用浏览器 `geolocation`，本地版轮询 `/pos`。
- `cf/`：Cloudflare Worker 版。`python3 cf/build.py` 按仓库相对路径生成 `cf/worker.js`，`deploy.py` 部署。
- `cf/splat.html`：高斯泼溅实景演示页（`/splat`）。
- `local/`：本地版。`python3 local/server.py` 读 gpsd，提供 `/pos` 与 `/tts`，并正常返回页面静态资源。

## 验证

```bash
node tests/test_gec.mjs
node tests/test_road.mjs
python3 cf/build.py
python3 local/server.py --sim
```

注：页面内含高德 Web 端 Key（已公开在线上页面），请绑域名白名单。
