# 硅宠场域 · 项目架构

[第 1 页](01.png) · [第 2 页](02.png) · [第 3 页](03.png) · [网页源文件](index.html) · [功能现状](../STATUS.md) · [真机验证记录](../tasks/T-20261214-01-ota.md)

2026-12-14 版本，代码基线 `ba3caac`。向团队演示时可从一个问题开始。**点星球上的猫和点饮水舱，为什么一个可以马上显示，另一个要等待设备回复？** 猫咪形象保存在手机里，饮水舱的运行状态由开发板确认。

## 1　功能 · 一颗星球，四个入口

![猫咪伙伴、探针、扫码和母舰围绕星球首页](01.png)

| 层次 | 职责 | 源码入口 |
|---|---|---|
| 页面与状态 | React 组织页面。View 描述当前位置，AppContext 提供账号、设备、宠物和导航方法 | [App](../../src/App.tsx) · [路由](../../src/nav.ts) · [共享状态](../../src/appContext.ts) |
| 3D 场景 | Three.js 载入场景布局与 GLB 模型，管理手势、相机、角色动画和点选 | [星球页面](../../src/views/PlanetPreview.tsx) · [场景控制器](../../src/planet-preview/controller.ts) · [猫咪工坊](../../src/cat-studio/coat.ts) |
| 手机能力 | Capacitor 连接 Web 页面与 iOS。Swift 处理局域网连接、钥匙串、固件选包与验签 | [平台适配](../../src/platform/) · [局域网桥](../../ios/App/App/WaterLAN.swift) · [升级传输](../../ios/App/App/WaterOTA.swift) |
| 饮水舱 | ESP32-S3 运行 Rust 与 ESP-IDF。主循环处理命令、状态和升级互锁 | [主循环](../../firmware/esp32_s3/src/main.rs) · [蓝牙](../../firmware/esp32_s3/src/ble.rs) · [局域网](../../firmware/esp32_s3/src/lan.rs) · [升级](../../firmware/esp32_s3/src/ota.rs) |

当前开发和验收以 iPhone 为主。Android 与 HarmonyOS 暂停。产品目录包含饮水舱、投食机、猫砂盆、摄像头和定位器。购买跳转外部平台，其他品类还没有接入实物控制。

## 2　数据流 · 哪些数据由谁保存

![猫咪造型、首次配网、日常控制和 OTA 的四条路径](02.png)

- **手机本地**　[存储模块](../../src/storage.ts)按账号保存宠物资料和设备登记记录。猫咪形象由基础模型、形态参数、着色和修毛记录共同决定。档案和星球读取同一份记录。当前登录使用[本地演示账号](../../src/auth.ts)，不支持跨手机云同步。
- **iOS 钥匙串**　[配网页](../../src/views/Scan.tsx)在设备确认联网后登记。Swift 按账号和设备保存局域网地址与控制凭据。Wi-Fi 地址改变后可能需要重新扫码。
- **开发板**　独立身份分区保存每机身份，NVS 保存加密配网信息。手机日常通过 [Wi-Fi 控制模块](../../src/platform/waterLan.ts)请求状态。比如点击蓝灯，板端执行并回传状态后页面才显示变化。
- **升级**　[签名工具](../../scripts/sign-water-ota.mjs)在开发电脑上签包。iPhone 与板端分别校验，设备写入备用区，重启并确认后才报告成功。已实测 iPhone 13 从版本 2 升至 3，调试时由电脑将包放入手机私有缓存。手动从「文件」导入仍待验收。[升级操作与恢复](../hardware/WATER_OTA_PLAN.md)

**边界**　灯光、Wi-Fi 传输和双区回退已经实测。液位、饮水量、流量与抓拍图由无水路开发板模拟。云端发布、真实传感器和实时视频尚未接入。产品介绍中的监控和数字孪生属于产品目标。

## 3　UI 设计 · 从空间进入任务

![首页交互示意，六处操作分别通往猫咪、设备与商品页面](03.png)

- [首页浮层](../../src/views/Home.tsx)把扫码放在右上方，探针和母舰放在底部，中间留给星球手势。[主应用](../../src/App.tsx)保留首页场景，切回时复用。
- [母舰](../../src/views/Settings.tsx)用列表补充空间导航。点名称定位，点详情办事。[探针](../../src/views/Mall.tsx)负责看产品，[购买页](../../src/views/Purchase.tsx)提供外部链接。
- [猫咪档案](../../src/views/PetProfile.tsx)进入[工坊](../../src/views/CatStudio.tsx)，用模型即时反馈形态和毛色。[固件升级页](../../src/components/WaterUpgrade.tsx)展示版本、传输进度和重启结果。提交后只查状态，避免重复升级。

图为结构与交互示意。可在本地打开同目录 index.html 切换章节，页面复用仓库内的品牌标志和汇文明朝字体。独立分享请使用三张 PNG。
