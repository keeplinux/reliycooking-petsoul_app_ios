# 路线 B：原生页面 + Web 3D 孤岛

| 字段 | 内容 |
| --- | --- |
| 决定日期 | 2026-12-17 |
| 分支 | `swiftui-app` |
| 状态 | 第一切片完成：首页 3D 已切到 WKWebView 内的 WebPlanet |
| 旧路线 | [路线 A 全原生规划](SWIFTUI_NATIVE_PLAN.md)（保留为历史，不再是当前计划） |

## 为什么切换

用户查看路线 A 的模拟器结果后判断全原生视觉路线不合适，要求改走路线 B。
早先对三条路线的原始定义见会话记录：B = **原生页面 + Web 3D 孤岛**。

保持不变的约束：

- 登录、母舰、探针、设备配网、局域网控制、OTA、照片、猫咪档案等普通页面继续使用
  SwiftUI；不把整个旧 Capacitor App 塞进 WebView。
- 只有一个 WKWebView 孤岛，用于 3D 星球；不加载 Capacitor/Cordova 运行时，
  不引入 React Native、Flutter 或其他跨平台 UI 框架。
- 设备密钥、WiFi 密码、令牌不写入 Web 页面或日志。
- 真机和模拟器的验证口径分开；没有真机实测就不写“真机通过”。

## 当前架构

```text
RootView（SwiftUI）
└─ HomeView（原生顶部扫码 / 底部探针、母舰）
   └─ PlanetSceneView
      └─ WKWebView
         └─ http://127.0.0.1:<随机端口>/index.html
            └─ WebPlanet/（旧 Web 3D 构建产物）
```

- `PlanetSceneView` 是唯一 `import WebKit` 的 Swift 文件。它维护 loading/ready/error
  状态，向原生无障碍树暴露 `planet.scene` 和 `accessibilityValue`。
- `PlanetWebServer` 是进程内只读 HTTP 服务，监听 loopback，只提供 Bundle 里的
  `WebPlanet/`。使用 HTTP origin 是为了让页面模块、`fetch`、WebGL 纹理和
  localStorage 按生产环境方式工作。端口每次启动随机。
- document start 注入演示账号的 localStorage（id 来自原生登录账号），并强制
  WKWebView 使用 light color scheme；document end 注入 CSS 隐藏 Web 自己的
  header/nav/渐变。原生 HomeView 的浮层保持不变。
- Web 首页的 `[data-testid="planet-preview"]` 的 `data-state` 被轮询，
  `ready` 后更新原生状态；`error`/超时显示原生错误层和重新载入按钮。
- `WebPlanet/` 当前来自旧 Web 工作树的 `dist/`（32 MiB，包含旧 React 整包构建）。
  这是过渡资源：目前只展示 home 的 canvas，Web 的其他 page 没有导航入口。
- `scripts/native/verify-hybrid-island.sh` 检查路线 B 的边界：只有
  `Features/Home/PlanetSceneView.swift` 可以引用 WebKit，Web 文件必须在
  `WebPlanet/`，不得链接 Capacitor/Cordova。`build-simulator.sh` 已改用它。

## 已完成

- 路线 A 的原生页面、测试和数据保留；首页改为 Web 3D 后现有 10 项 UI 测试通过。
- 新增 `testHomeShowsWebPlanetIsland`：等 `planet.scene` 的 value 从 loading 变成
  ready；确认原生母舰入口仍在。
- 模拟器截图与 Playwright 对照；同一 Web 构建在 iOS Simulator 的 Safari 里也明暗偏低，
  并显示更少的高光/材质，说明这是 iOS Simulator WebKit（WebGL 8192 / 26 扩展）与桌面
  Playwright WebKit（16384 / 36 扩展）的能力差异，不是 WKWebView 配置特有。

## 下一步（按优先级）

1. **真机 WebKit 验收**：在 iPhone 13 上确认画面、触控旋转/缩放、首屏时间、FPS、P95、
   内存和发热；当前只测了模拟器。真机签名仍是外部阻塞。
2. **状态桥**：把原生 `devices`、`cats`（以及后续鱼缸/设备）映射到 Web localStorage，
   让 Web 3D 显示原生数据；反过来让 Web 的猫/设备点击能进入原生详情页。
3. **缩小 Web 包**：把 `WebPlanet/` 换成只含 3D home 的专用入口，避免带旧 App 的
   其他页面与 chunk，并记录可复现的构建命令。
4. **生命周期与性能**：进入母舰/探针后暂停或保活 WebGL；避免每次返回首页都重新载入；
   测量 WebView 内存和多开风险；给 loading 超时和重试补 UI 测试。
5. **清理路线 A 遗留**：决定是否移除首页遗留的 Metal 渲染资源、保留哪些测试；
   在清理前不要让两条 3D 路径互相混淆。

## 验收门禁

- 新增/修改 Swift：`scripts/native/build-simulator.sh`（含 hybrid island 检查）通过。
- App 测试：完整 `xcodebuild test` 通过；不靠不相关 UI 测试替代 `testHomeShowsWebPlanetIsland`。
- Swift 包测试保持通过。
- UI/Web 改动要在模拟器截图记录，并明确标注“模拟器”或“真机”。
- 真机与真实设备联调未通过前，不宣称达到目标图示画质或性能。
