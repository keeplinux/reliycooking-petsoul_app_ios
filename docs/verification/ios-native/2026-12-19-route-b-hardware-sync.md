# 2026-12-19 路线 B 真机硬件闭环与同步记录

> 分支：`swiftui-app` · 目标平台：iOS（SwiftUI 原生壳 + 独立 Web 3D 星球岛）· 联调硬件：iPhone 13 + 正点原子 DNESP32S3（ATK-MC5640 / OV5640 + SPI SD 卡）+ 阿里云同步与签名 OTA

## 1. 本次同步包含的核心交付

### 1.1 路线收口与视觉还原（路线 B）
- 清理路线 A 与路线 C 的历史文档与校验脚本，收敛至单一 **路线 B（SwiftUI 原生 + 独立 Web 3D 入口）**。
- 对齐原版 `silifield` 视觉与字体体系：
  - **探针页（Probe）**：饮水舱 3D 模型支持 360° 水平 + 上下旋转观察，独立拦截手势不触发外层滚动与侧滑返回。
  - **猫咪工坊（CatStudio）**：对齐原版品种/毛色 3D 模型、光照与 360° 旋转交互。
  - **母舰页（Mothership）**：更名「我的真实猫」为「我的宠物」；区分真实宠物猫与星球 NPC 伙伴（补充全部 NPC 信息与真实 3D 头像）；点击定位猫咪后保留定位视角、拖动不再跳回首页初始视角；移除所有背景卡片框，整体呈现同一张纸面的无边框排版；仅在母舰入口新增设备，首页点击饮水机直接配置该设备避免重复添加。
  - **首页 3D 星球稳定性**：修复每 2 秒状态刷新重建 `WKWebView` 导致的偶发“Web 3D 星球没有加载成功”弹窗（按在线状态结构化签名更新，后台延迟刷新与无感自愈）。

### 1.2 ESP32-S3 200W 高速实时监控与抓拍（ATK-MC5640）
- 独立高速加密视频流服务（TCP `42833`，协议 `proto: 2`）：单次挑战认证后持续推送原生 JPEG 帧，逐帧走 ESP32-S3 **硬件 AES-256-CTR + 硬件 HMAC-SHA256**（预分配内部 2KB DMA 双缓冲单遍分片，单帧加密鉴权 5–7ms，彻底消除内部 DMA OOM）。
- 摄像头 DMA 迁至 Core 1（`CONFIG_CAMERA_CORE1=y`）隔离 Core 0 Wi-Fi 驱动，推流期自动暂停 BLE 广播并切换 `ESP_COEX_PREFER_WIFI` + `WIFI_PS_NONE` + 20 dBm 发射功率，断流后自动恢复。
- 双线程零拷贝乒乓推流（采集加密线程 + `stream-tx` 发送线程），开启 OV5640 硬件降噪 `set_denoise(3)` 与基于实测发送耗时的闭环码率自适应。
- iOS 端支持三档画质切换（`200W 1080P` / `200W 4:3` / `720P 极速`）、非取消式后台串行解码渲染、实时 FPS / 分辨率 / 帧体积角标与一键抓拍存相册。

### 1.3 阿里云持续同步与动画化无线 OTA
- 修复 ESP32-S3 `mbedTLS` 外部内存分配（`CONFIG_MBEDTLS_EXTERNAL_MEM_ALLOC=y`），开发板持续在线并定时同步状态到阿里云，App 跨网自动切换云端同步视图。
- 固件升级支持四阶段进度引导（`拉取校验` → `无线传输` → `写入重启` → `升级完成`）、实时下载/传输速率动画、重启状态监测与构建号跃迁提示。

## 2. 真机验收与自检结果（2026-12-19）

| 检查项 | 状态 | 实测摘要 |
| --- | --- | --- |
| `DeviceLAN` Swift 单元测试 | 通过 | 44/44 通过（含 `WaterStreamClientTests` proto v2 握手解密、OTA 验签与状态机） |
| `DeviceProtocol` / `SilifieldCore` / `DeviceLink` 单测 | 通过 | 随包回归全部通过 |
| `scripts/native/verify-hybrid-island.sh` | 通过 | Web 3D 岛隔离边界与构建产物一致 |
| iPhone 13 实时监控 XCUITest（`testLiveCameraStreamOnRealDevice`） | 通过 | 实测 `1920×1080`（207W）稳定 **10.0–12.3 FPS**（`grab=2–3ms, enc=6ms, tx=79–92ms`, 单帧 ~47KB），连续 217 帧零断流，阿里云同步保持 `云端在线`；截图见 [2026-12-19-device-camera-200w.png](2026-12-19-device-camera-200w.png) |
| 无线 OTA 真机升级 | 通过 | 已在真机与阿里云通道实测多轮升级至 `build 12`；当前板载 `build 13`，阿里云已发布签名包 `build 14`（`water-atk-s3-16-v1-14.waterota`） |

## 3. 下次同步与环境恢复清单

1. **拉取最新代码**：
   ```bash
   git fetch origin
   git checkout swiftui-app
   git pull origin swiftui-app
   ```
2. **本地非入库机密文件（需在开发机本地保留，严禁提交 Git）**：
   - `firmware/esp32_s3/src/device_config.rs`（开发板序列号与设备密钥）
   - `~/.config/petsoul-ota/lab-p256.pem`（OTA P-256 签名私钥，权限 `0600`）
   - 阿里云运维 SSH 密钥与服务端配置
3. **当前硬件与云端基线（截至 2026-12-19 23:10）**：
   - 开发板：`SF000002`（正点原子 DNESP32S3，16MB Flash + 8MB Octal PSRAM + ATK-MC5640），当前运行 **`build 13`**（`ota_1` 分区 `0x820000`）。
   - 阿里云 OTA 通道：`water-atk-s3-16-v1` 最新签名包为 **`build 14`**（可直接在 App 内点击检查更新测试 `构建 13 → 构建 14`）。
   - iPhone 13：已安装并运行对应本提交的 `硅宠场域 Dev`（`com.pawlink.silifield.dev`）。
4. **常用重建命令**：
   - 重建 Web 3D 岛资源：`sh scripts/native/build-web-island.sh`
   - 校验混合岛边界：`sh scripts/native/verify-hybrid-island.sh`
   - 构建 ESP32-S3 固件：`bash scripts/build-water-atk.sh <build号>`
   - 签名 OTA 包：`node scripts/sign-water-ota.mjs <build号> water-atk-s3-16-v1`
