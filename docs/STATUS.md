# 项目现状

更新日期：2026-12-10。本文是当前状态的入口。`素材/星球/技术规划/` 下的规划与审阅文档是当时的验收记录，其中"当前"字样不代表现状。

## 1. 平台范围

- iOS 是唯一活跃平台（用户决定 D07，2026-11-25）。
- Android 与 HarmonyOS 暂停，工程保留为复刻模板；iOS 完成后用同一份 `src/` 直接复刻。
- `npm run sync` 和 `npm run verify:parity` 只覆盖 iOS。

## 2. 本次核查结果（2026-12-10）

| 检查 | 结果 |
| --- | --- |
| `npm run lint` | 通过 |
| `npm run build`（tsc + vite） | 通过 |
| `npm run test:web`（Playwright iOS WebKit） | 40 项通过 |
| `npm run verify:parity` | 通过：iOS 壳内 Web 资源与 dist 逐文件一致（147 个文件） |
| `npm run build:ios` | 通过 |
| `npm run test:ios`（XCUITest） | 未运行：本机 macOS 27.2.1 的 AMFI 拒绝执行 Xcode 26.6 的 `DTServiceHub`，测试运行器连不上，与仓库代码无关，见 `docs/verification/ios/NATIVE_ACCEPTANCE_T-20261210-03.md` |

## 3. 功能现状

| 能力 | 状态 | 说明 |
| --- | --- | --- |
| 3D 星球首页 | 真实 | 登录后首页，见第 4 节 |
| 本地账号与数据隔离 | 真实 | localStorage 按账号分 key；宠物媒体与采集草稿入 IndexedDB |
| 扫码 | 真实 | 原生扫码插件；相册用 jsQR 解码，非法码拒绝，不会随机生成设备 |
| BLE 配网 | 真实 | 校验机身身份 → AES-256-GCM 加密下发 WiFi → 收到联网回执才登记 |
| 登录 | 模拟 | 固定演示账号，登录即注册（`src/auth.ts`） |
| 宠物模型与品种 | 占位 | 用 seed 在本地生成模型，品种显示"待填写" |
| 设备详情数据 | 占位 | 图表、录像、读数为空态或演示序列；水泵与灯光只弹提示 |
| 热点直连配网 | 缺失 | 入口直接报错（`src/views/Scan.tsx`） |
| 云端、认证、传感器、视频 | 缺失 | — |

## 4. 3D 星球

- 运行时资产：`public/planet-preview/world.json` 加 112 个 GLB（约 17 MB），逐个 SHA-256 校验；InstancedMesh 加最多 3 级 LOD。
- 内容：大陆、火山、两极、海洋、云、树洞猫窝、猫爬架、攀爬山、木桥、爪爪溪、1 只行程猫加 3 只 NPC 猫、饮水舱。
- 交互：拖动旋转、双指 24 倍缩放、双击复位、点击猫或饮水舱进入档案/设备页、猫的行程自动播放、低画质与减少动态。
- 全部 GLB 无贴图、动画与骨骼；毛绒质感由运行时材质与着色器生成。
- 开发期另有"草原小样"布局（`?preview=planet`，使用 `manifest.json` 和阶段 0 基线资产），用于阶段 1 美术审阅；正式包不暴露入口。原生壳里进入草原小样需要带构建开关的包：`VITE_PLANET_PREVIEW=1 npm run build:ios`，然后 母舰 → 星球预览 → 返回草原小样；对应 XCUITest 用例（`tests/ios/UITests/PlanetPreviewUITests.swift`）在默认包下自动跳过。

## 5. 星球路线图进度

规划见 `素材/星球/技术规划/3D_APP实施总规划.md`（阶段 0–6）。

| 阶段 | 文档口径 | 实际 |
| --- | --- | --- |
| 0 基线与验收规格 | 完成（iOS 范围） | 一致 |
| 1 技术与美术小样 | 进行中，未通过 | 美术确认、Capacitor 壳内验证、iPhone 13 性能均未完成 |
| 2 正式资产库 | 无验收文档 | 已导出 32 类 64 变体（131 个 GLB、64 个 .blend）；世界布局引用其中 101 个模型 |
| 3 完整静态星球 | 未开始 | 世界布局、六视图、连续旋转已具备，未做阶段验收 |
| 4 动态环境 | 未开始 | 风、水面、熔岩、云与动态开关已实现 |
| 5 猫咪与业务互动 | 未开始 | 行程猫、NPC 猫、点击进入档案/设备已实现 |
| 6 实机优化与验收 | 未开始 | 未做 |

阶段 1 的通过标准要求先冻结材质参数再批量制作阶段 2，实际顺序已越过该关卡。这是既有事实，不是本次改动引入的。

## 6. 待验收与阻塞

1. 美术确认：毛绒质感、比例、色彩、投影。
2. 真机：iPhone 13 性能；Capacitor 壳内画面与交互；自动降档阈值未实现。阶段 1 小样的桌面读数为 29 FPS、P95 49.9 ms（2026-11-25），高于初始目标 30 FPS、P95 ≤ 40 ms；当前世界布局没有性能测量。
3. 资产：猫骨骼与动画、贴图、KTX2 链路；`grassland_a`、`cat_a` 不在阶段 2 导出中。
4. 硬件：固件未烧录，无实机联调。
5. 其他平台：鸿蒙 HAP 未签名；Android 未重新编译。
6. 本机 XCUITest 无法运行：macOS 27.2.1 的 AMFI 拒绝执行 Xcode 26.6 携带旧私有授权的 `DTServiceHub`（详见 `docs/verification/ios/NATIVE_ACCEPTANCE_T-20261210-03.md`）。安装与 macOS 27.2.1 匹配的 Xcode 27.x 后解除。

## 7. 已知问题

- `world.json` 的 `version` 是布局修订哈希，GLB 文件名是内容哈希，两者不同是设计如此。
- 星球资产构建脚本不清理旧文件。2026-12-09 删除了历史遗留的 `world-7e97230c5d.glb` 和 10 个未引用的地形 GLB；重建后请复查未引用文件。
- 阶段 2 缺少清单、报告与贴图目录；规划文档自 2026-11-25 起未更新。
- `tests/ios/ParityTests.xcodeproj` 是 `xcodegen` 的生成物，但已被 Git 跟踪。
- `src/views/Home.tsx` 现在导出的是星球首页的导航浮层，不是旧首页；文件名容易误解。

## 8. 2026-12-09 清理记录

- 删除未引用资产：`public/planet-preview/` 里的 `world-7e97230c5d.glb` 和 10 个地形 GLB（目录由 22.9 MB 降到 16.8 MB，iOS 包内 Web 资源由 150 个降到 138 个）、`public/icons.svg`、`src/assets/` 下 5 个未引用图片。
- 删除死代码：`src/components/HomeScene.tsx`、`src/sceneLoop.ts`。
- 删除过期文档：`docs/app-features.html`、`docs/architecture.html`。它们描述已删除的 `config.ts` 与 `HomeScene.tsx`，并把相机解码和 BLE 写成模拟。
- 停用安卓基线校验：删除 `scripts/verify-baseline.mjs` 和 `verify:baseline` 脚本。`docs/verification/android-baseline.json` 保留为 v1.3.16 导入记录。
- 修正世界资产状态：`scripts/build-planet-layout.mjs` 不再沿用阶段 1 小样的 `assetStatus` 与 `limits`；重建后世界 GLB 字节不变。
- 保留：Android 与鸿蒙工程（复刻模板）、`素材/` 与 `output/`（星球重建输入和阶段交付物）、历史验收记录、鸿蒙 1.3.18 未签名 HAP。
