# AGENTS.md

本文件是所有 AI 代理在本仓库工作的约定。它只写稳定的规则；会变的状态写在 [docs/STATUS.md](docs/STATUS.md)，每项任务的具体要求写在任务卡里，模板见 [docs/TASK_CARD_TEMPLATE.md](docs/TASK_CARD_TEMPLATE.md)。

## 1. 项目与范围

- 硅宠场域 Pet Smart App：React + TypeScript + Three.js 前端，Capacitor 8 封装 iOS 壳。登录后的首页是一颗可旋转、可缩放、可点击的 3D 猫咪星球。
- 当前只开发 iOS（最低 iOS 16，iPhone 竖屏）。`android/` 与 `harmony/` 已暂停，保留为复刻模板，不参与日常构建。
- 功能现状、待验收项和已知问题以 docs/STATUS.md 为准。不要凭记忆回答"现在做到哪了"。

## 2. 环境

| 工具 | 版本 | 用途 |
|---|---|---|
| Node.js + npm | 22+ | 前端构建、脚本 |
| Xcode | 26+ | iOS 构建、模拟器、签名 |
| Python 3 | — | 贴图烘焙等普通脚本 |
| Blender | 4.3 | `scripts/` 里 `import bpy` 的资产脚本 |
| xcodegen | — | 生成 XCUITest 工程 |
| Playwright 浏览器 | — | 首次运行前 `npx playwright install chromium webkit` |

Blender 脚本的调用方式仓库里没有记录，运行前先确认命令。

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
| `src/planet-preview/` | 3D 星球：资产加载、材质、猫、设施、首页近景。`controller.ts` 是全仓最大的 TypeScript 源文件（1371 行） | 高：性能、手势、着色器 |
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

1. 不手改生成物：`dist/`、`ios/App/App/public/`。改完 `src/` 用 `npm run sync`。
2. 不手改 `public/planet-preview/` 里的 GLB 和 `world.json`。世界布局只能用 `npm run build:planet-layout` 重建。脚本不清理旧文件，重建后检查是否留下未被 `world.json` 引用的文件。
3. 不提交密钥、证书、私钥、描述文件、API 密钥、设备密钥。`firmware/**/include/device_config.h` 是本地文件，保持忽略。
4. 不在日志、报错文案、测试快照里写入设备令牌、WiFi 密码或密钥。
5. 不删除文件而不查引用。先搜索引用，再删。
6. 不碰 `android/`、`harmony/`，除非任务卡明确要求。
7. 不自行合并到集成分支，不推送 `v*-ios.*` 标签（会触发 GitHub Actions 建立 Release 草稿）。合并与打标签由用户决定。
8. 不把没跑过的检查写成"已验证"。文档里的状态用 docs/STATUS.md 的口径：真实 / 模拟 / 占位 / 缺失。
9. 不新增或升级依赖，不改 `package.json` 的脚本和版本号，除非任务卡明确要求。
10. 不遍历 `public/planet-preview/`、`素材/`、`output/`、`.build/`、`node_modules/`。按路径读文件。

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

按改动范围跑命令，全部通过才算完成。没跑的写"未运行"，不要省略。

| 改动范围 | 必跑 |
|---|---|
| `src/`、`tests/` | `npm run lint`、`npm run build`、`npm run test:web` |
| `public/planet-preview/`、资产脚本 | 上面三项，加 `npm run sync`、`npm run verify:parity`，并检查未引用文件 |
| `ios/`、Swift、Capacitor 配置 | `npm run build:ios`；涉及界面再加 `npm run test:ios` |
| `protocol/`、`src/platform/deviceProtocol.ts` | 加 `npm run verify:water-protocol` |
| `firmware/` | 报告编译结果；未编译就写"未编译" |
| 文档 | 检查文中提到的路径和命令真实存在 |

## 8. 多模型协作

- 角色有六种：调度、架构与裁决、高风险攻坚、主力实现、批量机械、独立评审。具体型号由任务卡指定，本文件不绑定型号。
- 一张任务卡 = 一个分支 = 一个实现者。实现者只改任务卡"允许修改"里的路径。
- 评审者必须是另一个模型，不能自己评审自己。
- 命中以下任一条，任务卡标记"需要裁决"，交给架构与裁决角色：
  - 涉及安全：BLE、加密、认证、密钥。
  - 改跨模块接口或数据结构。
  - 动渲染管线、性能指标或画质降档。
  - 改动超过约 300 行，或触及 `src/planet-preview/controller.ts`、`src/provisioning.ts`、`src/platform/deviceProtocol.ts`。
  - 主力实现两次没通过验收。
  - 两个模型结论冲突。
- 同一时间，一个大文件只允许一个实现者修改。
- 交接时贴命令输出作为证据，不接受"已验证"三个字。

## 9. 已知坑

- `world.json` 的 `version` 是布局修订哈希，GLB 文件名是内容哈希，两者不同是设计如此。
- `src/views/Home.tsx` 导出的是星球首页的导航浮层，不是旧首页。
- `public/planet-preview/world.json` 有 5 万多行，不要整文件读入，需要哪一段就只读那一段。

## 10. 待确认

- 集成分支：当前工作分支 `codex/unified-capacitor` 比 `main` 多 11 个提交（2026-12-10）。任务分支从哪个分支切，待用户确认。
- 任务卡合并后是否保留。
