# web-nav-demo

Linux 车机导航 demo：高德 JS API 2.0 导航（左栏地图/引导/路口放大）+ Three.js 清扫车作业引导 3D 场景（右侧）。

## 架构与版本说明

仓库只有一套导航应用源码，`shared/` 是唯一的功能实现，包含导航、3D 道路、语音、样式和素材。目录中的两个运行目标用于不同场景：

- `local/` 是开发与 GPS 实机调试入口。`python3 local/server.py` 读取 gpsd，提供 `/pos`、`/tts` 和静态资源。
- `cf/` 是生产发布入口。`cf/index.html` 引用同一套 `shared/` 代码，`python3 cf/build.py` 将页面和资源打包成被 `.gitignore` 忽略的 `cf/worker.js`，再由 `cf/deploy.py` 发布到 Cloudflare Worker。

因此 `local` 与 `cf` 不是两套产品，也不是两个代码版本。它们只在定位来源和静态资源服务方式上不同。`shared/version.js` 中的版本号只是页面显示的构建标识，修改后由本地页和 Cloudflare 构建共同使用。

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
