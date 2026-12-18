# Silifield iOS App（路线 B）

2026-12-17 路线调整：用户判定路线 A（全原生 3D）目前效果不合适，改为
**路线 B：原生 SwiftUI 页面 + Web 3D 孤岛**。原生登录、母舰、探针、设备、
局域网、OTA、照片和猫咪档案页面保留；首页 3D 星球暂时由 WKWebView 运行既有
Web 3D 资产。路线 A 的 Metal 渲染代码与测试已于 2026-12-18 删除（历史在 git 里）。

路线 B 规划见 [ROUTE_B_WEB3D_HYBRID_PLAN.md](../docs/plans/ROUTE_B_WEB3D_HYBRID_PLAN.md)；
路线 A 的 [SWIFTUI_NATIVE_PLAN.md](../docs/plans/SWIFTUI_NATIVE_PLAN.md) 保留作历史记录。

## 当前工程

| 项目 | 当前值 |
| --- | --- |
| Xcode | 26+（本机 27.2） |
| 最低系统 | iOS 16 |
| Bundle ID | `com.pawlink.silifield.dev`（个人测试用临时身份，与旧 App 并存） |
| 工程文件 | XcodeGen 从 [project.yml](project.yml) 生成 |
| Swift 版本 | 6.0，严格并发检查 |
| 第三方运行依赖 | 无，先用 Apple 框架（扫码使用 VisionKit / AVFoundation / Core Image） |
| 3D | 路线 B：首页进入 WKWebView 内的 WebPlanet 3D 孤岛；原 MetalKit 画面已删除 |

原生工程与旧 `ios/` Capacitor 工程并行存在。旧工程继续作为行为、视觉和协议参照；
路线 B 只把旧 Web 的构建产物作为 `WebPlanet/` 资源放入本 target，由唯一的
`WKWebView` 孤岛加载。`public/planet-preview` 不再作为重复资源复制，星球资产只在
`WebPlanet/planet-preview` 里有一份（App 包因此少约 23 MiB）。

## 路线 B 当前状态

- `PlanetSceneView` 现在是 `WKWebView`；原生 `HomeView` 的顶部扫码和底部探针/母舰浮层
  保持不变，所有非首页页面仍走 SwiftUI。
- `PlanetWebServer` 在 127.0.0.1 的随机端口上只读提供 App Bundle 里的 `WebPlanet/`；
  页面所需模块、`fetch` 和 localStorage 都有正常的 HTTP origin。它是进程内服务，
  不启动外部服务器。
- `WebPlanet/` 现可由 `scripts/native/build-web-island.sh` 从本工作树的 Web 源码
  重新生成：缺少 `node_modules` 时先 `npm ci`，运行 `tsc -b` 和 Vite build 到
  `.build/web-island-build`，再 rsync 到 `ios-native/WebPlanet`。路线 B 构建设置
  `SILIFIELD_NATIVE_HOME=1`，以 `native-home.html` / `src/nativeHome.tsx` 为专用入口：
  只挂载 `PlanetPreview` 和最小 `AppContext`，不再静态 import App.tsx 的其它页面；
  构建后 `native-home.html` 改名为 `index.html`。JS 资源从约 1.7 MB 降到约 1.0 MB，
  `WebPlanet/` 约 31→30 MB（其中 `planet-preview` 23 MB）。
- 在 document start 写入账号和当前原生设备/猫档案的快照（按账号 id 作用域），
  Web 首页不需要再登录；document end 注入 CSS 隐藏 Web 自己的顶/底导航和渐变，
  避免与原生浮层重复。快照不包含 IP、SSID、令牌或密码。
- Web 页的 `data-state` 通过 WKWebView JavaScript 探测，映射到 loading/ready/error；
  loading 显示原生进度层，失败可点“重新载入”。页面内原有错误层仍在。
- 首页 WebView 会在原生页面压栈时保留：返回首页后不会重新加载，`testHomeWebPlanetRemainsReadyAfterNativePage`
  验证返回时仍是 ready。`app.path` 非空时向 Web 发 `silifield-native-activity` false，
  Web 的 `PlanetPreview` 监听事件并调用 `controller.setActive(false)` 取消 rAF；
  返回首页发送 true 恢复。页面尚未 ready 时只记录 active 状态，ready 后再同步，
  避免加载期间 evaluateJavaScript 影响原生导航。
- `PlanetWebSeed` 写入 `pet-smart-app:account`、按账号作用域的 `devices-v3` 和 `pets`。
  原生 `DeviceRecord` 映射为 Web `dev`/`bound` 设备：`online` 只在最近 90 秒内收到过
  局域网状态回执时为 true，不再写死；`flowEnabled` 来自同一份回执；MAC 原生未保存、
  SSID 按隐私边界不写入。`CatProfile` 现在映射完整的 Web `coat`：studio 资产、品种、
  体型和毛发参数，奶糖/乌云踏雪/炭灰另带 `preset` 调色；星球按品种花纹和毛发渲染，
  `coat.solid` 与旧 `model` 字段保留作回退。手工毛色绘制几何仍未映射（原生没有该数据）。
  Web 的 `openPartner` 在检测到 `window.webkit.messageHandlers.planetBridge` 时不再打开
  Web 自己的详情页，而是把 `{kind,id}` 发回原生；水舱打开 SwiftUI 局域网控制页，
  猫打开原生猫咪档案（`newPet` 打开新建页）。
  seed 改变时 `HomeView` 通过 `.id(seed)` 重建 WebView，加载新快照。
- 目前已在模拟器验证：`home` 3D 首屏 ready、原生探针/母舰入口可点、Web 3D 节点可达。
  seed 后 Web localStorage 有 Mochi 的 pets 数组，Web metrics 的 `residentCount` 为 1；
  未设备时 Web 不再显示旧默认饮水舱（初始画面因此变化）。
  桌面 Playwright WebKit 截图明亮；同一构建在 **iOS 模拟器 WebKit / Safari** 中都会更暗、
  高光/材质更少（iOS 17/18 WebKit 的 WebGL 能力低于桌面 27.2）。两者都是
  `WebKit WebGL`，但 iOS Simulator 的 `MAX_TEXTURE_SIZE` 是 8192、扩展数为 26，
  桌面 Playwright 是 16384 / 36。真机 iPhone 13 的 WebKit 画质和帧率尚未验证。
- `testHomeWebPlanetAcceptsOrbitAndPinch` 验证 Web 3D ready 后左滑和双指放大仍保持
  ready，原生母舰入口仍存在。
- `testHomeWebPlanetSurvivesBackgroundAndForeground` 验证 Web 3D ready 后按 Home
  切后台再激活，`planet.scene` 仍在 20 秒内回到 ready，原生母舰入口仍存在。
- `testHomeWebPlanetShowsFailureAndRetries` 用 DEBUG 的 `-planet-web-fail-once`
  让首次加载失败，验证原生错误层“Web 3D 星球没有加载成功”、value=error 和
  “重新载入”按钮；点击后带同一 planetBridge 的 WKWebView 重试到 ready。
- 模拟器稳态基线（iPhone 17 Simulator、`-planet-metrics`、Web 3D home）：
  约 28 fps、P95 45–47 ms、232–250 calls、约 271 万三角形、132 geometries、
  16 textures、loadedBytes 14,941,127（约 45 秒后连续采样）。
  同期 host `ps` RSS 约 App 65–70 MiB、WebContent 110–134 MiB；未做长期泄漏趋势。
- 带一只 solid-coat Mochi（`residents=1`）的模拟器采样：28–29 fps、P95 47–49 ms、
  230–248 calls、约 276–283 万三角形、RSS 约 73 / 136 MiB；单猫样本未显示明显回退。
- `Release`/`iphoneos`/arm64 未签名编译通过（45 MiB）；Release 二进制中没有
  `planet-metrics` / `planet-web-fail-once` 调试参数。未安装运行，真机仍缺签名。
- WKWebView 被 RootView 的深色首页 color scheme 影响过一次；现在孤岛
  `overrideUserInterfaceStyle = .light`，`prefers-color-scheme` 为 light。

## 目录

```text
ios-native/
  Silifield/
    App/            App 入口、导航、账号状态
    DesignSystem/   品牌色、字体、按钮和背景
    Features/       欢迎、首页、探针、母舰、扫码、设备配网、局域网控制、猫咪档案
    Platform/       CoreBluetooth 传输适配
    Resources/      App 图标、品牌标志、汇文明朝字体
  Packages/
    SilifieldCore/  账号、设备记录、二维码身份和 WiFi 规则
    DeviceProtocol/ AES-GCM 信封、分片和帧重组
    DeviceLink/     BLE 抽象、配网状态机、WiFi 扫描与回执校验
    DeviceLAN/      局域网凭据 Keychain、挑战握手与控制回执校验
  Tests/
    SilifieldTests/ App 状态、设备记录、扫码解码与品牌字体测试
```

## 命令

```sh
# Xcode 工程（提交的工程由 project.yml 生成）
cd ios-native && xcodegen generate

# 包测试（不启动 App）
swift test --package-path ios-native/Packages/SilifieldCore
swift test --package-path ios-native/Packages/DeviceProtocol
swift test --package-path ios-native/Packages/DeviceLink
swift test --package-path ios-native/Packages/DeviceLAN

# 从本工作树 Web 源码重建 WebPlanet（会替换 ios-native/WebPlanet）
scripts/native/build-web-island.sh

# 模拟器构建 + 路线 B 混合孤岛检查
scripts/native/build-simulator.sh

# 真机签名构建 + 孤岛检查（需要 IOS_DEVELOPMENT_TEAM）
IOS_DEVELOPMENT_TEAM=<团队> scripts/native/build-device.sh

# 安装到已配对的 iPhone（参数或 IOS_DEVICE_ID）
scripts/native/install-device.sh <设备标识>

# App 单元测试（iOS 模拟器）
xcodebuild -project ios-native/Silifield.xcodeproj -scheme Silifield \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  -derivedDataPath .build/native-ios test
```

App 测试包含真实 Keychain 存取，模拟器必须使用 Xcode 的 “Sign to Run Locally” 签名；
不要给这条测试命令传 `CODE_SIGNING_ALLOWED=NO`。构建脚本仍可无签名构建，并检查只有
`Features/Home/PlanetSceneView.swift` 可以引用 WebKit、Web 资源只在 `WebPlanet/`。

真机测试需要 Xcode 的个人团队签名，不把 Team ID、证书或描述文件写入仓库。
`scripts/native/build-device.sh` 需要 `IOS_DEVELOPMENT_TEAM`，`scripts/native/install-device.sh`
需要设备标识（参数或 `IOS_DEVICE_ID`）。工程里已没有 `.metal` 源码。

Debug 构建的启动参数：

- `-reset-account`：清除本机演示账号和本机设备记录。
- `-demo-account`：以本机演示账号启动。
- `-start-route mothership|probe|scan`：直接进入对应页面。
- `-seed-demo-device`：写入一条 `UI-TEST-0001` 设备记录，只用于母舰界面测试。
- `-lan-preview`：仅 DEBUG，且只配合 `-seed-demo-device`；用本地示例数据看局域网控制界面，
  不建立局域网连接，界面会持续标注“界面预览”。不能用于验收真实设备。
- `-planet-metrics`：仅 DEBUG；Web 3D ready 后每 2 秒通过 `os.Logger` 记录
  fps、P95、calls、triangles、geometries、textures、loadedBytes、residents 和 active，
  便于采集路线 B 的 Web 3D 性能；不写入用户数据。
- `-planet-web-fail-once`：仅 DEBUG；第一次 Web 3D 加载由 Coordinator 模拟失败
  （1 秒内显示原生错误层），点“重新载入”后按正常 URL 重新加载。用于错误/重试 UI 测试。

## 当前阶段

- 已完成：M0 工程骨架、欢迎/首页/探针/母舰页面、原生扫码、原生饮水舱配网界面、
  本机设备记录、局域网控制界面、固件升级界面、监控照片抓拍、简化猫咪档案、
  AppModel 本机演示登录。
- 已通过：设备协议 AES-256-GCM 与 Node 独立实现的固定向量对照；18 字节分片和
  2048 字节限制对照；QR 机身身份解析、相机不可用时的相册二维码识别；BLE 配网状态机
  与 CoreBluetooth 传输层的桩测试；配网流程状态机、设备记录账号隔离和持久化测试；
  LAN 挑战/回执验证、Keychain 凭据读写、控制模型串行队列/轮询/失败重试测试；
  OTA 签名包校验、升级传输/取消/COMMIT 结果未知、升级模型进度/重启确认/重新查询测试；
  照片清单/分段解析、顺序拼装、RGB565 RLE 解码和照片模型状态测试；
  液位、饮水流量、饮水量和设备累计字段的范围校验及缺失字段延续测试；
  猫咪档案的账号隔离、名称限制、创建/更新/删除/切换账号测试；
  AppModel 持久化和品牌字体加载测试；
  母舰进入控制页、缺少凭据说明和 DEBUG 控制预览
  （含本地示例监控照片抓拍和清单选择）的 UI 测试。
- 路线 B 新增 `PlanetWebSeedTests` 3 项（账号/设备/猫映射和 seed 隐私边界）和
  `PlanetWebBridgeTests` 1 项（planetBridge 消息解析）；App 单元测试共 21 项。
- 路线 B 已替换首页 3D：原生页面继续用 SwiftUI，3D 星球由 WKWebView 里的
  `WebPlanet` 渲染。模拟器首次 ready 约 6–10 秒；Loading/Error 有原生覆盖层。
  当前 Web 3D 只显示旧 Web `home` 的 canvas，Web 自己的导航被 CSS 隐藏；原生账号、
  设备和猫咪快照会写入 Web localStorage；点击 Web 水舱/猫通过 planetBridge 回到原生
  页面（水舱→局域网控制，猫→猫咪档案）。完整路线和限制见
  [ROUTE_B_WEB3D_HYBRID_PLAN.md](../docs/plans/ROUTE_B_WEB3D_HYBRID_PLAN.md)。
- 路线 A 的 Metal 场景验证（478 draw、约 187 万三角形、模拟器约 60 fps / P95 17.3 ms）
  已随代码删除，只在 git 历史与本行记录中保留。
- 已接入：VisionKit 实时扫码（A12 及以上）、PhotosPicker 相册选图、Core Image 静态二维码识别；
  识别结果现在可以直接进入“连接并配网”流程。
- 已接入设备通道：`DeviceLink` 包完成自动发现、INFO 身份与
  challenge 校验、加密 WiFi 扫描、AES-GCM 配网请求、加密回执校验、失败映射和超时；
  `CoreBluetoothTransport` 提供扫描、连接、特征读写、通知和断线清理。
  配网页覆盖连接步骤、WiFi 扫描/选择/手动输入、密码显示切换、配网进度、失败重试和成功回执；
  成功后只把产品、SN、SSID、IP、时间和 RSSI 写入账号隔离的本机设备记录，并显示在母舰。
  配网成功另将局域网 IP 与 32 字节设备令牌写入系统 Keychain（账号+SN 隔离、仅本设备可用），
  移除设备时清理对应 Keychain 项。设备记录本身仍不含令牌。
  当前原生配网只开放给饮水舱；扫码识别到的其他产品会提示后续接入。
- 已接入局域网控制：母舰的设备卡片可以进入“局域网控制”页。页面前台每 2 秒读取一次状态，
  显示净水箱/污水箱、清水泵、流动水、排水阀和灯光，并提供加水 10 秒、流动水、排水阀、
  换水（排水 60 秒后加水 20 秒）和灯光模式控制。指令与轮询共用串行队列，不并发、不自动重发；
  断线或无效回执会停止轮询并要求重试，打开排水阀和启动换水前有确认。缺少凭据时说明需要
  重新扫码配网，不会显示假连接。底层仍是每次请求独立挑战的 AES-GCM 请求，9 秒超时，
  经 `NWConnection` 的 Wi-Fi 直连接口发送；Keychain 凭据只按账号和设备使用。
- 已接入运行数据：当设备上报时，控制页显示净水液位、污水液位、饮水流量、今日/累计饮水量、
  饮水次数、距上次饮水时间、24 小时饮水柱状趋势，以及加水/排水/换水/流动水的设备累计次数
  和时长。无效字段按旧固件契约单独丢弃；设备偶尔省略的累计计数和小时趋势沿用上次有效值。
- 已接入猫咪伙伴（简化档案版）：母舰的“猫咪伙伴”现在显示数量、猫咪卡片和“迎接新伙伴”
  入口。可以给猫取名（最多 16 个字）、选择公/母和 6 种毛色（奶糖、蓝白、乌云踏雪、三花、
  橘猫、炭灰），用 Native SwiftUI 绘制头像实时预览；可编辑或移除，档案按账号保存在本机。
  这不是原版 3D 猫咪工坊：捏脸、毛色绘制、毛发和星球上的伙伴生活尚未接入。
- 真机边界：模拟器能走到真实 `CoreBluetoothTransport` 并正确显示“不支持蓝牙配网”，
  但真机 BLE 扫描、连接、WiFi 扫描、配网回执和成功登记仍未验证。CoreBluetooth 适配器
  目前只有编译检查和引擎的 fake 外设测试，没有硬件验收；`NWConnection` 局域网通道也
  只通过编译和 fake channel 协议测试，没有真机局域网联调。控制页的布局和交互由 DEBUG
  `-lan-preview` 的本地示例数据走过 UI 测试；这不代表已经收到过真实回执。
- 已接入固件升级流程：控制页在设备报告 OTA 能力时显示当前构建和升级入口。升级页用系统
  文件选择器选择 `.waterota`，在本机验证签名、板型、构建号和大小后显示确认页；确认后
  显示传输进度、允许 COMMIT 前取消；COMMIT 后不再宣称成功，而是轮询设备，只有读到目标
  构建号且 `confirmed == true` 才显示升级成功，90 秒未确认则进入“等待确认”并可重新查询。
  升级期间控制页暂停轮询并禁用关闭/下滑；进入后台会中断上传阶段（COMMIT 已发出则结果未知）。真实 iPhone 升级、
  文件选择权限、42832 端口通道和重启/回退仍未验证；OTA 界面也尚未加入自动化 UI 测试。
- 已接入监控照片抓拍（简化版）：设备状态带 `photos: true` 时，控制页出现“监控照片”入口；
  暂停状态轮询后打开照片页。点“抓拍监控照片”会发一条不带 id 的 `photo` 指令，
  再按 id 和递增 index 读取后续分段，逐段校验 id、尺寸、总数和顺序；最多 328 段
  JPEG（640×480、128 KiB）或 32 段 RGB565-RLE（320×240）。JPEG 用 UIKit 解码，
  RGB565-RLE 在 `DeviceLAN` 中解成 RGBA 后显示；照片只在本机显示，不上传。
  抓拍中禁止关闭/下滑，可取消（等待当前分段回执后停止），进入后台会取消。
  照片页还会读取设备 `photoList` 清单（最多前 32 项，跳过坏项），显示开机时长、尺寸和
  字节数，可手动刷新；点选清单项会按 id 读取设备已有照片，而不是重新抓拍。
  **尚未接入真实设备联调、缩略图预览和保存到相册**。
- 未开始：OTA 真机联调、真实设备照片联调、照片缩略图/相册保存、语音、
  完整 3D 猫咪工坊（捏脸/毛色绘制/毛发）
  与星球伙伴接入，以及其他业务。
