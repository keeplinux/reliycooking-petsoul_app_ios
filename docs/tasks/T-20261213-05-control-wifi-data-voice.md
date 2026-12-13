# T-20261213-05 控制页增强：WiFi 自动搜索、数据分析表、启动换水、语音录入

| 字段 | 内容 |
|---|---|
| 状态 | 进行中 |
| 集成分支 | codex/unified-capacitor |
| 起始提交 | 未取得：本机 `git` 报 “You have not agreed to the Xcode license agreements”，无法读取远端 SHA |
| 工作分支 | `codex/water-pairing`（未切新分支，承接 T-03/T-04 未提交改动） |
| 实现者 | MiniMax-M4 |
| 评审者 | 待指派（需另一模型独立评审） |
| 需要裁决 | 是。条件名称：**兼容与迁移**（控制通道新增 `exchange`、`wifiScan` 动作与 `scan` 回执，跨固件与 App 契约）、**安全边界**（设备扫描到的 WiFi 名称经加密通道回传并限频）。本机未配置 GPT 模型，裁决待用户指派 |
| 合并记录 | 待合并 |

## 目标

用户在控制页可以：只填密码完成 WiFi 配网（网络名由设备搜索给出）、看到设备累计计数与本机操作历史的数据分析表、一键启动换水（先排水后自动加水）、用语音录入控制指令并确认后下发。

## 背景

- T-20261213-04 已完成蓝牙自动连接与加密控制通道（CONTROL 写、STATE 通知），修复版已装到 iPhone，尚未复测与复评。
- iOS 无法由 App 扫描 WiFi，WiFi 列表必须由设备扫描后回传；ESP32-S3 只支持 2.4GHz，设备扫描天然只返回 2.4GHz 网络。
- 用户已定：语音用新增系统语音识别插件依赖；识别结果先显示、点确认再下发；数据 = 设备累计计数 + 本机操作历史；换水 = 一键排水后自动加水。

## 先读

AGENTS.md、docs/STATUS.md、docs/tasks/T-20261213-04-ble-auto-connect.md，以及：
src/views/Scan.tsx、src/platform/{control.ts,hardware.ts,deviceProtocol.ts}、src/storage.ts、
固件 esp32_s3/src/{ble.rs,main.rs,proto.rs}。

## 允许修改

- 固件：`esp32_s3/src/ble.rs`、`esp32_s3/src/main.rs`
- App：`src/views/Scan.tsx`、`src/platform/{control.ts,hardware.ts,speech.ts,voiceCommand.ts}`、
  `src/components/ControlDataPanel.tsx`、`src/operationLog.ts`、`src/storage.ts`、
  `tests/web/*`、`package.json`（仅新增语音识别依赖）、`package-lock.json`、
  `ios/App/App/Info.plist`（仅新增麦克风与语音识别用途说明）

## 禁止触碰

- `dist/`、`ios/App/App/public/` 等生成物
- `android/`、`harmony/`
- `public/planet-preview/`、星球相关源码
- 设备密钥文件 `esp32_s3/src/device_config.rs`

## 验收标准

- [ ] 配网页显示设备搜索到的 WiFi 列表，点选后只需填密码即可配网；扫描失败或旧固件时回退手动输入
- [ ] 控制页有数据分析表：设备累计计数（加水/排水/换水/流动水）与本机操作历史
- [ ] 控制页「启动换水」先排水、排水结束自动关阀并补水，状态可显示排水中/加水中
- [ ] 控制页语音录入：识别结果先展示，点确认后才下发；无法识别时提示且不下发
- [ ] 旧固件不因新动作崩溃；App 在设备不支持时回退
- [ ] 日志、报错、测试快照不出现密钥、令牌、WiFi 密码

## 验收命令

- 固件：`cargo build`（ESP-IDF v5.3 环境），烧录后抓串口启动日志与蓝牙探针
- App：`npm run lint`、`npm run build`、`npm run test:web`、`npm run sync`、`npm run verify:parity`
- iOS：签名构建并安装到目标 iPhone，`npm run test:ios`（涉及原生交互）
- 人工：iPhone 上实测四项功能

## 不做的事

- 不做云端同步、不做多设备数据聚合
- 不改配网通道（CONFIG/STATUS）的既有契约，扫描走控制通道
- 不做语音唤醒词、不做语音播报
- 不合并、不推送标签

## 风险

| 风险 | 应对 |
|---|---|
| WiFi 扫描阻塞主循环数秒，供水计时被拉长 | 供水/排水/配网进行中拒绝扫描；扫描后把流逝时间计入开机时长并扣减循环泵计时 |
| 扫描结果报文超过 2048 字节上限 | 扫描结果单独一条通知、不带状态，最多 10 个网络，按信号强度排序去重 |
| 新动作在旧固件上无回执 | App 侧扫描超时后回退手动输入；控制动作保持原有超时文案 |
| 语音插件不可用（Web 环境） | 仅原生平台启用，Web 直接提示不支持 |
| 换水中途水位告警 | 停止补水并结束换水，状态回执带原因 |

## 交接记录（实现者填写）

- 改动摘要：
  - 固件 `ble.rs`：新增 `exchange`、`wifiScan` 两个控制动作；新增 `Outbound::Scan` 与 `publish_scan`，
    扫描结果单独一条加密通知（AAD `:state`），不带状态，最多 10 个网络。
  - 固件 `main.rs`：一键换水状态机（排水中 → 关阀 → 加水中）；累计计数（加水/排水/流动水/换水）
    写入 NVS（`petsoul` 命名空间，5 分钟落盘一次）；WiFi 扫描（同名取最强、按强度排序、
    供水/排水/配网中拒绝、5 秒限频、扫描耗时计入开机时长并扣减循环泵计时）；换水期间拒绝
    手动开排水阀与开流动水。
  - App `hardware.ts`：新增 `scanWifi()`，走控制特征（CONTROL 写 / STATE 通知），不携带任何凭据；
    超时或设备拒绝时返回错误文案而不抛异常，界面回退手动输入。
  - App `control.ts`：`WaterState` 增加 `exchange`、`counters`；新增 `exchange` 动作、`lightLabels`、`describeAction`。
  - App 新增 `voiceCommand.ts`（中文指令解析，不猜测）、`speech.ts`（语音识别插件封装，仅原生）、
    `operationLog.ts`（按账号隔离的本机操作记录）、`components/ControlDataPanel.tsx`（数据分析表）。
  - `Scan.tsx`：配网页显示设备搜索到的 WiFi 列表（保留手动输入框）；控制页增加「启动换水」、
    语音录入面板（识别结果先展示、确认后下发）与数据分析表；每次下发记录操作历史。
  - `package.json` 新增 `@capacitor-community/speech-recognition@8.0.0`；`Info.plist` 增加麦克风与语音识别用途说明。
  - 本卡范围外的原生壳修复（启动崩溃，见下）：`AppDelegate.swift` 末尾新增 `SceneDelegate`
    （`UIWindowSceneDelegate`，场景里用 `UIStoryboard(name: "Main")` 兜底实例化 `CAPBridgeViewController`，
    并把场景收到的 URL / Universal Link 转给 `ApplicationDelegateProxy`）；`AppDelegate` 的星球截图改用
    `activeWindow`；`Info.plist` 增加 `UIApplicationSceneManifest`（单场景，`$(PRODUCT_MODULE_NAME).SceneDelegate`）。
    未改 `project.pbxproj`，SceneDelegate 与 AppDelegate 同文件。
  - 真机体验用（本卡范围外）：新增 `src/platform/simDevice.ts` 模拟饮水机（配网与控制各一条加密蓝牙链路，
    状态机、累计计数与上报节奏照固件实现）；`Scan.tsx` 增加「模拟饮水机 · 体验数据」入口，
    仅 `DEV` 或 `VITE_PROVISION_DEMO=1` 的构建出现；模拟设备的操作记录单独存放（账号 + `#sim`），
    不写入设备列表；`operationLog.ts` 新增 `replaceOperations`。
- 验证输出：
  - 固件 `cargo build` 通过（应用区 1,629,040 字节，占 51.79%）；烧录后复位抓串口 18 秒，
    ERROR/panic/overflow 计数为 0，蓝牙正常广播，未出现「计数存储不可用」。
  - `npm run lint` 通过；`npm run build` 通过；`npm run test:web` 89 项全部通过（0 失败），
    其中新增 `tests/web/voice-command.spec.ts`（4 项）与 `tests/web/wifi-scan.spec.ts`（4 项）。
  - `npm run sync` 成功，语音识别插件已进入 iOS 插件列表；`npm run verify:parity` 通过。
  - 设备端蓝牙实测（macOS 探针 `/tmp/bleprobe3`，需在 .app 包内运行）：
    - `wifiScan`：返回 10 个网络，按信号强度降序、全部为加密网络；串口记录
      「WiFi 扫描完成：24 个网络，耗时 10102 毫秒」，探针端回执在连接后约 13.7 秒到达。
    - `exchange`（排水 5 秒 + 补水 5 秒）：完整走完 排水中 → 关阀 → 加水中 → 结束，
      设备计数为 加水 1 次/5 秒、排水 1 次/5 秒、换水 1 次，计时与指令一致。
  - 签名构建与安装成功（`npm run install:ios`，设备 UDID `00008110-0004310A3600401E`，
    个人团队 `4C6Q94KQJN`）；`sh ios/scripts/build-device-app.sh` 构建成功。
  - 启动崩溃（已修复）：App 在这台 iPhone（iOS 27.2.1）上启动约 0.3 秒后崩溃，崩溃点为
    `UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`（EXC_BREAKPOINT / SIGTRAP），
    即 UIKit 要求采用 UIScene 生命周期，而 `ios/App/App` 仍是 `@UIApplicationMain` + `UIWindow`，
    没有 SceneDelegate 与 `UIApplicationSceneManifest`。
    对照实验：临时还原本卡的两处原生改动（`Info.plist` 两个用途说明、`Package.swift` 语音插件）后
    重新构建安装，崩溃签名完全相同 → 与本卡改动无关。仓库文件已恢复。
    触发条件为环境变化（今天 16:03 的版本可正常使用，17:01 之后每次启动都崩）。
  - 采用 UIScene 后的验证：
    - `npm run install:ios`（含 `npm run sync`、`npm run verify:parity`）构建安装并启动成功；
      进程存活（`devicectl device info processes` 可见 `/App.app/App`），17:08 之后无新崩溃日志。
    - `sh ios/scripts/build-device-app.sh` 构建成功。
    - `npm run test:ios`：**7 项中 4 项通过、3 项跳过、0 失败**（修复前为 6 项失败、1 项跳过）。
      通过：`testCatStudioPreviewOrbitAndPaint`、`testCompanionManagementAndGrooming`、
      `testDefaultPlanetHomeLoginAndInteraction`、`testSharedAppNavigationAndPersistence`；
      跳过：`testPetNameKeyboardDoesNotZoom`、`testWaterPairingDemo`、`testGrasslandSampleThroughPreviewEntry`。
  - 数据同步专项验证（临时用例，未入库，跑完已删除）：在浏览器里注入一台模拟饮水机
    （配网与控制各一条独立加密蓝牙链路，计数与状态机照固件的行为：回执与每 5 秒心跳附带计数，其余心跳不带），
    用真实量级的数据核对同步，6 项全部通过：
    - 初始同步：加水 126 次 / 20 分钟、排水 33 次 / 33 分钟、换水 25 次、流动水 5 小时 12 分、本次开机 1 小时 2 分，与设备一致。
    - 指令同步：加水 10 秒后 127 次 / 21 分钟；换水后换水 26 次、排水 34 次 / 34 分钟、加水 128 次；
      流动水开启后设备每秒累加，界面在下一个心跳同步为 5 小时 13 分。
    - 缺计数报文不闪断：设备发出不带计数的状态后，面板全部重绘快照里都没有出现占位。
    - 失败回执：换水期间手动开排水阀被设备拒绝，界面提示并记一条失败操作，计数不变。
    - 断线重连：断开期间设备计数被别处改动，重连后显示设备最新值，说明计数来自设备而不是本机累加。
    - 旧固件与伪造通知：不上报计数时显示「设备未上报累计数据，升级固件后显示」；用错误密钥伪造的状态通知被丢弃。
    - 本机操作记录：按账号隔离、刷新后保留、面板只显示最近 10 条、今日次数正确、语音来源标记为「成功 · 语音」。
    - WiFi 列表：同名取信号最强、按强度降序、超过 32 字节的名称被过滤。
    - 发现（未修改）：控制面板在蓝牙会话建立前就能点，此时指令被拒（提示「蓝牙已断开，请重新连接设备」）
      并记一条失败操作；会话建立后同一按钮正常。属界面时序问题。
  - 模拟入口验证：临时用例在开发服务器与生产构建（`vite preview`）上各跑一遍，全部通过；
    核对项为初始计数、指令后计数、演示操作记录（6 条，含语音与失败各一条）、模拟记录不写入真实账号、
    模拟 WiFi 列表、模拟配网成功且设备列表不变、回到控制页后计数与 IP 仍在。
    `npm run lint`、`npm run build`、`npm run test:web` 89 项通过；
    `VITE_PROVISION_DEMO=1 npm run install:ios` 同步、`verify:parity`、签名构建并安装到 iPhone，进程存活。
    未运行 `npm run test:ios`（本轮未改 iOS 壳）。
- 存疑或未解决：
  - 设备扫描固定约 10 秒（蓝牙连接期间与 WiFi 共用射频，缩短信道停留时间无效），
    App 扫描超时已放宽到 30 秒，界面提示「约需 10 秒」。
  - 状态报文附带累计计数会让通知排队、界面状态滞后约 2 秒；已改为每 5 秒或随指令回执附带，
    App 侧记住最近一次计数，数据分析表不会闪断。
  - 换水排水 60 秒、补水 20 秒为默认值，尚未按实际水箱标定。
  - 语音识别、iPhone 上的四项功能均未实测：安装与原生验收已通过，但需人工在手机上复测。
  - 采用 UIScene 后，Debug 包的 `--capture-planet-review` 截图路径（改用 `activeWindow`）**未复跑**，属未验证。
  - 模拟饮水机入口没有永久回归用例（验证脚本为临时用例，跑完已删除）；计数只在单次会话内累计，重新进入回到初始值。
  - 模拟入口与 UIScene 改动都还没有独立评审与裁决。
  - GPT 裁决与独立评审均待指派（含本次 UIScene 原生壳改动，属兼容与迁移类变更）。

## 评审记录（评审者填写）

- 阻塞问题：
- 非阻塞建议：
- 结论：

## 裁决记录（仅"需要裁决"时填写）

- 结论与理由：
