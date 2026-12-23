# 交接说明：web-nav-demo

仓库：https://github.com/dota2015/web-nav-demo
线上：https://nav.randcode.com （Cloudflare Worker `gps-nav`，自定义域名）
实景演示页：https://nav.randcode.com/splat

## 目标
Linux 车机导航 demo，个人学习/演示、非商用。版式照清扫车作业引导系统：左栏班次/统计/小地图/剩余里程/ETA/模拟行驶；右栏速度圈、清扫状态、引导卡、视角切换、路况/卫星/语音、进度条、底部工具栏。

## 结构
- `shared/`：`cf/` 与 `local/` 共用。`nav-app.js` 导航与 3D，`nav-logic.js` 偏航/进度纯逻辑，`nav.css` 界面样式，`road-math.js`，`tts-gec.mjs`，以及 `img/`、`tex/`、`models/`、`three.min.js`、`surround.mp4`。
- `cf/`：Cloudflare Worker 版。`index.html`、`splat.html`、`worker-template.js`、`build.py`（从 `shared/` 内嵌页面与素材生成 `worker.js`）、`deploy.py`。
- `local/`：本地版。`server.py` 读 gpsd 或 `--sim`，提供 `/pos`、`/tts`、`/config.js`，静态页在 `local/`，素材从 `shared/` 读取。

手机只支持横屏。竖屏显示「请横屏使用」遮罩，转到横屏后自动消失并触发地图与 Three.js resize。桌面端保持左右分栏。

## 高德密钥
仓库不再保存高德 Web Key 和安全密钥。页面加载 `/config.js`，读取 `window.__NAV_CONFIG__ = { amapKey, amapSecurityCode }`。
- 本地：`.env` 或环境变量 `AMAP_KEY`、`AMAP_SECURITY_CODE`。`.env` 已加入 `.gitignore`，示例见 `.env.example`。
- Worker：从 `env.AMAP_KEY`、`env.AMAP_SECURITY_CODE` 读取；缺失时 `/config.js` 返回明确错误，页面提示配置密钥。
线上 Worker 与本地运行都需要重新配置密钥，并继续给高德 Key 绑域名白名单。

## 导航功能现状
高德 JS API 2.0；道路吸附 35 米；模拟行驶一键启动。路口放大仍是第二地图实例，距转弯 300 米内显示。
偏航重规划失败后按 5s → 10s → 20s → 30s 冷却，成功播报 15 秒内去重。GPS 尚未吸附上路线时（含本地 `--sim` 直线轨迹、只选了目的地但未点模拟行驶）不触发偏航重规划。GPS 模式下航位推算略超前时，小幅回退会原地等待，避免车标倒车；只有大幅回退才重定位。

## 3D 场景
Three.js 前视场景，道路按规划路线中心线挤出。路线先做拐角圆角再等距采样，路面、人行道、路缘和护栏共用同一套平滑法线，护栏与路缘为连续挤出带。车道线画在与路面同顶点的贴地图层上。树、楼、灌木、路灯在路线加载时按固定里程预生成，并用整条路线净空检测避免穿模；行驶中只做坐标变换，不重排位置。模型与贴图在 `shared/models`、`shared/tex`。贴图 `flipY=false`，罐车 `rotation.y=PI`。

行驶中道路窗口按里程滑动重建，景物用 InstancedMesh 分块放置，近处松树、远处锥形树。高德地图跟随与 HUD 做了节流。版本号见 `shared/version.js`，页面左上角班次栏显示。

## TTS
Cloudflare 版 Edge TTS 已改为 Sec-MS-GEC v2（CS64 + SHA256），`tests/test_gec.mjs` 用固定时间戳向量校验。失败时回退浏览器语音，队列只保留最新一条。本地 edge-tts 仍取决于运行环境能否连通微软接口。

## 仍待实车验证
500/200/40 米播报时序、车机帧率、`ROT_SIGN=-1`、真实 GPS、坐标转换、掉头/立交/平行辅路吸附、路况图层。

## 部署
配置 Worker 密钥后执行 `python3 cf/build.py`，再 `cf/deploy.py` 上传。改完页面或 `shared/` 后必须重新 build+deploy。
