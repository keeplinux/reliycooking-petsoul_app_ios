# Silifield 原生 iOS App

路线 A 的全原生重写目标：SwiftUI + Swift 6 + MetalKit，App 不包含
WebView、WebKit、Capacitor、React Native、Flutter 或 JavaScript 运行时。

完整规划见 [SWIFTUI_NATIVE_PLAN.md](../docs/plans/SWIFTUI_NATIVE_PLAN.md)。

## 当前工程

| 项目 | 当前值 |
| --- | --- |
| Xcode | 26+（本机 27.2） |
| 最低系统 | iOS 16 |
| Bundle ID | `com.pawlink.silifield.dev`（个人测试用临时身份，与旧 App 并存） |
| 工程文件 | XcodeGen 从 [project.yml](project.yml) 生成 |
| Swift 版本 | 6.0，严格并发检查 |
| 第三方运行依赖 | 无，先用 Apple 框架（扫码使用 VisionKit / AVFoundation / Core Image） |
| 3D | MetalKit/Metal；星球、草地、阴影和静态 NPC 猫已接入，画质仍在向目标图示推进 |

原生工程与旧 `ios/` Capacitor 工程并行存在。旧工程继续作为行为、视觉和协议参照，
不把旧 Web 资源编译进本 target。`planet-preview` 目前在开发期作为资产文件夹带入，
后续由资产编译链替换为原生场景包。

## 目录

```text
ios-native/
  Silifield/
    App/            App 入口、导航、账号状态
    DesignSystem/   品牌色、字体、按钮和背景
    Features/       欢迎、首页、探针、母舰、扫码
    Platform/       CoreBluetooth 传输适配
    Resources/      App 图标、品牌标志、汇文明朝字体
  Packages/
    SilifieldCore/  账号、账号规则、二维码身份和 WiFi 规则
    DeviceProtocol/ AES-GCM 信封、分片和帧重组
    DeviceLink/     BLE 抽象、配网状态机、WiFi 扫描与回执校验
  Tests/
    SilifieldTests/ App 状态与品牌字体测试
```

## 命令

```sh
# Xcode 工程（提交的工程由 project.yml 生成）
cd ios-native && xcodegen generate

# 包测试（不启动 App）
swift test --package-path ios-native/Packages/SilifieldCore
swift test --package-path ios-native/Packages/DeviceProtocol
swift test --package-path ios-native/Packages/DeviceLink

# 模拟器构建 + 原生纯度检查
scripts/native/build-simulator.sh

# App 单元测试（iOS 模拟器）
xcodebuild -project ios-native/Silifield.xcodeproj -scheme Silifield \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  -derivedDataPath .build/native-ios CODE_SIGNING_ALLOWED=NO test
```

真机测试需要 Xcode 的个人团队签名，不把 Team ID、证书或描述文件写入仓库。
Xcode 26 起首次编译 `.metal` 需要安装 Metal Toolchain 组件；本机已执行
`xcodebuild -downloadComponent MetalToolchain`。新机器缺少 `metal` 编译器时也要安装。

## 当前阶段

- 已完成：M0 工程骨架、欢迎/首页/探针/母舰页面、原生扫码界面、AppModel 本机演示登录。
- 已通过：设备协议 AES-256-GCM 与 Node 独立实现的固定向量对照；18 字节分片和
  2048 字节限制对照；QR 机身身份解析、相机不可用时的相册二维码识别；BLE 配网状态机
  与 CoreBluetooth 传输层的桩测试；AppModel 持久化和品牌字体加载测试。
- 进行中：M2 的 glTF/Metal 原生场景验证。当前加载 478 个 draw、约 187 万三角形；
  模拟器 4× MSAA 读数 60 fps、P95 约 18 ms（Mac 模拟器，不是 iPhone 13 数据）。
  已接入星球草地纹理、方向光阴影和实例化草叶层（20,240 个根部）；尚无风动、毛发、
  水体/熔岩专用着色器、真机性能与目标图示对照。
- 已接入：VisionKit 实时扫码（A12 及以上）、PhotosPicker 相册选图、Core Image 静态二维码识别；
  扫码结果页仍只完成设备身份识别，尚未转入配网界面。
- 已实现设备通道（未接入扫码结果页）：`DeviceLink` 包完成自动发现、INFO 身份与
  challenge 校验、加密 WiFi 扫描、AES-GCM 配网请求、加密回执校验、失败映射和超时；
  `CoreBluetoothTransport` 提供扫描、连接、特征读写、通知和断线清理。配网引擎只用
  fake 外设测试过，CoreBluetooth 适配器只通过了编译，尚未在真机上联调或登记设备。
- 未开始：设备记录持久化与扫码页到配网页的流程、局域网控制、OTA、猫咪工坊和其他业务接入。
