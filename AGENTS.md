# AGENTS.md

本文件是所有 AI 代理在本仓库工作的约定。它只写稳定的规则；会变的状态写在 [docs/STATUS.md](docs/STATUS.md)，每项任务的具体要求写在任务卡里，模板见 [docs/TASK_CARD_TEMPLATE.md](docs/TASK_CARD_TEMPLATE.md)。

## 1. 项目与范围

- 硅宠场域 Pet Smart App：React + TypeScript + Three.js 前端，Capacitor 8 封装 iOS 壳。登录后的首页是一颗可旋转、可缩放、可点击的 3D 猫咪星球。
- 当前只开发 iOS（最低 iOS 16，iPhone 竖屏）。`android/` 与 `harmony/` 已暂停，保留为复刻模板，不参与日常构建。
- 功能现状、待验收项和已知问题以 docs/STATUS.md 为准。不要凭记忆回答"现在做到哪了"。

## 2. 环境

| 工具 | 版本 | 用途 |
|---|---|---|
| Node.js | 22.x ≥ 22.13，或 ≥ 24 | 前端构建、脚本 |
| npm | 随 Node.js 安装 | 按锁文件安装依赖 |
| Xcode | 26+ | iOS 构建、模拟器、签名 |
| Python 3 | 草坪烘焙另需 Pillow | 贴图烘焙等普通脚本 |
| Blender | 4.3 | `scripts/` 里 `import bpy` 的资产脚本 |
| xcodegen | — | 生成 XCUITest 工程 |
| Playwright 浏览器 | — | 默认验收前 `npx playwright install webkit`；Chromium 项目按需安装 |

运行 Blender 资产脚本前，按脚本说明确认工作目录、bpy 环境和输出路径。

## 3. 命令

| 目的 | 命令 |
|---|---|
| 浏览器开发 | `npm run dev`（`/preview-phone.html` 是手机外壳预览） |
| 静态检查 | `npm run lint` |
| 类型检查与构建 | `npm run build` |
| 构建并同步到 iOS 壳 | `npm run sync` |
| 校验 iOS 壳内 Web 资源与 dist 一致 | `npm run verify:parity` |
| iOS 模拟器构建 | `npm run build:ios` |
| Web 验收（Playwright iOS WebKit） | `npm run test:web` |
| 原生验收（XCUITest） | `npm run test:ios` |
| 重建星球世界布局 | `npm run build:planet-layout` |
| 校验水设备协议样例 | `npm run verify:water-protocol` |
| 签名打包 | `npm run release:ios`（需要 `IOS_DEVELOPMENT_TEAM`） |
| 真机安装 | `npm run install:ios`（还需要 `IOS_DEVICE_ID`） |

- `npm run test:web` 串行运行，会复用或启动 `127.0.0.1:4173` 的开发服务器。
- `npm run test:ios` 需要先 `npm run build:ios` 并安装 xcodegen。脚本自动启动目标模拟器，把安装与 XCUITest 固定到同一台（`IOS_SIMULATOR_UDID` 优先，其次 `IOS_SIMULATOR_NAME`，默认 iPhone 17 Pro）；每次重装 App，保证用例从干净数据开始。草原小样用例（`PlanetPreviewUITests`）需要 `VITE_PLANET_PREVIEW=1 npm run build:ios` 的包，否则跳过。
- 星球真机截图包用 `node scripts/verify-planet-review.mjs <目录> [对比目录]` 校验，截图必须来自真机 iPhone。

## 4. 目录

| 路径 | 内容 | 风险 |
|---|---|---|
| `src/planet-preview/` | 3D 星球：资产加载、材质、猫、设施、首页近景。`controller.ts` 集中管理场景生命周期和交互 | 高：性能、手势、着色器 |
| `src/views/`、`src/components/` | 业务页面与通用组件 | 中 |
| `src/platform/`、`src/provisioning.ts` | 相机、扫码、BLE、设备协议 | 高：安全、加密 |
| `src/nav.ts`、`src/storage.ts`、`src/auth.ts` 等 | 路由类型、本地存储、账号 | 中 |
| `scripts/` | 资产构建、iOS 构建/测试/发布、校验脚本 | 中：副作用大 |
| `public/planet-preview/` | 运行时资产：`world.json`、GLB、贴图 | 高：哈希命名 |
| `ios/` | Capacitor iOS 工程 | 高：签名、发布 |
| `protocol/`、`firmware/` | 设备协议 Schema、ESP32-S3 参考固件 | 高：安全 |
| `tests/web/`、`tests/ios/` | Playwright 与 XCUITest | 低 |
| `docs/`、`素材/`、`output/` | 状态、协议、发布、验收记录、美术源文件 | 低 |
| `android/`、`harmony/` | 暂停的平台 | 不动 |

## 5. 硬性规则

1. 不手改生成物：`dist/`、`ios/App/App/public/`。交付 iOS 壳时按第 7 节同步。
2. 不手改 `public/planet-preview/` 里的 GLB 和 `world.json`。世界布局只能用 `npm run build:planet-layout` 重建。脚本不清理旧文件，重建后对照 world.json、manifest.json 和源码直接引用核查遗留文件。
3. 不提交密钥、证书、私钥、描述文件、API 密钥、设备密钥。`firmware/**/include/device_config.h` 是本地文件，保持忽略。
4. 不在日志、报错文案、测试快照里写入设备令牌、WiFi 密码或密钥。
5. 不删除文件而不查引用。先搜索引用，再删。
6. 不碰 `android/`、`harmony/`，除非任务卡明确要求。
7. 不自行合并到集成分支，不推送 `v*-ios.*` 标签（会触发 GitHub Actions 建立 Release 草稿）。合并与打标签由用户决定。
8. 不把没跑过的检查写成"已验证"。文档里的状态用 docs/STATUS.md 的口径：真实 / 模拟 / 占位 / 缺失。
9. 不新增或升级依赖，不改 `package.json` 的脚本和版本号，除非任务卡明确要求。
10. 不遍历 `public/planet-preview/`、`素材/`、`output/`、`.build/`、`node_modules/`。按路径读文件。资产核查允许浅层列出本次重建目标目录的文件名。

## 6. 代码与文档约定

- `src/`、`tests/` 的 TypeScript：不写分号，单引号，2 空格缩进。着色器模板字符串里的 GLSL 保留分号。
- Swift：4 空格缩进，跟随 Xcode 默认。
- `scripts/` 里的 `.mjs`、`.py` 风格不统一，跟随所在文件。
- 界面文案和文档用中文。提交信息用英文祈使句，可带正文说明原因。
- 注释跟随所在文件已有的语言。
- 页面跳转用 `src/nav.ts` 的 `View` 类型，跨页面状态走 `src/appContext.ts`。
- Capacitor 插件只在 `src/platform/` 里引用，业务页面不直接 import。
- 测试优先用 `data-testid` 和无障碍角色定位元素。星球页现有的 `.planet-lab__*` 类名定位是历史例外。

## 7. 验收门禁

按本卡实际改动取下表各行的并集。一次 `npm run build:ios` 已包含 sync 和 build，一次 `npm run sync` 已包含 build。先完成当前工作树的构建再跑完整 Web 套件。多工作树共用主机时，串行独占 4173 并核实服务来自本工作树。

| 改动范围 | 验收 |
|---|---|
| Web 源码、Web 用例或测试配置 | `npm run lint`、`npm run build`、`npm run test:web` |
| 星球运行时资产或其生成器 | 生成器改动先运行对应生成命令（世界布局用 `npm run build:planet-layout`），核查引用与产物差异。执行 Web 门禁、`npm run sync`、`npm run verify:parity`。画面变化按同机位真机截图对照，性能变化记录目标机帧时间 |
| iOS 壳、Swift 或 Capacitor 配置 | `npm run build:ios`；涉及原生界面或交互时加 `npm run test:ios` |
| tests/ios/ 用例或工程描述 | `npm run build:ios` 后运行 `npm run test:ios`。安装与测试须命中同一模拟器；记录目标设备、失败和跳过项 |
| BLE 配网实现 | 执行 Web 门禁，核对 tests/web/device-protocol.spec.ts 的身份校验、加密与分片用例结果；涉及水消息 Schema、样例或固件时叠加相应门禁 |
| 水设备消息 Schema 或样例 | `npm run verify:water-protocol` |
| 固件源码或构建配置 | 按 [固件指南](docs/hardware/ESP32_S3_FIRMWARE_GUIDE.md) 编译 ESP32-S3 目标；烧录和实机联调结果单列 |
| 文档 | 核对实际文件路径、命令和相对链接；模板须用生成后的卡再验一次 |

适用门禁全部通过方可验收。“阻塞”是验收结果，任务卡保留当前流程状态。缺环境、目标设备或已有故障导致无法完成时，记录“阻塞”、原因和未运行项；无关检查标明“不适用”。

## 8. 多模型协作

- 每卡一个分支、一个实现者和一个不同模型的独立评审者。GPT 负责架构与裁决，免费模型负责业务实现和独立评审。用户明确指定 GPT 执行的架构治理卡，在卡上记录指派及独立架构评审模型。卡上记录实际模型名，可另附会话标识。
- 实现者只改本卡白名单及本卡交接区，评审者填写评审区，GPT 填写裁决区。同一时间一个大文件只派一个实现者。
- 下列情况在实施前提交 GPT，卡中填写条件名称和待决定的问题：
  - **安全边界**。改变身份校验、密钥处理、权限或账号数据隔离。
  - **兼容与迁移**。改变跨模块契约、持久化格式、旧数据归属或迁移方式。
  - **渲染与性能**。改变渲染管线、性能预算或画质降档策略。
- 超过约 300 行或涉及 controller.ts、provisioning.ts、deviceProtocol.ts，由评审者重点检查行为影响；生成物、注释和机械改名分开统计。
- 同一阻塞项经两次修复仍可复现，或评审双方核对证据后仍有影响验收的分歧，记录复现条件、备选方案和证据，交 GPT 裁决。环境或基线故障单列。裁决后由原实现者继续交付。
- 交接附命令、退出结果和脱敏输出摘要；评审记录阻塞问题和结论。

## 9. 已知坑

- `world.json` 的 `version` 是布局修订哈希，GLB 文件名是内容哈希，两者不同是设计如此。
- `src/views/Home.tsx` 导出的是星球首页的导航浮层，不是旧首页。
- `public/planet-preview/world.json` 有 5 万多行，不要整文件读入，需要哪一段就只读那一段。

## 10. 派卡基线与归档

- 派卡前获取 GitHub 远端集成分支 codex/unified-capacitor 的最新提交，从该提交切任务分支，在卡上记录目标分支和完整起始 SHA。
- 用户决定合并。已合并卡永久保留在 docs/tasks/，记录终态、验证摘要、评审与裁决结论，并关联 PR 或合并提交。
