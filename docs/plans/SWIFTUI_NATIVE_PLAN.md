# SwiftUI 全原生重写开发规划

| 字段 | 内容 |
| --- | --- |
| 分支 | `swiftui-app` |
| 创建日期 | 2026-12-17 |
| 基线提交 | `d8590e68832fe29378e09dd1edeb0aea0c2a90b8`（`codex/atk-water`，2026-12-16） |
| 远端集成分支 | `origin/codex/unified-capacitor` @ `122d182bfea07c786311a72886e0a61491639eb1`，比应用基线落后 34 个提交 |
| 定位 | 路线 A：全原生重写；提议作为原生版本的集成分支 |
| 当前状态 | 2026-12-17 已开工：M0 工程骨架；M1 协议核心、原生配网和局域网控制底层；M2 Metal 场景（草叶风动、felt 法线/粗糙度、海洋涌浪与泡沫；模拟器 60 fps、P95 17.3 ms）；扫码→配网→本机设备记录界面已接通；真机 BLE/性能待验证，画质仍低于目标图示 |
| 现状入口 | [docs/STATUS.md](../STATUS.md) |

> 本规划约束的是**发布 App 的运行时**：界面、交互、3D、数据、设备连接都由 Swift 和 Apple 原生框架实现，不包含 WebView、WebKit、Capacitor、React Native、Flutter 或 JavaScript 运行时。开发期的 Node、Blender、Python 资产工具可以继续使用，它们不进入 App。旧 Web 工程在原生版本通过验收前保留，作为行为、视觉和协议的参照。

## 0. 分支与基线说明

- `swiftui-app` 已于 2026-12-17 创建，起点是当前应用最新提交 `d8590e6`。
- 创建分支时 `codex/atk-water` 工作区有未提交的猫咪工坊改动。新分支使用独立 Git 工作树，原工作区和未提交改动保持原样；这些未提交改动**没有**包含在 `swiftui-app` 中。
- [AGENTS.md](../../AGENTS.md) 第 10 节要求从远端集成分支最新提交切任务分支。当前远端 `codex/unified-capacitor` 停在 2026-12-10 的 `122d182`，落后当前应用基线 34 个提交，缺少局域网控制、OTA、云端阶段和 ATK 饮水舱等已提交功能。为了不丢失最新功能，本分支改用 `d8590e6` 作为起点，**这个基线偏差需要用户确认**。如果要求严格按第 10 节执行，需要重新以 `122d182` 为起点，但应明确接受这 34 个提交的缺失。
- 建议把 `swiftui-app` 作为原生版本的长期集成分支。后续每张实现卡从 `swiftui-app` 切出 `task/...` 分支，评审通过后由用户合并回 `swiftui-app`。这项流程调整同样需要用户确认；旧 Web 应用继续在 `codex/unified-capacitor` 线维护。
- 在原生版本验收前不删除 `src/`、`ios/`、`tests/web/` 和现有资产生成脚本。第 1 个版本以功能对等为目标，不顺手做云端、真实账号、真实水路或视频等新功能。

## 1. 目标与完成定义

### 1.1 目标

用全原生架构替换当前 Capacitor 应用，在不降低当前已实现功能的前提下，得到更好的原生交互、3D 性能和长期可维护性。发布包中不再有网页运行时。

### 1.2 “绝对原生”的硬性约束

- 界面使用 SwiftUI；SwiftUI 做不到的底层视图用 UIKit，通过 `UIViewRepresentable` 或 `UIViewControllerRepresentable` 接入。不用 SwiftUI 之外跨平台 UI 框架。
- 3D 使用 Metal，不加载 WebGL、HTML、CSS 或 JavaScript 内容。
- 业务逻辑、协议、持久化、测试都用 Swift。App 不链接 WebKit，不包含 Capacitor 和 `public/` 下的网页资源。
- 设备能力直接使用 Apple 框架：CoreBluetooth、Network、CryptoKit、Security、AVFoundation、Vision、VisionKit、PhotosUI、Speech、UniformTypeIdentifiers 等。
- 原生 release target 中不允许出现 HTML、JS、WASM 页面或 WebView。自动化检查在 M0 建立，见第 8 节。

### 1.3 功能范围和验收范围

- 以 [docs/STATUS.md](../STATUS.md) 中标为“真实”的能力为功能对等基线：3D 星球、账号隔离、猫咪档案与工坊、设备管理、扫码、BLE 配网、局域网控制、OTA、ATK 抓拍、语音控制等。
- 登录保持当前“本地演示账号”口径，不把真实账号、云端绑定、云控制和真实水路当作本次重写的前置。它们另立任务。
- 热点直连配网、其他设备详情的占位内容、非饮水类设备的简化模型保持现状口径；不在重写中扩需求，是否隐藏“缺失”入口由产品另行决定。
- Wi-Fi 设备地址变化后需要重新扫码配网、LED/泵/排水等动作以设备回执为准、OTA 不自动重发等既有行为必须保留。

### 1.4 完成定义

- 所有“真实”功能都有原生实现，并通过功能验收。
- 同一批设备协议测试向量在旧 TypeScript 和 Swift 上得到一致结果；真机与现有固件、开发板联调通过。
- 3D 在 iPhone 13 上达到第 4.5 节性能门槛，固定机位截图完成美术对照。
- 同一台 iPhone 上验证升级、账号隔离、旧数据迁移或重置的最终方案。
- 原生包通过“无 WebKit / 无网页资产”检查，并完成真机 XCUITest。
- 没有“暂时留一个 WebView”的过渡实现。3D 若暂时达不到目标，增加原生渲染投入或推迟发布，不回退 WebView。

## 2. 现状参照

- 当前应用是 React + TypeScript + Three.js + Capacitor，`src/` 约 1.6 万行，其中星球约 5,700 行、猫咪工坊约 1,700 行、页面与组件约 5,000 行、平台适配约 1,800 行。
- 3D 首页使用 112 个 GLB、约 17 MB 运行时资产，自建 InstancedMesh、3 级 LOD、运行时材质和着色器；GLB 不含贴图、动画和骨骼。
- 真正已经用 Swift 写的部分是 `ios/App/App/WaterLAN.swift`、`WaterOTA.swift`，约 540 行业务代码，另有 `AppDelegate.swift` 的调试截图代码。它们依赖 Capacitor 的 `CAPPlugin` 外壳，业务逻辑可评估复用，不能原样当独立模块使用。
- 当前可参照的文档：[架构说明](../architecture/README.md)、[硬件协议](../HARDWARE_PROTOCOL_V1.md)、[水设备 OTA 方案](../hardware/WATER_OTA_PLAN.md)、[iOS 发布说明](../IOS_RELEASE.md)。
- 已有 iPhone 13 真机验收记录。`docs/STATUS.md` 记录的火山近景约 22 fps、P95 50 ms 是原生 3D 必须超过的参照值，不是目标值。

## 3. 技术架构

### 3.1 默认技术选择

| 领域 | 默认选择 | 说明 |
| --- | --- | --- |
| 工程 | Xcode 26+（当前环境 27.2），新工程 `ios-native/`，XcodeGen 管理工程文件 | 与旧 `ios/App` 分开；新工程不引入 CocoaPods/Capacitor |
| 最低系统 | 先保持 iOS 16 | 提高最低版本是兼容性决策，见 D2；若批准到 iOS 17+ 再评估 SwiftData/Observation |
| 语言 | Swift 6，严格并发检查 | UI 主线程隔离；设备、文件解析、渲染资源准备使用 actor 或专用队列 |
| UI | SwiftUI 为主，必要的 UIKit 桥接 | 保留系统返回、转场、键盘、辅助功能和原生控件行为 |
| 状态 | 默认 `ObservableObject` + `@StateObject`；如果最低版本提高，可评估 `@Observable` | 与 iOS 16 基线一致，避免把新框架要求混进重构 |
| 本地数据 | 默认 Core Data；头像等大对象放文件；密钥放 Keychain | 数据库必须按账号隔离；SwiftData 依赖 iOS 17 |
| 3D | MetalKit 自研渲染层，GLSL 效果移植成 Metal Shading Language | 现有自定义材质、实例化、LOD 需要直接 GPU 控制；SceneKit 已被 Apple 明确的 soft-deprecate，不作为新项目基础 |
| 设备 | CoreBluetooth、Network、CryptoKit、Security、UIDocumentPicker | 协议层和传输层分开，便于离线测试 |
| 图像与语音 | Vision、VisionKit、AVFoundation、PhotosUI、Speech | 相机、扫码、头像、识别直接用系统框架 |
| 依赖 | 初期只用 Apple 框架 | 第三方 Swift Package 必须单独立卡说明，不默认引入 |
| 测试 | Swift Testing 做单元测试，XCTest/XCUITest 做集成和真机 UI 测试 | Web 测试不是原生验收；协议测试向量另行复用 |

说明：

- RealityKit 是 Apple 的现代 3D 框架，但 SwiftUI 的 `RealityView` 需要 iOS 18；当前工程最低是 iOS 16，而且现有场景依赖大量自定义着色器、实例化和手动 LOD。默认走 MetalKit。M2 技术验证后，如果决定提高最低系统并改用 RealityKit，需要重新裁决渲染方案，不能中途悄悄换。
- 旧 Swift 的局域网控制和 OTA 逻辑可以移植，但要移除 `CAPPlugin`、`CAPBridgeViewController` 和 JavaScript 事件通道，改为纯 Swift 服务接口。

### 3.2 模块边界

建议按以下依赖方向组织，避免 UI、协议和 GPU 代码互相引用：

```text
SilifieldApp（SwiftUI 页面与导航）
  ├─ SilifieldCore       路由、账号作用域、领域模型、服务协议
  ├─ PersistenceKit      Core Data / 文件 / Keychain 适配
  ├─ DeviceProtocol      AES-GCM 封装、分片重组、状态机、OTA 报文（纯 Swift，无 UI/蓝牙导入）
  ├─ DeviceTransport     CoreBluetooth、Network、文件选择、照片读取
  ├─ PlanetKit           Metal 渲染器、场景、动画、拾取、质量档位
  ├─ CatStudioKit        猫模型、捏脸、毛色/毛发、撤销
  └─ DesignSystem        颜色、字体、间距、通用控件
```

- `DeviceProtocol` 不导入 CoreBluetooth；这样测试向量、报文分片和 OTA 状态机可以在无设备的单元测试里穷举。
- `PlanetKit` 不依赖 SwiftUI；页面通过值类型快照接收场景状态，通过回调或异步事件获得点选结果。
- 所有页面文案用中文；辅助功能标识和 `data-testid` 的语义对应关系单独维护，UI 测试使用原生 accessibility identifier。

### 3.3 目录建议

```text
ios-native/
  project.yml
  Silifield/
    App/
    Features/
    DesignSystem/
    Resources/
  Packages/
    SilifieldCore/
    PersistenceKit/
    DeviceProtocol/
    DeviceTransport/
    PlanetKit/
    CatStudioKit/
  Tests/
```

- 资产转换和发布脚本放 `scripts/native/`，生成物放新工程的资源目录或明确标记的生成目录；生成物不手改。
- 旧 `ios/App` 继续保留，直至用户决定移除。原生 target 不能把旧 Web 资源作为资源 bundle 带进来。
- 新工程暂定名 `Silifield`；Bundle ID、显示名和签名团队是 D3。

### 3.4 并发与生命周期

- UI 和导航在 `@MainActor`。
- BLE、局域网请求、OTA 传输在独立 actor/队列；回调切回主线程再更新界面。
- 3D 渲染使用专用线程或 MetalKit 回调；每帧不创建 Swift 对象、不解析 JSON、不分配 GPU 资源。
- 资源解析、文件读写、场景构建在后台准备，首页先显示可交互快照，旧场景不阻塞转场。
- App 进入后台时按当前能力停止或暂停前台轮询、抓拍和渲染；新增后台行为不在本次范围。

## 4. 原生 3D 方案

### 4.1 渲染技术

- 使用 MetalKit 和 Metal，SwiftUI 页面中通过 `UIViewRepresentable` 承载自定义 Metal 场景视图。
- 自建轻量渲染层：场景图、相机、变换、材质、渲染队列、实例化、LOD、视锥裁剪、拾取、资源生命周期。
- 当前 GLSL 的毛绒、草坪、水面、熔岩、云、火山等效果逐项移植到 MSL。先建立材质参数表，再移植着色器，避免边写边改美术。
- 动画（猫行走、巡游、扑玩、鱼、水波、烟柱等）保持独立于帧率的模拟时钟；测试可注入固定时间步。
- 手势处理：旋转、缩放、惯性、双击复位、按住刹停、点选猫/设备可以继续走 UIKit 手势协调，或通过 SwiftUI 手势事件进入渲染器；最终以真机手势一致为依据。
- 拾取优先使用 GPU/低分辨率 ID 缓冲或解析几何测试，必须保证猫、饮水舱、河面/猫爪等现有目标可点选。坐标转换测试要覆盖刘海、安全区和旋转方向。

### 4.2 资产编译链

- 现有 `public/planet-preview/world.json` 和 GLB 继续作为资产源；不手改生成物。新增离线转换器，把它们编译成原生运行时使用的紧凑场景包（网格缓冲、节点/实例描述、材质参数、LOD 索引、校验摘要）。
- App 运行时直接加载原生场景包，不在首帧解析 glTF/大 JSON；开发期可以先用临时解析器验证，但正式实现前必须替换。
- 资产内容哈希、引用清单和“不清理旧文件时是否留下残留”的检查沿用现有原则。
- 猫咪工坊的模板、毛色/毛发数据和 `bluewhite` 等模型数据先盘点再转换，统一走同一资产编译链。
- 美术源文件、GLB 和世界布局不被原生实现反向修改。离线工具可以用 Node/Blender/Python，但不能进入 App 包。
- 生成物检查：转换器输出要可重复；同输入重复运行字节一致；测试或脚本验证场景清单中的每个资产路径均存在且摘要匹配。

### 4.3 交互与质量

- 保留并验证现有手势：旋转、双指缩放、双击复位、松手惯性、按住刹停、点选进入档案/设备页、猫的行程自动播放、草坪/河面互动。
- 低画质、减少动态、自动降档共用一套“质量档位”模型。档位至少控制分辨率倍率、阴影/后处理、实例数量、LOD 级别和粒子/草密度。
- 根据帧时间、内存压力和热状态升级/降级；阈值在 M2 测量后冻结。当前 Web 版没有自动降档阈值，原生化时补上，但不能借此重做主视觉。
- 点选、加载、切换页面不能阻塞主线程；首帧加载期间不能出现可操作但位置错乱的 UI。

### 4.4 猫咪工坊

- 与星球共享网格、材质和渲染基础设施，但工坊的编辑路径单独建模：捏脸（骨骼/顶点形态参数）、毛色绘制、毛长/密度笔刷、局部修毛、还原和撤销。
- 雕刻和笔刷使用 Metal compute 或直接 GPU 写回；笔刷命中、拓扑/法线更新和撤销栈要有确定性和性能测试。
- 先做只读预览和轨道手势，再做捏脸，再做毛色/毛发绘制，最后做撤销和持久化，按卡片逐步验收。
- 猫模型当前没有骨骼和贴图；是否在原生版补骨骼动画属于新增功能，不放进功能对等范围。

### 4.5 性能门槛（初始预算）

参照设备：当前验收目标 iPhone 13（真机，竖屏）。M2 测量后再冻结最终阈值，但目标方向如下：

| 项目 | 初始目标 |
| --- | --- |
| 首页默认质量档位 | 平均 ≥ 55 fps，P95 帧间隔 ≤ 20 ms，目标稳定 60 fps |
| 火山近景等最坏常用机位 | 自动降档后平均 ≥ 30 fps，P95 帧间隔 ≤ 33 ms |
| 主线程卡顿 | 除资源加载外，单次 > 100 ms 的卡顿为零 |
| 冷启动到首页可交互 | ≤ 3 秒，后续以真机测量校准 |
| 内存峰值 | ≤ 300 MB，具体上限在 M2 复核 |
| 交互反馈 | 点选/按钮首帧反馈 ≤ 100 ms |

- 测量使用真机，不用模拟器数据代替；记录设备、系统版本、画质档位、平均 FPS、P95 帧间隔和内存。
- 固定机位截图保留现有 Web 版参考图，原生版增加同机位、同时间、同画质的调试截图能力；对照作为美术验收的一部分。

## 5. 功能迁移清单

| 功能组 | 当前参照 | 原生实现方向 |
| --- | --- | --- |
| 启动、登录、账号隔离 | `src/views/Splash.tsx`、`src/auth.ts`、`src/storage.ts` | SwiftUI 启动/登录；本地演示账号保持现状；账号作用域贯穿数据、文件和 Keychain；真实账号另立任务 |
| 应用外壳、导航 | `src/App.tsx`、`src/nav.ts` | 类型化 Route；NavigationStack、全屏弹层和星球浮层按原有转场行为实现；系统返回手势 |
| 3D 星球首页 | `src/planet-preview/`、`src/views/PlanetPreview.tsx` | PlanetKit + Metal；交互、猫、设备、动画、质量档位和点选见第 4 节 |
| 猫咪档案与工坊 | `src/planet-preview/`、`src/cat-studio/`、`src/views/CatStudio.tsx` | 原生猫模型与 CatStudioKit；捏脸、毛色、毛发、还原、撤销 |
| 宠物档案、头像、相册 | `src/views/PetProfile.tsx`、`src/views/AvatarPicker.tsx` | SwiftUI 表单；PhotosUI/AVFoundation；大头像和媒体放文件，账号隔离；不再使用 dataURL 长期存储 |
| 商城、购买、母舰、设置 | `src/views/Mall.tsx`、`Purchase.tsx`、`Settings.tsx`、`Home.tsx` | SwiftUI 页面和外部链接跳转；猫咪/设备管理与“定位到星球”保持原行为 |
| 扫码与图片二维码 | `src/platform/scanner.ts`、`Scan.tsx` | VisionKit/AVFoundation 扫码；相册用 Vision 识别；非法码拒绝，不能因此生成随机设备；产品二维码字段校验保持 |
| BLE 配网 | `src/platform/hardware.ts`、`discovery.ts`、`provisioning.ts` | CoreBluetooth；BLE 广播身份、WiFi 扫描、AES-256-GCM 配置、设备确认联网及保存后才登记；保留系统蓝牙权限和错误码语义 |
| 局域网控制与抓拍 | `src/platform/control.ts`、`waterLan.ts`、`waterPhoto.ts`、`WaterLAN.swift` | Network 直连局域网；复用 Swift 的钥匙串/传输逻辑；后台不做 BLE 回退；约 2 秒状态刷新；ATK 抓拍 6 张上限和 SD 读回语义保持 |
| OTA 升级 | `WaterLAN.swift`、`WaterOTA.swift`、`docs/hardware/WATER_OTA_PLAN.md` | UIDocumentPicker 选包；保留校验、签名、分包、进度、确认/回退和“不自动重发”；该能力只对支持 OTA 的板型显示 |
| 语音控制 | `src/platform/speech.ts`、`voiceCommand.ts` | Speech 识别 + 原生中文意图解析；识别不出时不猜测、不下发；权限和拒绝文案保持 |
| 数据存储 | `src/storage.ts`、`src/mediaStore.ts` | Core Data/文件/Keychain；账号隔离；写入串行；错误提示不暴露秘密；迁移策略见第 7 节 |
| 硬件协议 | `protocol/`、`firmware/`、现有 Web 测试 | 固件和协议 Schema 不改；Swift 协议层严格按样例和现有 TypeScript 行为实现，见第 6 节 |
| 缺失/占位能力 | 状态页标注的缺失项 | 不扩范围；入口可以保留当前提示，也可以由产品另行决定隐藏 |

## 6. 设备协议与安全边界

- 逐字对照 `src/platform/deviceProtocol.ts` 的 BLE UUID、AES-256-GCM 信封、nonce、AAD、18 字节分片、序号/结束位和 2048 字节上限。当前 Swift `WaterLAN` 已经有一套局域网加解密实现，原生端口要与它和 TypeScript 三向一致。
- 配网流程仍是：QR 身份 → BLE 设备身份校验 → 设备扫描 2.4 GHz WiFi → iPhone 核对/输入密码 → 加密下发 → 设备联网并保存后登记。任何一步失败都不能登记设备。
- 局域网控制每条回执都要校验；控制动作不重发，状态轮询按设备回执更新。设备地址变化、蓝牙关闭、本地网络权限缺失要有明确错误。
- OTA：包验签、版本比较、双区/回退语义、进度上报、取消和“提交结果未知只查状态”全部保留；原生层不得打印或持久化设备令牌、WiFi 密码等秘密到日志。
- 凭据只放 Keychain；局域网地址和令牌的存储结构若保持同一 Bundle ID 和签名团队，可评估复用旧 service/account 格式，避免用户重配。此时 `com.pawlink.water.local.v1` 的 service 名、账号哈希方式和访问级别要单独核对并测试。
- 安全边界相关实现（身份校验、密钥、权限、账号隔离）在实施前按 AGENTS.md 第 8 节提交 GPT 裁决，并配独立评审。
- 硬件验收必须包含现有 ESP32-S3 板和 ATK 板；ATK 不启用旧板 OTA。抓拍仅保留本次开机最近 6 张，不上云。

## 7. 本地数据与迁移

当前数据分布：账号、猫咪、设备和操作记录在 Web 的 localStorage 与 IndexedDB；局域网凭据已经在 iOS 钥匙串；字体、图片和品牌资源在 `public/` 与 `素材/`。

- 原生版不得用隐藏 WKWebView 读取旧数据，也不猜 WebKit 内部存储格式。
- 如果旧本地数据需要保留，采用**两步迁移**：先给旧 Web 版发布一个导出能力（版本化 JSON/媒体包），再让原生版在首次启动时导入、校验、按账号隔离，并保留导入日志和失败回退。该中间版本仍属于旧应用线，不由原生包承担 WebView。
- 如果确认当前只有演示数据、无需保留，可以在 D4 选择重置；必须明确告知并清理 Keychain 中的旧凭据或保留策略，不能悄悄丢数据。
- 是否需要迁移、Bundle ID 是否保持、签名团队是否变化会同时影响钥匙串访问、升级安装和 TestFlight。三者在 M0 结束前一起定下来。

## 8. 验收与质量门槛

### 8.1 原生纯度

- CI 检查原生 target 的链接依赖不包含 WebKit、Capacitor 和旧 JS 运行时。
- 检查 App bundle 不包含 `dist/`、`ios/App/App/public/` 下的 HTML/JS/CSS 页面和映射文件。
- 代码检查没有 `WKWebView`、`WebView`、`react-native`、`flutter` 等 UI 运行时导入。开发工具和测试夹具中的字符串引用不等于运行时依赖，需区分。
- 每张涉及新增依赖的卡都要说明依赖来源和运行必要性；默认拒绝引入 Web 引擎。

### 8.2 测试与命令

- 单元测试：协议加解密与分片、帧重组、OTA 状态机、账号作用域、数据编解码、语音意图、模型转换边界。
- 集成测试：内存 BLE/LAN 传输替身跑完整配网、控制和 OTA 流程；真实传输留给真机。
- UI 测试：XCUITest 在 iPhone 13 真机上覆盖登录、首页、点选猫/设备、母舰、扫码入口、设备控制、工坊主要路径、模态返回和键盘。现有 Web 用例只能作为流程参考，不能直接作为原生通过证据。
- 硬件验收：BLE 配网、局域网回执、灯/泵/排水、ATK 抓拍、旧板 OTA、回退确认逐项记录固件版本、板型和设备编号（不使用真实密钥/密码）。
- 性能：固定机位 + 连续漫游 + 火山近景，记录 FPS/P95/内存；用真机数据，模拟器数据只作开发参考。
- 视觉：同机位 Web/原生截图对照；毛绒、草、水、熔岩、天空/云、猫轮廓和 UI 色彩逐项核对。
- 命令将在 M0 建好工程后写入本文件及任务卡；每张卡交接必须记录实际命令、退出码、设备型号、通过/失败/跳过项。

### 8.3 质量关口

- **G0**：分支和工程可构建、可测试，原生纯度检查为绿。
- **G1**：3D 技术验证通过，代表资产和材质能在真机达到预算方向；此关口决定后续排期是否能继续。
- **G2**：设备协议向量三向一致，现有硬件联调通过。
- **G3**：功能对照清单全部通过，旧数据迁移/重置方案已实现并演练。
- **G4**：性能、截图、XCUITest、签名安装和升级路径全部验收通过。

## 9. 里程碑与任务拆分

粗排期按 2–3 人并行估算；实际日期在 M2 后重估。之前的粗略量级是 6–12 人月，3D 与工坊占大头。

| 阶段 | 内容 | 依赖 | 粗估 |
| --- | --- | --- | --- |
| M0 基础 | 决策冻结、建立 `ios-native` 工程/模块/构建脚本/原生纯度检查、设计系统骨架、首张基准截图和测试基线 | 用户确认 D1–D5 | 1 周 |
| M1 协议 | Swift DeviceProtocol、测试向量、OTA 状态机、与旧 Swift/TypeScript 交叉核对；先于 UI 完成 | M0 | 2–3 周 |
| M2 3D 验证 | 资产编译样例、Metal 场景、实例化/LOD、手势/拾取、材质移植样例、iPhone 13 性能基准和截图；过关后才进入生产 | M0 | 2–4 周 |
| M3 非 3D 页面 | 登录/外壳/导航/设计系统落地；本地账号与 Core Data；商城、购买、档案、头像、设置；此阶段可与 M1/M2 并行 | M0 | 3–4 周 |
| M4 设备能力 | CoreBluetooth 配网、局域网控制、抓拍、OTA、语音、权限和错误状态；真机/开发板联调 | M1 | 3–5 周 |
| M5 星球生产 | 全量资产、全部材质、动画、交互、质量档位、性能优化；使用 M2 已验证的渲染骨架 | M2、M3 外壳 | 5–8 周 |
| M6 猫咪工坊 | 预览、捏脸、毛色、毛发、撤销与持久化；可复用 M2/M5 渲染基础设施 | M2、M5 渲染基础 | 4–6 周 |
| M7 集成发布 | 功能对照、数据迁移、截图/性能复核、XCUITest、辅助功能、签名安装、TestFlight/发布演练 | M3–M6 | 2–3 周 |

首批建议任务卡：

1. 原生工程与 CI 基线（iOS 16、模块骨架、构建与原生纯度检查）。
2. Swift 设备协议与测试向量（含局域网/OTA 复核，安全评审）。
3. 3D 资产编译与 Metal 技术验证（G1，含固定机位和性能记录）。
4. 应用外壳、导航与设计系统。
5. 本地数据存储与账号作用域。

每张卡按 AGENTS.md 第 8 节配置实现者和独立评审者；命中安全边界、兼容与迁移、渲染与性能的问题在实施前提交 GPT。实现者的交接、评审记录和裁决记录写入对应任务卡。

## 10. 风险与应对

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| 原生 3D 视觉和性能不达标 | 最大成本项，可能导致延期 | M2 先做代表资产验证并冻结性能/画质门槛；用固定机位和真机记录；不退回 WebView，必要时增加 Metal 投入或调整非核心视觉 |
| GLB/自定义材质迁移不等效 | 美术不通过、返工 | 资产只做离线转换；保留美术源和 Web 参照；逐材质对照；不手改生成物 |
| 猫咪工坊工作量被低估 | 后期返工、拖到发布 | 单列 M6，先预览后编辑；捏脸/毛色/毛发分卡；共享渲染基础上再投入 |
| 协议实现偏差 | 连接失败、OTA 风险 | TypeScript/Swift 测试向量一致；纯协议层单测；真板验收；安全独立评审；固件不改 |
| 旧数据/钥匙串丢失 | 升级用户受影响 | M0 决定 Bundle ID 与迁移方案；保留旧 service 或开放导出导入；测试升级覆盖安装；迁移失败回退 |
| 分支基线和流程偏差 | 与现有集成分支/任务卡规则冲突 | 本文明示基线偏差；用户确认 `swiftui-app` 为原生集成分支；需要时同步更新 AGENTS.md 第 10 节 |
| 需求蔓延到云端/真实账号 | 范围失控 | 第 1.3 节明确不做；新需求另立卡，不阻塞功能对等 |
| 旧 Web 工程继续演进 | 两份实现分叉 | 在原生验收前以旧版为行为参照；修 bug 时同时在两边建卡，或明确只修原生；不自动批量回移 |
| 测试依赖真机和开发板 | 验收排队 | 协议/UI 先做可自动化的部分；唯一真机验收必须记录；设备测试与软件任务分开，不伪造通过 |

## 11. 待用户确认的决策

| 编号 | 问题 | 本规划的默认建议 |
| --- | --- | --- |
| D1 | `swiftui-app` 从 `d8590e6` 而不是远端集成分支 `122d182` 开始 | 采用 `d8590e6`，保留最新功能；若严格按 AGENTS.md 则需重开基线 |
| D2 | 最低 iOS 版本是否继续为 16 | 先保持 16；如果同意提高到 17+，再评估 Observation/SwiftData 和 RealityKit，并更新方案 |
| D3 | Bundle ID、App 名称和签名团队是否保持 `com.pawlink.petwater` 及现有身份 | 建议保持现有 Bundle ID 和签名团队，才能复用钥匙串并作为升级交付；最终由产品/发布决定 |
| D4 | 旧本地账号、猫咪、设备、头像数据是否必须保留 | 只有演示数据时可重置；若必须保留，采用旧版导出 → 原生导入的两步迁移，需在原生首发前排期 |
| D5 | 登录和云端范围 | 首版严格功能对等，保留本地演示账号；真实登录、Sign in with Apple、云端绑定和远程控制另立任务 |
| D6 | 3D 视觉是严格复刻现有 Web 版，还是允许原生美术升级 | 先按主要机位视觉对等验收；需要美术升级时另立卡，避免重写与改版混在一起 |
| D7 | 3D 渲染基础是否接受 MetalKit 自研层 | 建议接受；M2 结果可推翻，但不能以 WebView 作为替代 |

## 12. 2026-12-17 开工记录

用户要求按规划开始开发，目标是目标图示画质、在现有功能上优化和简化、充分利用
iOS 原生优势，并保持流程稳定。当前个人测试前提下的实施默认值：

- **D1**：沿用 `swiftui-app` 的 `d8590e6` 起点；远端集成分支落后的事实不变，合并前另行确认。
- **D2**：保持 iOS 16 基线，继续使用 SwiftUI + MetalKit；不引入 RealityKit/RealityView 的新系统要求。
- **D3**：开发期用 `com.pawlink.silifield.dev` 与显示名“硅宠场域 Dev”，与旧 Web 版并存；发布身份仍未冻结。
- **D4**：个人测试阶段不读取旧 Web 本地数据；旧版导出/原生导入方案在需要保留用户数据时另做。
- **D5**：保留本机演示账号；真实账号和云端业务仍不在首版范围。
- **D6**：目标图示作为原生画质验收目标；功能允许在保留核心流程的前提下简化，旧 Web 只作参照，不要求像素级复刻。
- **D7**：采用 MetalKit 自研渲染层，M2 技术验证继续按此推进。

首批实现状态：

- 新工程位于 `ios-native/`，XcodeGen 管理；Bundle ID 使用开发期临时身份。
- App 外壳、设计系统、欢迎/首页/探针/母舰页面、原生扫码界面和本机演示登录已建立。
- `SilifieldCore`、`DeviceProtocol` 包通过 Swift 测试；设备加密信封和分片已与 Node 独立实现对照。
- 源码与构建产物的“无 WebView/WebKit/Capacitor/网页资产”检查脚本已建立。
- M2 初版已有：Metal 场景直接读取 `world.json` 和 GLB，当前加载 478 个 draw、约 187 万三角形；
  模拟器 4× MSAA 下读数为 60 fps、P95 约 18 ms。**这是 Mac 模拟器读数，不是 iPhone 13 读数。**
- 首页已能用拖动旋转、双指缩放、双击复位，并已接入 `home-turf-color-v1.webp` 草地纹理（三平面采样）；
  已加入 2048² 方向光阴影贴图（3×3 PCF）；尚未完成毛发、动画、水体/熔岩专用着色器、
  LOD/实例化、真机性能和目标图示对照。
- 原生实例化草地现有 20,240 个根部、4 叶/根，404,800 个三角形。第 7 轮发现此前
  grassVertex 没有乘以场景根旋转、草叶未正确落到初始视野，已用与普通 draw 相同的
  rootMatrix 修复；同时加入风动（Reduce Motion 关闭）、根部遮蔽、透光/高光、草色和宏观色块
  调校，并调短草叶。模拟器 4× MSAA 仍为 60 fps、P95 约 17.3 ms（Mac 模拟器数据）。
  尚未加入草叶自阴影、视锥/距离裁剪和真机性能数据。
- 第 8 轮接入 felt 法线和粗糙度贴图：按既有材质表的 `normalScale` 做逐材质切线空间
  法线映射，并让粗糙度贴图影响高光。读取世界 GLB 的 `_OCEANDATA` 顶点属性，移植海洋
  顶点涌浪、碎片波纹、回岸泡沫、粗糙度与法线扰动；海洋动画与草叶使用同一动画时间。
  新增顶点数据缓冲，未带海洋数据的几何使用零缓冲。模拟器 4× MSAA 仍为 60 fps、
  P95 约 17.3 ms。尚未接入透明浅水/河床折射、溪流水面深度和熔岩着色器。
- 已加入饮水舱附近的 NPC 猫模型（4,388 三角形，静态初始姿态，投射和接收阴影）；
  尚未接入行程移动、品种/毛色切换和毛发着色器。
  当前画面只证明原生渲染链打通，不满足第 4.5 节的画质验收。
- 已接入原生扫码：VisionKit `DataScannerViewController` 实时识别、PhotosPicker 相册选图、
  Core Image 静态二维码识别；二维码解析校验产品身份、SN 和 64 位设备令牌，结果不写入日志。
  扫码结果页现在可以进入原生配网流程，目前只开放饮水舱。
- 已实现原生设备通道：`DeviceLink` 的配网引擎按既有固件契约校验 INFO 身份和 challenge、
  读取加密 WiFi 扫描结果、下发加密配网请求并验证回执；`CoreBluetoothTransport` 提供
  CoreBluetooth 实现。配网流程状态机由 fake BLE 外设测试覆盖；模拟器能完成相册扫码
  → 扫码结果 → 配网页的联通，并在不支持的蓝牙环境显示失败页。真机 BLE 尚未联调。
- 已接入本机设备记录：按账号隔离持久化产品、SN、WiFi、IP、完成时间和 RSSI；同一 SN
  更新只保留一条；不保存设备令牌或 WiFi 密码。母舰显示设备卡片、添加入口和移除确认。
- 已实现局域网控制底层：`DeviceLAN` 包含每次请求的 32 位设备挑战、控制/状态两个方向的
  AES-GCM、请求 ID 绑定、9 秒超时的 `NWConnection` Wi-Fi 直连通道、状态类型和按账号+SN
  区分的 Keychain 凭据存储。配网成功保存 IP+令牌到 Keychain，移除设备时清理；控制 UI、
  2 秒状态轮询、照片和 OTA 尚未接入。真实 LAN 网络通道仅通过编译和 fake channel 测试。
- 模拟器单元测试 14 项、UI 测试 4 项通过（含 Keychain 存取，测试需模拟器签名）；
  `SilifieldCore` 11 项、`DeviceProtocol` 7 项、`DeviceLink` 20 项、`DeviceLAN` 11 项
  包测试通过；真机签名、真机性能和硬件验收仍未开始。

2026-12-17 第 2 轮继续新增方向光阴影和原生草叶层，并尝试 iPhone 13 真机签名。
当前 Xcode 环境没有可为新 Bundle ID 自动签名的账号会话，真机仍未安装；详见
[第 2 轮开发记录](../verification/ios-native/2026-12-17-round2.md)。

2026-12-17 第 4 轮接入原生扫码和二维码身份解析；模拟器可用相册图片完成识别，
实时相机扫码仍待真机验证。记录见
[第 4 轮开发记录](../verification/ios-native/2026-12-17-round4.md)。

2026-12-17 第 5 轮实现 BLE 配网引擎和 CoreBluetooth 传输适配，尚未接入界面；
真实外设联调仍受真机安装/签名条件阻塞。记录见
[第 5 轮开发记录](../verification/ios-native/2026-12-17-round5.md)。

2026-12-17 第 6 轮接通扫码结果、原生配网页、本机设备记录和母舰设备卡片。
模拟器通过相册二维码走到了真实 CoreBluetooth 的不支持失败页；真机 BLE 配网仍待验证。
记录见 [第 6 轮开发记录](../verification/ios-native/2026-12-17-round6.md)。

2026-12-17 第 7 轮修复实例化草叶未随场景根旋转的问题，并加入风动、根部遮蔽和草色调校。
模拟器仍 60 fps、P95 约 17.3 ms；目标图示画质仍未达到。记录见
[第 7 轮开发记录](../verification/ios-native/2026-12-17-round7.md)。

2026-12-17 第 8 轮加入 felt 法线/粗糙度贴图和世界海洋 `_OCEANDATA` 着色，
模拟器仍 60 fps、P95 约 17.3 ms；仍低于目标图示画质。记录见
[第 8 轮开发记录](../verification/ios-native/2026-12-17-round8.md)。

2026-12-17 第 9 轮实现局域网控制协议与 Keychain 凭据存储，尚未接控制和状态 UI。
记录见 [第 9 轮开发记录](../verification/ios-native/2026-12-17-round9.md)。
