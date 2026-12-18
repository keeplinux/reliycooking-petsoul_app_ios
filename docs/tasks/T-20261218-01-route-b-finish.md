# T-20261218-01 路线 B 收尾：状态桥、资产裁剪、清理路线 A 与真机验收

| 字段 | 内容 |
|---|---|
| 状态 | 本轮真机验收完成，待用户决定合并 |
| 集成分支 | swiftui-app（用户 2026-12-18 指定本分支独立作业，不并入 codex/unified-capacitor） |
| 起始提交 | 895baf9af2e3582f4f2642336018e3a87f5e30fc |
| 工作分支 | `swiftui-app` |
| 实现者 | MiniMax-M4（mavis 会话 mvs_474559bfd57b44e78446a10fd0d6e924） |
| 评审者 | 待用户安排 |
| 需要裁决 | 否（用户 2026-12-18 明确指派直接实施；命中条件：兼容与迁移、渲染与性能；决定与风险记在本卡） |
| 合并记录 | 〈合并由用户决定；本卡不自行合并、不推送、不打标签〉 |

## 目标

路线 B 的原生页面 + Web 3D 孤岛在 iPhone 13 真机上完成验收：原生猫在星球上按品种花纹和毛发呈现、设备状态字段完整、资产不再携带孤岛用不到的资源、路线 A 的 Metal 星球代码不再编进 App。

## 背景

- 路线 B 现状见 docs/plans/ROUTE_B_WEB3D_HYBRID_PLAN.md 与 docs/verification/ios-native/2026-12-17-round30.md：模拟器验收完成，真机被签名和设备阻塞。
- 原生猫只有 6 种预设毛色（SilifieldCore.CatCoat），桥接目前只写 `coat.solid` 基础色和旧 `model` 字段，花纹、毛发、手绘几何都没有映射。
- 设备快照把 `online` 写死为 true，没有映射在线与设置字段。
- 猫点击只做过 Playwright 侧验证，缺原生端到端 UI 覆盖。
- 路线 A 的 Metal 渲染代码（Silifield/Rendering/ 与 PlanetRenderingTests）仍编进 App。

## 先读

AGENTS.md、docs/plans/ROUTE_B_WEB3D_HYBRID_PLAN.md、docs/verification/ios-native/2026-12-17-round30.md、ios-native/Silifield/Features/Home/PlanetWebSeed.swift、src/cat-studio/（shape、breedModel、studioMesh、fur）、src/planet-preview/companionModel.ts。

## 用户决定（2026-12-18）

1. 路线 A 的 Metal 星球代码与对应测试**彻底删除**（用户知悉这会关闭“切回路线 A 渲染”的退路；保留 git 历史可恢复）。
2. 状态桥做到“原生 6 种预设对齐 Web 品种花纹与毛发”，并补全设备字段与猫点击端到端 UI；不新增原生手绘工坊。
3. 不交 GPT 裁决，直接实施；方案与风险记录在本卡。

## 允许修改

- ios-native/Silifield/Features/Home/PlanetWebSeed.swift、PlanetSceneView.swift（仅状态桥与真机度量相关）
- ios-native/Silifield/Rendering/**（删除）、ios-native/Tests/SilifieldTests/PlanetRenderingTests.swift（删除）、ios-native/project.yml
- src/cat-studio/**、src/planet-preview/**、src/nativeHome.tsx、native-home.html、vite.config.*（仅孤岛相关）
- scripts/native/**、ios-native/WebPlanet/**（由构建脚本重建）
- tests/web/**、ios-native/Tests/SilifieldUITests/**
- docs/plans/ROUTE_B_WEB3D_HYBRID_PLAN.md、docs/verification/ios-native/**、docs/tasks/**

## 禁止触碰

- 另一个工作树 /Users/fiyhong/Project/petsoul/petsoul_app_ios 的任何文件与其未提交改动
- android/、harmony/、固件与协议 Schema、设备密钥与凭据逻辑
- package.json 的依赖与版本号；不新增依赖
- 不推送、不合并到集成分支、不打 v*-ios.* 标签

## 验收标准

- [x] 6 种原生预设毛色在星球上按对应品种花纹与毛发渲染，不再是纯色贴片（round31 模拟器与桌面 WebKit 截图；真机采样 `routineCoatApplied` 为 true，但真机截图时刻猫不在画面内）
- [x] 设备快照映射真实在线状态与设置字段，不写死 online=true（`PlanetWebSeedTests` 覆盖）
- [x] 猫点击从 Web 孤岛回到原生档案页有端到端 UI 测试覆盖并通过（round32 真机通过）
- [x] WebPlanet 不再携带孤岛用不到的字体、猫模板等资源，包体有实测对比
- [x] 路线 A Metal 代码与测试已删除，模拟器与真机构建通过
- [x] iPhone 13 真机完成安装、启动、画面截图、触控旋转缩放、首屏时间、FPS/P95、内存与长时间运行记录（内存只测到 App 进程，WebContent/GPU 进程未测，见 round32）

## 验收命令

- Web 孤岛：`scripts/native/build-web-island.sh`，再跑本工作树的 lint / build / Playwright 套件
- 模拟器：`scripts/native/build-simulator.sh`（含 verify-hybrid-island.sh）与 `xcodebuild test`
- 真机：`IOS_DEVELOPMENT_TEAM=... scripts/native/build-device.sh`，`scripts/native/install-device.sh <设备>`，真机截图与度量记录写入 docs/verification/ios-native/
- Swift 包测试保持通过

## 不做的事

- 不做原生手绘毛色工坊，不做完整 CatCoat 手绘几何搬运（原生没有该数据）
- 不改登录、配网、局域网控制、OTA 的安全逻辑
- 不宣称真机画质或性能达标，直到真机实测完成

## 风险

| 风险 | 应对 |
|---|---|
| 删除路线 A 后无法快速切回 | 依赖 git 历史恢复；本卡记录删除范围与恢复提交 |
| 毛发与花纹上星球后真机掉帧 | 先取真机基线，再按数据决定是否降档；保留 solid 回退字段 |
| 自动签名创建描述文件失败 | 记录阻塞原因，不改 bundle id；等待用户处理账号或设备 |
| 资产裁剪误删孤岛运行时资源 | 以构建产物与 Playwright 加载日志核对，裁剪前后跑同一套用例 |

## 交接记录（实现者填写）

- 改动摘要：
  - Web：`CatCoat` 增加可选 `preset`，`coatPattern`/`studioPart`/`companionModel` 透传，
    原生预设按品种花纹与毛发渲染。
  - 原生：`PlanetWebSeed` 写入完整 `coat` 并按局域网回执映射 `online`/`flowEnabled`；
    `AppModel` 记录实时状态；控制页回写；seed 身份不再含时钟。
  - 测试与取证：`PlanetWebSeedTests` 扩充；新增 `testHomeWebPlanetPickOpensNativeCat`、
    DEBUG 参数 `-seed-demo-cat`/`-planet-cat-pick`、度量文件与拉取脚本。
  - 构建：`build-web-island.sh` 按引用裁剪 `cat-templates` 与 `clips`；新增
    `build-device.sh`、`install-device.sh`、`pull-device-metrics.sh`。
  - 删除：路线 A 的 `Silifield/Rendering/`、`PlanetShaders.metal`、`PlanetRenderingTests.swift`。
  - 文档：`ROUTE_B_WEB3D_HYBRID_PLAN.md`、`ios-native/README.md`、
    `docs/verification/ios-native/2026-12-18-round31.md`。
- 验证输出：
  - `npm run lint`、`npm run build`：退出码 0。
  - `npm run test:web`：111 项通过，0 失败。
  - `scripts/native/build-web-island.sh`：退出码 0，`WebPlanet/` 约 30→29 MB。
  - `scripts/native/build-simulator.sh`（含 `verify-hybrid-island.sh`）：退出码 0。
  - `xcodebuild test`（iPhone 17 Simulator）：App 单元 20 项 / 7 suites 通过；UI 16 项 0 失败。
  - 四个 Swift 包 `swift test`：退出码均为 0。
  - 画面证据：`docs/verification/ios-native/2026-12-18-sim-cat-preset.png`、
    `2026-12-18-web-cat-full.png`、`2026-12-18-web-cat-tuxedo.png`。
- 本轮真机验收（2026-12-18，round32，详见 `docs/verification/ios-native/2026-12-18-round32.md`）：
  - 账号与签名：Xcode 登录账号 8617394620539，唯一团队是 Personal Team `4C6Q94KQJN`；
    通用目标在免费个人团队下无法注册设备，必须指定设备目标。
  - 构建与安装：`build-web-island.sh`、`build-device.sh`、`install-device.sh` 退出码均为 0。
  - 真机 UI 用例：16 项执行、0 失败（237.96 秒）。猫点击用例按用户决定“只改探针并重验”通过。
  - 指标（当前构建）：95 秒基线 FPS 中位 22、P95 中位 51 ms、App 物理内存 19.92–20.88 MiB、
    热状态 0→1；热机起步的 5 分钟长测 FPS 中位 19、P95 中位 55 ms、内存 19.85→25.85 MiB 后持平；
    静置 15 分钟后的冷机 5 分钟长测 FPS 中位 20、P95 中位 52 ms、内存 26.06–26.50 MiB 持平、
    热状态 0→1（约 94 秒）→2（约 153 秒）。两次 `contextRestoreCount` 均为 0。
  - 首屏：首条指标采样在启动后 3.74 秒（采样在 ready 后 2 秒才写），即 ready 约 1.7 秒。
- 存疑或未解决：
  - WebContent / GPU 进程内存未测：`devicectl` 只给 App 进程信息。
  - 发热：冷机 5 分钟长测中热状态 0 → 1（约 94 秒）→ 2（约 153 秒），帧率随之从 23 降到 19；
    真机帧率低于模拟器基线（中位 20–22 vs 28 fps），是否降档由用户决定。
  - 手绘 CatCoat 几何映射未做（用户决定不做原生手绘工坊）。
  - 90 秒超时路径无自动 UI 测试；多开风险未测。
  - `scripts/native/verify-native-purity.sh` 为路线 A 历史门禁，未删除。
  - 猫点击用例需要多次尝试才命中（草丛与饮水舱经常挡住行程猫），可点击窗口很窄；
    本轮只改 DEBUG 探针与用例，没有改产品拾取容差。
  - 免费团队描述文件 2026-12-25 到期，之后需重新签名安装。
