# web-nav-demo

Linux 车机导航 demo：高德 JS API 2.0 导航（左栏地图/引导/路口放大）+ Three.js 清扫车作业引导 3D 场景（右侧）。

- `shared/`：`cf/` 与 `local/` 共用的导航、3D 道路、语音逻辑、界面样式和静态素材。定位源由页面配置区分：Cloudflare 版用浏览器 `geolocation`，本地版轮询 `/pos`。
- `cf/`：Cloudflare Worker 版。`python3 cf/build.py` 按仓库相对路径生成 `cf/worker.js`，`deploy.py` 部署。
- `cf/splat.html`：高斯泼溅实景演示页（`/splat`）。
- `local/`：本地版。`python3 local/server.py` 读 gpsd，提供 `/pos` 与 `/tts`，并从 `shared/` 返回页面静态资源。

手机请横屏使用；竖屏会提示旋转设备。

页面左上角班次栏显示版本号，定义在 `shared/version.js`。本地页和 `python3 cf/build.py` 都会带上同一标识。

## 高德密钥

仓库不再保存高德 Web Key 和安全密钥。页面通过 `/config.js` 读取运行时配置：

- 本地：复制 `.env.example` 为 `.env`，填入 `AMAP_KEY` 与 `AMAP_SECURITY_CODE`；也可直接导出这两个环境变量。
- Cloudflare Worker：在 Worker 上配置同名环境变量 / Secret。缺失时 `/config.js` 会给出明确提示，地图不会加载。

## 验证

```bash
node tests/test_gec.mjs
node tests/test_road.mjs
node tests/test_road_geometry.mjs
node tests/test_nav_logic.mjs
node tests/test_secrets.mjs
python3 cf/build.py
python3 local/server.py --sim
```
