# web-nav-demo

Linux 车机导航 demo：高德 JS API 2.0 导航（左栏地图/引导/路口放大）+ Three.js 清扫车作业引导 3D 场景（右侧）。

- `cf/` Cloudflare Worker 版，线上 https://nav.randcode.com ；`python3 build.py` 生成 worker.js，`deploy.py` 部署（需 Cloudflare 令牌，见脚本）。
- `cf/splat.html` 高斯泼溅实景演示页（/splat），Spark 渲染示例街道。
- `local/` 本地版，`server.py` 读 gpsd 提供 /pos 与 /tts，浏览器走高德导航。

## 已知问题（待修）
1. 3D 道路应按规划路线折线提前生成：当前实现按前方 320 米中心线采样摆放路面/车道线/护栏/树木/建筑，但未经充分验证，转弯形状、跳变、车道线与护栏贴合需实测修正。
2. 模型贴图已修 flipY=false、罐车朝向已转 180°、橡树换松树；首帧加载遮罩已加。
3. Cloudflare 版 Edge TTS 返回 403（Sec-MS-GEC 旧算法），回退浏览器语音。
4. 路口放大为第二地图实例仿制，高德 Web JS API 无原版路口图/车道数据。
5. 实车未验证：旋转方向、GPS 吸附/偏航、TTS 出声、帧率。

注：index.html 内含高德 Web 端 Key（已公开在线上页面），请绑域名白名单。
