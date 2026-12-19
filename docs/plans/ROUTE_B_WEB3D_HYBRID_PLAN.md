# 路线 B：原生页面 + Web 3D 孤岛

| 字段 | 内容 |
| --- | --- |
| 决定日期 | 2026-12-17 |
| 分支 | `swiftui-app` |
| 状态 | 路线 B 实现与模拟器验收完成（round30 汇总）；2026-12-18 补完状态桥、资产裁剪与路线 A 清理（round31）；iPhone 13 真机验收完成（round32），待用户决定合并 |
| 旧路线 | 路线 A 与路线 C 已按用户决定彻底删除（2026-12-19） |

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
- `WebPlanet/` 由 `scripts/native/build-web-island.sh` 从本工作树 Web 源码重建：
  `npm ci`（如缺）→ `tsc -b` → Vite build 到 `.build/web-island-build` → rsync 到
  `ios-native/WebPlanet`。仍是包含旧 React 整包页面代码的过渡资源；目前只展示 home
  的 canvas，Web 的其他 page 没有导航入口。
- `scripts/native/verify-hybrid-island.sh` 检查路线 B 的边界：只有
  `Features/Home/PlanetSceneView.swift` 可以引用 WebKit，Web 文件必须在
  `WebPlanet/`，不得链接 Capacitor/Cordova。`build-simulator.sh` 已改用它。

## 已完成

- 路线 A 的原生页面、测试和数据保留；首页改为 Web 3D 后 App 单元 21 项、UI 测试 15 项通过。
- 新增 `testHomeShowsWebPlanetIsland`：等 `planet.scene` 的 value 从 loading 变成
  ready；确认原生母舰入口仍在。
- `PlanetWebSeed`：把当前原生账号、设备记录和猫档案写成按账号作用域的 Web
  localStorage 快照（不含 IP、SSID、令牌）。模拟器日志确认 seed 后 pets 数组含
  `Mochi`、无设备时设备数组为空、Web metrics 的 `residentCount` 为 1。
  原生猫用 Web 的 legacy `model` 字段和 `coat.solid` 基础色映射；
  `companionModel` 支持 solid coat，将非脸部网格克隆后按基底色着色。
  脸部五官保留默认色，原生花纹/毛发/绘制几何仍未映射。
- 模拟器截图与 Playwright 对照；同一 Web 构建在 iOS Simulator 的 Safari 里也明暗偏低，
  并显示更少的高光/材质，说明这是 iOS Simulator WebKit（WebGL 8192 / 26 扩展）与桌面
  Playwright WebKit（16384 / 36 扩展）的能力差异，不是 WKWebView 配置特有。
- 已补 `scripts/native/build-web-island.sh` 并从本工作树源码重建 `WebPlanet/`；
  重建后 `testHomeShowsWebPlanetIsland` 通过。
- Web 3D 点击桥：`src/views/PlanetPreview.tsx` 的 `openPartner` 检测到
  `window.webkit.messageHandlers.planetBridge` 时，不发 Web 自己的导航，而是发出
  `{kind,id}`；Swift `PlanetWebTarget` 解码后，HomeView 打开原生猫咪档案或局域网
  控制页（`newPet` 打开新建猫档案）。新增
  `testHomeWebPlanetPickOpensNativeDevice`：在 402×874 viewport 点击 Web 投影的
  水舱位置，断言出现原生“局域网控制”和缺少凭据页。Playwright 复现也确认点击水舱
  只发出 `{"kind":"device","id":"dev-UI-TEST-0001"}` 且 Web 主页面保持不变。
- 生命周期：`HomeView` 作为 NavigationStack 根视图保留同一 WebView，原生页面压栈再返回时
  `planet.scene` 仍为 ready，不重新加载（新增 UI 测试）。`app.path.isEmpty` 驱动 isActive；
  隐藏时经 `silifield-native-activity` 事件暂停 Web 控制器 rAF，恢复时继续。
  Playwright 验证暂停后 `simulationTime` 基本不前进（约 0.1s 的在途帧），恢复后继续。
  页面 ready 前只记录 active，待 ready 后再发事件，避免加载时阻塞原生导航。
- 首次 ready 时采样到 Web metrics 的 `fps` 约 2（模拟器、加载刚结束的瞬间）；
  `-planet-metrics` 在约 45 秒后的稳态采样为 28 fps、P95 45–47 ms、232–250 calls、
  约 271 万三角形、132 geometries、16 textures、loadedBytes 14,941,127。
  host `ps` RSS 约 App 65–70 MiB、WebContent 110–134 MiB。以上为 iPhone 17
  Simulator 数据，不是真机；没有做长期泄漏趋势。
- 资源去重：路由 B 的 target 不再把 `public/planet-preview` 作为第二份资源复制，
  星球资产只在 `WebPlanet/planet-preview` 里有一份。Debug simulator
  `.app` 从 77 MiB 降到 50 MiB（约省 27 MiB，实测目录大小）。
- 切后台/前台：新增 UI 测试，Web 3D ready 后按 Home 再激活，`planet.scene` 仍在
  20 秒内 ready；Playwright 点击主猫投影位置确认发出 `{"kind":"pet","id":"cat-mochi"}`。
- 加载失败/重试：DEBUG 参数 `-planet-web-fail-once` 模拟首次加载失败，新增 UI 测试
  验证 value=error、原生错误标题/说明/“重新载入”按钮，点击后重试到 ready。
- 专用 3D Web 入口：`native-home.html` / `src/nativeHome.tsx` 只挂载 `PlanetPreview`
  和最小 `AppContext`，不再静态加载完整旧 Web App 的页面；`SILIFIELD_NATIVE_HOME=1`
  由 `build-web-island.sh` 使用。JS 资源约 1.7→1.0 MB，`WebPlanet/` 约 31→30 MB
  （`planet-preview` 23 MB 仍占大头）。Playwright 验证专用入口 ready、residentCount 2、
  设备点击仍发 `{"kind":"device","id":"dev-UI-TEST-0001"}`。
- 带一只 solid-coat 猫（通过 UI 测试真实创建）的模拟器采样为 28–29 fps、
  P95 47–49 ms、triangles 2.76–2.83M、RSS 约 73/136 MiB，相对无猫基线无明显回退。
- `Release`/`iphoneos`/arm64 未签名编译通过（45 MiB，二进制不含 DEBUG 启动参数）；
  仍未安装真机。
- 状态桥补全（2026-12-18）：原生六种预设毛色不再用纯色贴片，而是写入完整 Web `coat`
  （studio 资产、品种、体型、毛发参数），奶糖/乌云踏雪/炭灰另带 `preset` 调色；星球按
  品种花纹和毛发渲染，`coat.solid` 与旧 `model` 保留作回退。设备 `online` 只在最近 90 秒
  内收到过局域网回执时为 true，`flowEnabled` 来自同一回执；控制页把实时状态回写 AppModel。
  新增 `testHomeWebPlanetPickOpensNativeCat`：DEBUG 参数 `-seed-demo-cat` 与
  `-planet-cat-pick` 让 UI 测试读取行程猫的实时投影坐标后点击，断言打开原生“猫咪档案”。
- 资产裁剪（2026-12-18）：`build-web-island.sh` 在构建后按引用检查删除孤岛用不到的
  `cat-templates`（约 1.0 MB）和 `clips`（约 76 KB），`WebPlanet/` 约 30→29 MB；
  字体、产品图标和品牌图标仍被 CSS/JS/index.html 引用，保留。
- 路线 A 清理（2026-12-18，用户决定彻底删除）：`Silifield/Rendering/` 六个 Swift、
  `PlanetShaders.metal` 和 `PlanetRenderingTests.swift` 已删除，工程由 project.yml 重新生成。
- 回归修复（2026-12-18）：`PlanetWebSeed` 的 `referenceDate` 曾参与相等性与哈希，
  导致 `HomeView` 每次重绘都重建 WebView（返回首页回到 loading、导航变慢、键盘焦点丢失）；
  现在时钟与新鲜度窗口不参与 seed 身份，并新增单元测试固定该行为。
- 真机取证准备（2026-12-18）：`-planet-metrics` 除了 `os.Logger` 之外，还把同一份采样
  （含热状态与 App 物理内存）写入 Documents 的 `planet-metrics.jsonl`，可用
  `scripts/native/pull-device-metrics.sh` 从已配对设备拉回。
- iPhone 13 真机验收（2026-12-18，round32）：签名团队 `4C6Q94KQJN`、指定设备目标构建并安装成功；
  真机 UI 用例 16 项 0 失败；95 秒基线 FPS 中位 22、P95 中位 51 ms、App 物理内存 19.9–20.9 MiB；
  冷机 5 分钟长测 FPS 中位 20、P95 中位 52 ms、内存 26.06–26.50 MiB 持平、热状态 0→1→2、
  `contextRestoreCount` 0；首屏 ready 约 1.7 秒。猫点击用例按“只改 DEBUG 探针并重验”通过，产品拾取行为未改。
  WebContent / GPU 进程内存工具读不到，未测。

## 下一步（按优先级）

1. **真机 WebKit 验收（round32 已完成）**：画面、触控旋转/缩放、首屏时间、FPS、P95、
   App 进程内存、发热与 5 分钟长测均已在 iPhone 13 上实测，结果见
   [round32](../verification/ios-native/2026-12-18-round32.md)。剩余缺口：WebContent / GPU
   进程内存没有工具可读；真机帧率低于模拟器基线（中位 22 vs 28 fps），是否降档由用户决定。
2. **状态桥**：预设花纹、毛发、设备在线与流动水字段、猫点击端到端 UI 已补完（round31）。
   仍缺手绘 CatCoat 几何映射（原生没有该数据）。
3. **剩余 Web 资产**：猫模板与片头图已裁剪（WebPlanet 约 30→29 MB）。字体、产品图标、
   品牌图标仍被引用；`planet-preview` 23 MB 仍占大头。
4. **生命周期与性能**：隐藏时暂停 rAF、返回不重载已接入；模拟器稳态 FPS/P95 与进程内存
   已采样；切后台/前台 UI 测试已通过。失败/重试 UI 测试已通过；90 秒超时路径仍未自动 UI 测试。
   仍需真机、多开风险、长期内存趋势。
5. **路线 A / C 清理**：路线 A 与路线 C 的全部代码、规划文档、工作树与历史门禁均已按用户决定彻底删除（2026-12-19），路线 B 为唯一主线。

## 验收门禁

- 新增/修改 Swift：`scripts/native/build-simulator.sh`（含 hybrid island 检查）通过。
- App 测试：完整 `xcodebuild test` 通过；不靠不相关 UI 测试替代 `testHomeShowsWebPlanetIsland`。
- Swift 包测试保持通过。
- UI/Web 改动要在模拟器截图记录，并明确标注“模拟器”或“真机”。
- 真机与真实设备联调未通过前，不宣称达到目标图示画质或性能。

## 记录

- [第一切片：首页 3D 换 WKWebView](../verification/ios-native/2026-12-17-round18.md)
- [原生账号/设备/猫快照注入](../verification/ios-native/2026-12-17-round19.md)
- [可复现 WebPlanet 构建](../verification/ios-native/2026-12-17-round20.md)
- [Web 3D 点击回到原生页面](../verification/ios-native/2026-12-17-round21.md)
- [返回保留与隐藏时暂停](../verification/ios-native/2026-12-17-round22.md)
- [Web 3D 性能基线与手势验证](../verification/ios-native/2026-12-17-round23.md)
- [去重 planet-preview 资源](../verification/ios-native/2026-12-17-round24.md)
- [原生毛色到 Web solid coat](../verification/ios-native/2026-12-17-round25.md)
- [后台/前台恢复与猫点击桥验证](../verification/ios-native/2026-12-17-round26.md)
- [Web 3D 加载失败与重试 UI 验证](../verification/ios-native/2026-12-17-round27.md)
- [带猫性能与 unsigned arm64 Release 构建](../verification/ios-native/2026-12-17-round28.md)
- [只含 3D home 的专用 Web 入口](../verification/ios-native/2026-12-17-round29.md)
- [实现与模拟器验收汇总](../verification/ios-native/2026-12-17-round30.md)
- [状态桥、资产裁剪与路线 A 清理](../verification/ios-native/2026-12-18-round31.md)
- [iPhone 13 真机验收](../verification/ios-native/2026-12-18-round32.md)
- [3D 无损减负与热状态联动真机验收](../verification/ios-native/2026-12-19-round33-perf.md)
