# 硅宠饮水舱与 iPhone 联调

当前联调以本目录的 Rust 工程为准。它来自固件仓库 `software_v1.0.0/esp32_s3` 提交 `b08c1f5a822e38b212f4ff2cdef7c075cd6e51b7`，对应 App 基线 `bd532dfbdbdea74717c28a84c23b5ce0fbaf739a`。源码、Cargo 锁文件和适配后的 [NimBLE](vendor/esp32-nimble/VENDOR.md) 随仓库提供，不需要另一个 Git 仓库。原始硬件 PDF 和历史日志留在原仓库。[引脚资料](hardware.md)仅供核线，实物与原理图需另行核实。

## 已迁移的开发板

当前联调板使用[局域网 OTA](../../docs/hardware/WATER_OTA_PLAN.md)。按链接中的实验板步骤编译、签名并在手机导入。禁止对该板执行下文单区烧录命令。设备身份存放在独立分区，实验板未启用硬件加密。

## 旧单区设备在仓库根目录编译

本机使用 ESP-IDF 5.3、Xtensa Rust 工具链 `esp`、ldproxy、espflash、Node.js 和 Git。构建脚本默认使用仓库旁的 `../.tools`，也可以用 `PETSOUL_TOOLS_DIR` 指向包含 `esp-idf-v5.3`、`espressif`、`export-esp.sh` 的目录，或提前初始化 ESP-IDF 和 Rust 环境。依赖按 Cargo.lock 锁定，镜像设置见 [.cargo/config.toml](.cargo/config.toml)。

```sh
node scripts/verify-water-integration.mjs
npm run verify:water-protocol
bash scripts/build-water-firmware.sh SF000001
```

- 现有板子沿用原机身码。在新电脑上先从受控备份恢复本机的 `.build/factory/<SN>/qr-payload.json`，不要重新生成相同序列号的密钥。全新的设备才用 `node scripts/create-device-qr.mjs <新序列号> smart-water` 创建独立身份。
- 构建脚本校验出厂记录，在 Git 忽略的 `src/device_config.rs` 写入本机配置，随后执行 `cargo build --locked`。如果存在不同配置会停止，换板应使用独立工作目录或先妥善备份原配置。模板的全零密钥不能用作真实身份。
- 若出厂文件暂时缺失，且本机保留了此前已核对的配置，可显式执行 `bash scripts/build-water-firmware.sh SF000001 --reuse-local`。只接受本脚本生成的同型号、同序列号、仅限本人读取的配置。此时未重新核对二维码。若出厂记录存在，仍须与其完全一致。
- 只编译，不连接串口。产物为 `.build/esp32-s3/xtensa-esp32s3-espidf/debug/petsoul_firmware`。当前程序含设备密钥，配置、二维码、编译缓存和二进制都不得上传。不要将此文件打进 iOS 包或公共 Release。

## USB 写入仅适用于当前单分区开发板

已联调的板子是 ESP32-S3，16 MB、DIO、80 MHz。只有需要改变板上固件时才写入。先核对端口和板型，停止所有水路操作。以下命令显式选择[现行分区](partitions.csv)，迁移 OTA 后禁止再用这条命令。为避免默认参数误刷，未配置 cargo run 自动烧录。

```sh
: "${ESP32_PORT:?请先设置开发板的串口路径}"
espflash board-info --port "$ESP32_PORT"
espflash flash --port "$ESP32_PORT" --flash-size 16mb --flash-mode dio --flash-freq 80mhz \
  --partition-table firmware/esp32_s3/partitions.csv --target-app-partition factory \
  .build/esp32-s3/xtensa-esp32s3-espidf/debug/petsoul_firmware
```

## 联调顺序

1. 按[项目说明](../../README.md)同步 iOS，使用同一台已签名 iPhone。开发板单独供电，首次在首页扫码。配网时开蓝牙，让板子推荐附近 2.4 GHz 网络，核对后只在手机输入密码，允许本地网络。
2. 关闭手机蓝牙。在母舰的设备管理进入 Wi-Fi 控制，检查运行秒数变化和模拟数据标记。点蓝灯后观察板载灯，再恢复自动。已有绑定可直接从此步开始。
3. 保持同一 Wi-Fi，重启 App 和板子，检查自动联网和状态恢复。初次联网失败后固件约每 35 秒重试。路由器若重新分配地址，当前版本需重新扫码。未连接真实水路时，仅按[验收记录](../../docs/tasks/T-20261213-08-water-lan.md)判断仿真结果。
4. iPhone 已有可用绑定时，`npm run test:ios` 包含[只读重连用例](../../tests/ios/UITests/WaterLanUITests.swift)。使用仓库规定的真机环境变量，不自动扫码、输密码或驱动执行器。

| 链路 | 手机端 | 设备端 |
|---|---|---|
| 扫码及配网 | [配网页](../../src/views/Scan.tsx)、[蓝牙](../../src/platform/hardware.ts) | [GATT](src/ble.rs)、[加密分片](src/proto.rs) |
| Wi-Fi 回执 | [会话](../../src/platform/waterLan.ts)、[iOS 桥](../../ios/App/App/WaterLAN.swift) | [局域网服务](src/lan.rs)、[主循环](src/main.rs) |
| 仿真状态和照片 | [状态解析](../../src/platform/control.ts) | [读数](src/sim.rs)、[照片](src/photo.rs) |

修改跨端指令时同步修改对应两侧并执行上述检查。静态检查只比对常量及分区边界，实际加密、执行和断线恢复仍需真机验收。[OTA 设计](../../docs/hardware/WATER_OTA_PLAN.md)已有无水路实验板实现。
