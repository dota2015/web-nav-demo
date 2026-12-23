# 交接说明：web-nav-demo

仓库：https://github.com/dota2015/web-nav-demo （main，首提交 0681f68）
线上：https://nav.randcode.com （Cloudflare Worker `gps-nav`，自定义域名；账号无 workers.dev 子域名）
实景演示页：https://nav.randcode.com/splat

## 目标
Linux 车机导航 demo，个人学习/演示、非商用，可一直联网，有 GPS 模块。要求逼真、丝滑、不能太像 demo。
版式照清扫车作业引导系统复刻：左栏班次/统计/小地图/剩余里程/ETA/模拟行驶按钮；右栏速度圈、清扫中状态、蓝色引导卡（转向箭头+距离+进入道路）、前视/后视/左视/右视、路况/卫星/语音开关、绿色进度条、底部路段名+完成百分比、工具栏（贴左清扫/贴右清扫可切换并语音播报、ADAS、DMS、设置）。

## 结构
- `cf/` Cloudflare 版（主力）：`index.html` 单文件（导航逻辑 + Three.js 3D 场景内嵌，约 40KB+ 3D 代码在文件末尾）、`splat.html`、`worker-template.js`、`build.py`（把 HTML、img/、tex/、models/、surround.mp4、three.min.js base64 内嵌生成 worker.js，约 7.5MB）、`deploy.py`（Cloudflare API 上传，需令牌，见脚本内说明）、`img/`、`tex/`（Poly Haven CC0 PBR：asphalt_02/leafy_grass/concrete_pavement 的 Diffuse+nor_gl+Rough 512px）、`models/`（mint.gg CC0：oak/pine/tanker 的 GLB + 自写提取器生成的 .bin 量化几何 + .jpg 贴图）、`three.min.js`（0.160.0 全局构建自托管，非 module，无 addons）、`surround.mp4`（环视视频回退，已隐藏）。
- `local/` 本地版：`server.py` 读 gpsd 2947 提供 /pos 与 /tts，监听 127.0.0.1:8000；`index.html` 高德导航；edge-tts，失败回退浏览器语音。车机实车主力是本地版（Cloudflare 版定位走浏览器 geolocation，车机浏览器能否读 GPS 取决于系统是否把 gpsd 喂给浏览器）。

## 导航功能现状
高德 JS API 2.0（脚本必须 v=2.0，v=4.0 时 AMap 未就绪会卡死，已加就绪轮询等待）；darkblue 深蓝夜图、俯仰 55°、3D 建筑；3D 车头朝上、逐帧移动、道路吸附（35 米）、偏航重算、分段语音播报（500/200/40 米）；路线白边+绿色带箭头；搜索目的地（AMap.PlaceSearch，响应慢）；路况/卫星/语音开关；模拟行驶一键启动（无目的地自动规划演示路线，pendingSim）；动画看门狗防 rAF 卡死。
路口放大：高德 Web JS API 无原版路口图/车道数据（那是导航 SDK 能力），现为第二地图实例仿制——距转弯 300 米内右下角弹出、19 级、车头朝上、中心锁转弯点；小窗必须 visibility:hidden 预占位渲染，display:none 会尺寸为 0 黑格子。车道引导/红绿灯/电子眼/隧道推算未做。
index.html 内含高德 Web 端 Key+安全密钥（已公开在线上源码），须绑域名白名单只允许 nav.randcode.com，未确认已绑。

## 3D 场景现状与用户已确认的取向
用户要的是「3D 引擎渲染的实景」（特斯拉 Reality View 味道），不是真实录像、不是低多边形卡通。高斯泼溅实景（Spark + snow-street.spz 示例街道）用户评价「味道对的」，但最终选回 Three.js 渲染，前提是**道路与路线一致：该拐弯就拐弯、该直线就直线**。splat 页保留。
已完成：PBR 路面/草地/人行道、HDR 环境光（PMREM）、夕阳暖光+指数雾、城市剪影、护栏、真实松树模型（橡树团块造型被否，已全换松树）、真实水罐车模型（蓝色，位置偏右曾被路口小窗挡、比例构图待调）、刷盘/警示灯/喷雾/尘土、路上其他车已拿掉、曝光 1.02、阴影收紧、罐体清漆层、车窗物理玻璃、AO 接触阴影贴片。未做：EffectComposer/GTAO/Bloom（需 ES module 版引擎+addons，当前单文件全局构建没有）。
模型加载：自写 GLB 提取器（位置 uint16、法线 int8、UV uint16、索引 uint32，.bin 无对齐填充，JS 侧不要加对齐修正）；贴图必须 flipY=false（glTF UV 原点左上，否则拉花破损）；罐车模型原始朝向与道路相反，已 rotation.y=PI。首帧：视频元素已 display:none + 加载遮罩，模型加载完才显示场景。

## 当前最重要的问题（用户刚指出，未验证修复）
道路生成方式：上一版只取前方单点航向差把整条路弯成单弧，导致左转只显示一个弯、过弯突然变直线、路线跳变；车道线与护栏曾忘记随路弯（护栏原是 420 米直盒子，已改 10 米分段）。
最新提交已改为：按规划路线折线采样前方 320 米中心线（window.__routeAhead，5 米一个采样点、平滑两遍），路面/草地/人行道/边线（bendPlanes 顶点位移）、车道虚线/护栏/路缘石/井盖（movers）、树/房子/路灯/绿篱（scenery）全部按同一中心线摆放（centerAt 插值 + 法向偏移 + 朝向旋转）。**此版本仅做过 JS 语法检查，未做浏览器视觉验证**（云浏览器打开该页反复截图超时/SSL 错误，用户本人浏览器可正常打开）。请优先实测：左转/右转路口形状是否与地图一致、有无跳变、车道线与护栏是否贴弯、房子树木是否在路边、直行是否笔直。

## 其他已知问题
1. Cloudflare 版 Edge TTS 403：微软接口 Sec-MS-GEC 已升级 v2 算法（CS64+SHA256），Worker 仍是旧算法，未移植；页面回退浏览器语音，失败一次后记忆不再重试。本地版 VM 环境连 speech.platform.bing.com TLS 失败（出口代理问题），车机须实测出声（无中文语音包会没声）。
2. 语音队列只进不出，积压旧提示不丢弃；偏航重算后 said 标记重置可能重复播报；off>=3 可能连环重规划（代码审阅发现，未实测）。
3. 未验证：500/200/40 米播报时序、车机帧率、地图旋转方向 ROT_SIGN=-1 是否正确、GPS 实车、坐标转换压路、吸附/偏航、GPS 丢失恢复、掉头/立交/平行辅路吸附、路况图层实效。
4. 页面较重，云浏览器截图经常超时；Lightpanda 无 WebGL 不能验 3D。交付前必须真实浏览器 e2e（用户明确要求），不要把首开验证留给用户。

## 参考过的开源项目（均无现成场景数据可直接用）
- jchacker5/open-tesla-reality-view（MIT）：特斯拉行车记录仪视频 3DGS 重建+Spark 渲染，需自备 splat。
- niconielsen32/open-reality-view（PolyForm 非商用）：Argoverse 2 环视日志重建，离线 0.2fps，世界文件 14-19GB/16 秒。
- R44VC0RP/dashsplat：只跑通作者一辆 Model 3，每分钟驾驶算几小时，viewer 也是 three.js+Spark。
结论：方法都是高斯泼溅重建+Spark 渲染，数据都要自己重建。用户没有清扫车环视视频。

## 部署
cf/build.py 生成 worker.js 后 cf/deploy.py 上传（Cloudflare 主账号，Worker 名 gps-nav，绑 nav.randcode.com）。改完 index.html 必须重新 build+deploy，线上才生效。
