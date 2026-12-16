# 硅宠场域 · Pet Smart App

React + TypeScript + Three.js 统一前端，Capacitor 8 封装原生壳。登录后的首页是一颗可旋转、可缩放、可点击的 3D 猫咪星球。

- 当前只开发 iOS（用户决定 D07，2026-11-25）。Android 与 HarmonyOS 暂停，等 iOS 完成后用同一份 `src/` 直接复刻。
- 功能现状、待验收项和已知问题见 [项目现状](docs/STATUS.md)。
- [项目架构图与源码索引](docs/architecture/README.md) · 三页演示图：[1](docs/architecture/01.png) · [2](docs/architecture/02.png) · [3](docs/architecture/03.png)
- [饮水舱云服务需求](docs/cloud/README.md) · [开发计划](docs/cloud/PLAN.md) · [验收标准](docs/cloud/ACCEPTANCE.md)

## 目录

| 路径 | 内容 |
| --- | --- |
| `src/` | 双端共享的页面、状态、3D 星球与原型数据 |
| `src/platform/` | 原生能力适配边界：相机、扫码、BLE、设备协议、鸿蒙桥 |
| `src/planet-preview/` | 3D 星球模块：资产加载、材质、猫、设施、首页近景 |
| `public/planet-preview/` | 星球运行时资产：`world.json`、112 个 GLB、毛毡与草坪贴图，约 17 MB |
| `ios/` | Capacitor iOS 工程（活跃），最低 iOS 16，iPhone 竖屏 |
| `android/` | Capacitor Android 工程（暂停，复刻模板） |
| `harmony/` | HarmonyOS NEXT ArkTS/ArkWeb 工程（暂停，复刻模板） |
| `firmware/`、`protocol/` | ESP32-S3 Rust 联调固件、Arduino 配网参考与设备协议 Schema |
| `scripts/` | 星球资产构建、iOS 构建/测试/发布、资源校验脚本 |
| `tests/web/`、`tests/ios/` | Playwright（iOS WebKit）与 XCUITest 验收 |
| `docs/` | 项目现状、硬件协议、iOS 发布、验收记录 |
| `素材/`、`output/` | 美术源文件、阶段交付物、已确认白模与六视图（星球重建的输入） |
| `artifacts/harmony/1.3.18/` | 历史鸿蒙未签名 HAP，与 `harmony/web-manifest.json` 成对保留 |

## iOS 开发

需要 Node.js 22+、npm 和 Xcode 26+。

```sh
npm ci
npm run dev             # 浏览器开发；/preview-phone.html 是手机外壳预览
npm run lint
npm run build
npm run sync            # 构建并同步到 iOS 壳；不要直接修改 ios/App/App/public
npm run verify:parity   # iOS 壳内 Web 资源与 dist 逐文件一致
npm run build:ios       # 模拟器构建
npm run test:web        # Playwright iOS WebKit；首次需 npx playwright install chromium webkit
```

原生验收在 iPhone 真机上运行。安装 xcodegen，连接并解锁已配对的 iPhone，再设置 `IOS_DEVELOPMENT_TEAM` 与 `IOS_DEVICE_ID`（Xcode 真机 destination ID）。

```sh
npm run sync
sh ios/scripts/build-device-app.sh
npm run test:ios
```

草原小样用例需要先执行 `VITE_PLANET_PREVIEW=1 npm run sync`，再签名构建并运行测试。

签名打包与真机安装见 [iOS 发布说明](docs/IOS_RELEASE.md)：`npm run release:ios`、`npm run install:ios`。GitHub 下载 IPA 仍需有效的苹果签名与设备授权。

## 星球资产

后续材质、光影和河鱼设计请参照[星球画质目标与审核图](素材/星球/画质目标/README.md)。

- `npm run build:planet-layout`：由已确认白模 `output/planets/cat-planet-whitebox.glb` 和阶段 2 导出资产重建 `world.json` 与世界 GLB。输出按内容哈希命名，脚本不清理旧文件，重建后请检查 `public/planet-preview/` 是否留下未引用文件。
- `python3 scripts/build-home-turf.py <源图>`：重新烘焙首页草坪贴图；源图在 `素材/星球/材质源/首页草坪/`。
- 真机画面核验：Debug 包支持 `--capture-planet-review` 启动参数（见 `ios/App/App/AppDelegate.swift`），截图包用 `node scripts/verify-planet-review.mjs <目录> [对比目录]` 校验。
- 开发期可在地址后加 `?preview=planet` 打开"草原小样"布局，用于阶段 1 美术审阅；正式包不暴露入口。原生壳里看草原小样需要带构建开关的包：`VITE_PLANET_PREVIEW=1 npm run build:ios`，然后 母舰 → 星球预览 → 返回草原小样；对应 XCUITest 用例 `tests/ios/UITests/PlanetPreviewUITests.swift` 在默认构建下会跳过。

## 暂停的平台

Android 与 HarmonyOS 的工程、脚本和历史产物都保留，不参与日常构建：

```sh
npm run sync:android      # 复刻时：同步共享资源到 Android 壳
npm run sync:harmony      # 复刻时：同步共享资源到 HarmonyOS 壳
npm run build:harmony     # 需要 DevEco Studio 与 HarmonyOS SDK
```

复刻前需要重新确认：原生插件清单、包内 Web 资源、WebGL 性能与权限、签名。鸿蒙历史状态见 `harmony/README.md` 和 `docs/verification/HARMONY_2026-10-20.md`。

## 硬件

- 设备二维码、UUID、AES-GCM 会话和报文分片已定义，BLE 配网在 App 内是真实实现。
- [饮水舱 Rust 工程与真机联调](firmware/esp32_s3/README.md)已纳入本仓库。已绑定的 iPhone 可关闭蓝牙后在同一 Wi-Fi 控制 ESP32-S3。旧 Arduino 配网参考仍独立保留。
- [饮水舱 OTA 方案](docs/hardware/WATER_OTA_PLAN.md)记录首次 USB 迁移和局域网无线升级。已在无水路开发板和 iPhone 13 实测，云端发布尚未接入。
- 协议与待完成边界见 [通信协议](docs/HARDWARE_PROTOCOL_V1.md) 和 [硬件开发资料](docs/hardware/README.md)；`npm run verify:water-protocol` 校验协议样例。

## 业务边界

- 真实：本地账号隔离与持久化、相册二维码解码、原生扫码、BLE 配网、3D 星球首页。
- 已通过开发板实测的功能包括扫码配网、局域网回执和板载灯控制。登录、饮水量、液位和抓拍图采用模拟数据，实际水路仍需实物验收。
- 缺失：云端与认证、传感器与视频、热点直连配网。

逐项说明见 [项目现状](docs/STATUS.md)。
