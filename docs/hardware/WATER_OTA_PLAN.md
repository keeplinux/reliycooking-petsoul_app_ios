# 宠物饮水舱无线固件升级方案

## 已实现的实验板版本

适用范围为无实体水路、开启仿真的 ESP32-S3 16 MiB 开发板。已通过 USB 迁移。手机在「母舰 → 已配网的宠物饮水舱 → 固件升级」导入「文件」里的 .waterota，核对版本和大小后确认。设备需空闲无告警，手机保持同一 Wi-Fi 和 App 前台。传输中可以取消，提交后只查询状态。若重启超过 90 秒，返回控制页核对版本。设备地址变化时仍需重新扫码。当前不提供互联网发布、更新说明或历史回退原因。

在仓库根目录执行下列命令。将 N 换成未使用的更高构建号。仅实验板使用 ota-lab，允许在未接 XL8574 且开启仿真时执行自检。正式硬件需单独分配型号、密钥和自检条件。

```sh
bash scripts/build-water-ota.sh N
node scripts/sign-water-ota.mjs N
node scripts/verify-water-integration.mjs
```

签名脚本读取仓库外 WATER_SIGNING_KEY 指定的 P-256 私钥，默认路径为 ~/.config/petsoul-ota/lab-p256.pem。仅将 .build/water-ota/N/Water-N.waterota 送到手机。App 与固件固定同一[公钥](../../firmware/esp32_s3/ota-public.hex)。[完整协议](../tasks/T-20261214-01-ota.md)中，42831 保留控制和查询，42832 每帧加密并回执。设备在写入前检查签名，写完回读整包摘要，核验后才切换。保存的配网信息可解密、必要服务和执行器检查通过才确认。路由器暂时离线不会导致回退。

### 仅用于真机调试的文件导入

普通启动使用系统文件选择器。升级包在 Mac 上时，先通过隔空投送存入手机「文件」，App 不会列出电脑上的包。也可以对已授权的无水路实验板，用 Xcode 调试版将签名文件复制到 App 私有缓存，再指定同一构建号启动。以下命令只复制文件，不会发起升级。请先设置 IOS_DEVICE_ID 和 N。

```sh
xcrun devicectl device copy to --device "$IOS_DEVICE_ID" --domain-type appDataContainer \
  --domain-identifier com.pawlink.petwater --source ".build/water-ota/$N/Water-$N.waterota" \
  --destination "Library/Caches/Water-$N.waterota"
```

Xcode 启动环境变量 WATER_OTA_TEST_BUILD 设置为该数字，或在专用 XCUITest 中传入同名 launchEnvironment。仍需在控制页点「固件升级 → 选择升级包」，核对当前和目标版本，再点「确认升级」。测试期间只替换文件来源，签名、设备互锁及确认流程相同。正式构建不编译此入口。不要将自动点确认的脚本放进日常真机回归套件。

### 旧板迁移和恢复

[迁移准备工具](../../scripts/prepare-water-migration.py)只处理原单区实验板。先逐机确认芯片、容量、加密和安全启动状态、授权、旧分区和完整备份。在 ESP-IDF 5.3 Python 环境中，基线构建号 1 生成后执行 `python3 scripts/prepare-water-migration.py <仓库外私有目录中的整板备份路径>`。每次用新目录。工具对比本地身份、验证备份和加密副本，生成私有身份和启动数据，不烧录。密钥文件在该目录的上一级，须和备份分开保管。可用[离线恢复工具](../../scripts/verify-water-backup.py)执行 `python3 scripts/verify-water-backup.py <备份目录> <恢复密钥文件>`。末尾可追加仓库外私有目录下的新文件路径，输出明文镜像供受控恢复。完成烧录及恢复校验后清理明文原始备份、恢复副本及 identity.bin。恢复密钥和签名私钥用途不同，均需另行离线保管。工具不会操作串口。

本次实验板由 USB 直接初始化 A 为有效基线，factory 保留相同程序，恢复时仍需 USB。保留原 NVS，未启用 Flash 加密，物理访问仍可读取身份。严禁在已迁移板上再刷单区表。

## 后续发布设计与验收目标

下文为完整目标，含尚未实现的发布服务、恢复程序与量产安全要求。

优先支持 **iPhone 选择签名包，在家庭 Wi-Fi 内更新**。联调无需部署云服务或开启蓝牙。正式发布时增加 **饮水机通过 HTTPS 自行下载**。两种模式共用固件包、签名验证、分区写入、开机自检和升级记录。

| 方式 | 适用场景 | 手机退出时 |
|---|---|---|
| App 局域网传输 | 开发板、内测、无互联网现场。开发人员把签名包放到 iPhone「文件」，App 导入后推送到已绑定设备 | 传输中断则旧版本继续工作。第一版从头重传。写入完成且已授权切换后，设备自行完成自检 |
| 设备 HTTPS 拉取 | 正式发布。App 选择版本，设备从预设发布站点取得签名清单和镜像 | 设备接受请求后可独立完成。回到 App 后查询最终状态 |

用户路径为 **母舰 → 设备管理 → 宠物饮水舱 → 固件升级**。先展示当前版本、目标版本、包大小和更新说明。确认后依次显示「等待设备空闲」「传输中」「校验中」「正在重启」「设备自检」。只有重新读到目标版本和有效启动标记后才显示成功。设备失联显示「等待设备重新连接」，旧版本恢复则显示回退原因。旧设备未报告 OTA 能力时显示「需要 USB 初始化」，不展示可执行升级按钮。

## 第一次需用 USB 迁移

迁移前的开发板为 ESP32-S3、16 MiB Flash、DIO、80 MHz。[旧分区表](../../firmware/esp32_s3/partitions.csv)只有 3 MiB 的 factory 应用区，当前应用镜像约 1.62 MiB。固件还依赖每台设备独有的 `device_config.rs`，直接分享现有二进制会暴露设备凭据。**必须先拆分设备身份，再制作通用升级包。**

1. 先在备用板验证。核对芯片及 Flash 参数、旧版程序、原机身码和 NVS 可恢复性。备份按设备加密保管，不上传到仓库或发布站。现有序列号、配网密钥和 Wi-Fi 配置的解密方式需兼容，避免用户重新绑定。
2. 经 USB 将原有每机身份写入独立的受保护数据区，运行时按设备读取。保留现有 NVS 地址、命名空间及加密配置。装入不含设备密钥的恢复固件和首个可升级版本。出厂身份分区独立管理，普通 OTA 无权改写。发行前用两个不同身份的设备验证相同镜像、各自的二维码和独立数据。
3. 构建配套的 ESP-IDF 引导程序、分区表与应用，显式启用回滚并检查引导程序尺寸；默认 espflash 引导程序不能假定已支持所需回滚。联调版不写不可逆 eFuse，生产前另行评审 Secure Boot V2、Flash 加密、加密 NVS 及密钥轮换。预留密钥分区本身不能提供保密性。
4. 迁移后首次由恢复程序验证并选中已签名的 A 区基线，A 启动自检成功并确认有效，再允许第一次无线写 B。先完成一次故障回退演练。迁移后禁止沿用旧单区烧录命令。若 USB 迁移中断，必须用受控备份恢复，不能依赖尚未初始化的 A/B 回滚。

### 16 MiB 候选布局

[候选 CSV](ota/partitions-16mb.proposed.csv)与现行烧录路径分开。按 [ESP-IDF 分区规则](https://docs.espressif.com/projects/esp-idf/en/v5.3/esp32s3/api-guides/partition-tables.html)保留前部位置并为应用区使用 64 KiB 对齐。

| 分区 | 起点 | 容量 | 作用 |
|---|---|---:|---|
| nvs、phy_init | 0x9000、0xF000 | 24 + 4 KiB | 保留原配置和射频数据 |
| factory | 0x10000 | 3 MiB | 经 USB 部署的恢复应用，日常无线更新不写 |
| otadata | 0x310000 | 8 KiB | 记录启动分区和验证状态 |
| identity、nvs_keys | 0x312000、0x318000 | 24 + 4 KiB | 每机身份及 NVS 密钥预留 |
| ota_0 | 0x320000 | 5 MiB | A 应用区 |
| ota_1 | 0x820000 | 5 MiB | B 应用区 |
| 未分配 | 0xD20000 | 2.875 MiB | 留给后续功能 |

保留 factory 的开发方案不启用硬件防降级。若量产改用 eFuse 防降级，需按[乐鑫 OTA 限制](https://docs.espressif.com/projects/esp-idf/en/v5.3/esp32s3/api-reference/system/ota.html)重审 factory 分区、恢复流程和安全版本预算。该表已用于实验板，未验证量产安全配置。

## 软件实现边界

**签名包**由发布流水线生成。清单包含产品、板型与硬件版本范围、分区布局版本、最低引导版本、应用版本、单调构建号、包长度、SHA-256、签名密钥 ID 和发布说明。签名覆盖确定性编码的清单及镜像摘要，镜像本身也按 IDF 支持的格式签名。发布私钥离线保存，独立于扫码控制密钥。App 先检查，设备再次独立验签、检查硬件范围和版本、拒绝重放及降级。联调可先使用[乐鑫软件验签机制](https://docs.espressif.com/projects/esp-idf/en/v5.3/esp32s3/security/secure-boot-v2.html#signed-app-verification-without-hardware-secure-boot)。仅发布签名后的应用镜像及清单，禁止包内含每机密钥、完整 Flash、NVS 或引导程序。

**App 与传输**。在现有 [Swift 局域网桥](../../ios/App/App/WaterLAN.swift)和 [Rust 服务](../../firmware/esp32_s3/src/lan.rs)扩展能力协商。已认证的 status 增加固件版本、硬件型号、OTA 协议版本、运行分区和最近结果。控制面新增预检、开始、状态、取消和完成命令，按任务 ID 幂等处理。当前短连接的 512 字节明文和 2048 字节请求信封只适合控制。文件使用专用加密流，Swift 原生分块读取，按设备与任务绑定会话挑战、方向、偏移及长度，保证每帧 nonce 唯一。固件逐块写入非运行区并返回已确认偏移，拒绝越界、乱序和重复写入。控制页保留状态查询，互斥处理多控制端。首次实现不依赖 iOS 退到后台后持续传输。

**设备直连发布站**。设备只接受版本 ID，使用限定域名和受信任根证书校验服务器，禁止手机指定任意下载地址或跳过 TLS 验证。先校验清单，使用 [ESP HTTPS OTA](https://docs.espressif.com/projects/esp-idf/en/v5.3/esp32s3/api-reference/system/esp_https_ota.html) 分段获取应用，在提交启动分区前完成摘要与签名核验。保留测试、灰度、正式三个发布范围。暂停发布仅阻止新任务，已经生效的版本通过更高构建号的修复包处理。外网远程发起还需要账号与设备授权服务。

**执行器与启动保护**。加水、排水、换水或有告警时拒绝启动。空闲后停止循环，确认泵停和阀门处于安全位置，锁住物理按键、语音和远程执行命令，水位保护和看门狗继续运行。未具备安全确认条件的实物禁止更新。下载失败、取消、空间不足或验签失败时放弃待写分区，仍用当前固件。仅在镜像通过校验后切换下一启动分区。

启用 `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`。新固件首次启动先让执行器保持安全，再检查身份、NVS、主循环、通信模块和关键外设，设置自检超时与看门狗。成功调用 `esp_ota_mark_app_valid_cancel_rollback()`，失败使用 `esp_ota_mark_app_invalid_rollback_and_reboot()`。自检未确认即复位按[乐鑫回退流程](https://docs.espressif.com/projects/esp-idf/en/v5.3/esp32s3/api-reference/system/ota.html)恢复上一有效版本。路由器暂时离线不作为自检失败的唯一条件。确认前保持 NVS 向后兼容，回退后可继续原绑定。若重启后 DHCP 地址变化，拟通过 Bonjour 重新发现并校验原设备身份，禁止仅按 IP 认领。

## 上线验收

| 阶段 | 必须看到的结果 |
|---|---|
| USB 基线 | 原机身码仍可用，绑定与 Wi-Fi 配置保留，A 已确认，恢复应用有独立恢复路径 |
| 局域网升级 | 关蓝牙，iPhone 传包，A → B → A 两轮成功。每轮重连并核对版本、灯光、液位、饮水量和执行器安全状态 |
| 故障注入 | 错型号、超长、签名错误、旧包、手机退出、传输中断电、写完未确认复位、故意自检失败。旧版可用或明确回退，泵阀不误动作 |
| 正式渠道 | 两台不同身份设备共用一个包。无效证书、越权设备、错误灰度范围均被拒绝，手机退出后设备可完成更新，能查询最后结果 |

以下命令只做静态校验。工程根目录可执行 `node scripts/verify-water-integration.mjs`。在已初始化的 ESP-IDF 5.3 环境中，可用以下命令独立复核候选布局。命令不连接硬件。

```sh
mkdir -p .build/esp32-s3
python3 "$IDF_PATH/components/partition_table/gen_esp32part.py" --flash-size 16MB --verify \
  docs/hardware/ota/partitions-16mb.proposed.csv .build/esp32-s3/partitions-proposed.bin
```
