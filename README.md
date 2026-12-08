# 数字孪生机房 · 智慧运维中心

Three.js 机房交互大屏，直接加载 v02 GLB，包含16台机柜、2台UPS、2台精密空调。

## 功能

- 点击模型、设备标签、指标或告警，镜头自动聚焦
- 旋转、缩放、全局视角、俯视、自动旋转与全屏
- 空间标签自动避让，设备状态与详情联动
- 多设备模拟告警及解除
- 三档画质与静止时按需渲染

所有运行指标、历史趋势与告警均为明确标注的模拟数据，未连接实际设备。

## GitHub Pages

在仓库 Settings → Pages 中选择 Deploy from a branch，分支 main，目录 / (root)。
`.nojekyll` 保证直接发布静态文件。所有模型、脚本与依赖使用相对路径，支持仓库子路径部署。

推荐电脑浏览器，支持1920×1080、1440×900和1366×768单屏布局。

## 本地预览

在项目目录执行 `python3 -m http.server 8768`，打开 http://localhost:8768。
需要支持 WebGL 2 的浏览器。不需要 npm 或外部 CDN。

## 文件

- index.html：页面结构
- style.css：主题和大屏布局
- app.js：场景、交互与模拟数据
- assets/room-v02.glb：机房模型
- vendor/three：Three.js 0.180.0及许可证
