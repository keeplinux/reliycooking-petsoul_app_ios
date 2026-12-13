# T-20261213-04 扫码后蓝牙自动连接与远程控制

- 状态为进行中。目标分支 codex/unified-capacitor。工作分支 codex/water-pairing，承接 T-20261213-03 尚未提交的改动，起始 SHA a924f1e687061850af367019fbad05c2ff8106d2。
- 范围分两侧。App 侧：扫码后按机身序列号自动发现并连接蓝牙、新增加密控制会话与控制面板（src/platform/discovery.ts、src/platform/control.ts、src/platform/deviceProtocol.ts、src/platform/hardware.ts、src/platform/pairingDemo.ts、src/views/Scan.tsx、src/views/Device.tsx、tests/web/ble-control.spec.ts）。固件侧在 petsoul_software_v1.0.0 仓库分支 feat/ble-app-control：Rust 实现 BLE GATT 配网与控制，保留清水泵、循环泵、排水舵机、灯光与水位告警。
- 安全边界。控制通道沿用机身二维码密钥、每次连接重新生成的 challenge 与 AES-256-GCM；密钥只在本次扫码会话内存放，不写入本地存储；固件一次连接只接受一次配网写入，控制指令带 requestId 重放窗口；控制会话与配网会话相互独立，设备只允许一个连接。
- 兼容与迁移。配网四个特征、20 字节分片与 AAD 保持不变，既有扫码配网流程不改；控制与状态为新增特征 28a00005 / 28a00006，固件与 App 必须同时升级才能使用控制功能。
- 验收。App 侧执行 lint、build、test:web；固件执行 cargo build、真机烧录与蓝牙探测；iPhone 真机验证扫码后自动连接与远程控制。

## 交接记录（实现者填写）

- 实现者：MiniMax-M4（会话 mvs_331cb83d42094ad6be510e7a9f675bfb）。
- 改动摘要：
  - App 侧（工作分支 codex/water-pairing，未提交）：`src/platform/discovery.ts` 扫码后按广播名 `SF-<SN>` 自动发现设备；`src/platform/control.ts` 独立加密控制会话；`src/platform/deviceProtocol.ts` 新增 CONTROL / STATE 特征；`src/platform/hardware.ts` 先自动发现再回退系统选择器；`src/views/Scan.tsx`、`src/views/Device.tsx` 控制面板与入口；新增 `tests/web/ble-control.spec.ts`。
  - 今日补充：`discoverDeviceId` 在平台没有扫描能力或扫描启动失败时立即回退系统选择器（此前会同步抛错，T-20261213-03 的 6 个用例因此失败）；`tests/web/water-pairing.spec.ts`（T-20261213-03 的未提交文件）里 `test.use({ trace: 'off' })` 写在 describe 内会让整套 Playwright 加载失败，已删除该行。
  - 固件侧（仓库 petsoul_software_v1.0.0，分支 feat/ble-app-control，未提交）：`src/ble.rs`、`src/proto.rs`、重写的 `src/main.rs`、`src/device_config.rs`（已 gitignore）、`partitions.csv`、收编 `vendor/esp32-nimble`。
  - 今日修复，均为烧录后实测发现：主任务与 NimBLE 宿主任务栈为默认 3584 / 4096 字节，NimBLE 初始化时主任务栈溢出，设备进入重启循环、从不广播，`sdkconfig.defaults` 调为 8192 / 8192，系统事件任务 4096；`src/servo.rs` 未显式设置 LEDC 分辨率，hal 默认 8 位在 50 Hz 下分频约 6250 超出上限并与水泵已占用的 APB 时钟冲突，初始化返回 ESP_FAIL 触发 panic，改为显式 14 位并为定时器、通道、初始占空比分别打印失败原因。
- 验证输出：
  - 固件 `cargo build`：通过（仅 vendored crate 3 条 warning）；镜像 1,565,120 字节，占 factory 分区 49.75%。
  - 烧录：`espflash flash --partition-table partitions.csv --target-app-partition factory`，`Flashing has completed!`。
  - 串口启动日志（复位后 25 秒）：0 次重启、0 次 panic，`[INFO] 蓝牙配网与控制已启动：SF-SF000001`，NimBLE 已开始广播；另有 `Petsoul firmware started — XL8574 NOT FOUND, using BOOT button (IO0)`，当前摄像头模组在位，XL8574 不工作。
  - macOS CoreBluetooth 探针（只读，身份取自本机 `.build/factory/SF000001/qr-payload.json`，未输出密钥）：16 项通过、0 失败，覆盖广播名匹配、连接、五个特征、INFO 身份与 32 位 challenge、加密控制回执、灯光指令生效与恢复、加密配网请求与失败回执（requestId 与 SSID 一致、status=failed）。
  - App：`npm run lint` 通过；`npm run build` 通过；`npm run test:web` 80 项通过、0 失败。
  - `npm run sync` 与 `npm run verify:parity`（随 `npm run install:ios` 执行）通过。
  - iPhone 真机（iPhone 13，UDID 00008110-0004310A3600401E）：以 `IOS_DEVELOPMENT_TEAM=4C6Q94KQJN IOS_DEVICE_ID=366643BA-CFE9-5C6A-94EF-371DB09FA24C npm run install:ios` 签名构建成功（`Signing Identity: "Apple Development: 8617394620539 (F9PT2SX97G)"`，`iOS Team Provisioning Profile: com.pawlink.petwater`），`codesign --verify` 通过，`devicectl` 安装并启动成功。
  - 用户实测（2026-12-13）：iPhone 打开 App → 扫码 → 蓝牙自动连接饮水机，控制正常。
  - 签名说明：首次 `npm run install:ios` 报 `No Account for Team "F9PT2SX97G"` 与 `No profiles for 'com.pawlink.petwater' were found`；Xcode 中可用团队只有个人团队 4C6Q94KQJN（免费签名），免费描述文件有效期约 7 天。
- 评审退回后的修复与复验（2026-12-13 第二批）：
  - App：`src/platform/control.ts` 控制指令按会话串行写入，并改用独立的 `ControlError` 文案；`src/platform/deviceProtocol.ts` 的 `FrameReader` 出错即复位；`src/platform/discovery.ts` 无命中扫描等待由 8 秒改为 4 秒；`tests/web/ble-control.spec.ts` 增加并发指令串行写入的回归用例。
  - 固件：`src/ble.rs` 把加密与分片发送移到独立通知线程（队列容量 8，主循环只入队、满则丢弃），密钥格式错误时打印原因并停用蓝牙，不再 panic；`src/main.rs` 主循环改为按截止时间补足睡眠。
  - 复验：固件重编并烧录（应用区 1,591,536 字节，占 50.59%），16 项协议探针复跑全部通过；计时探针实测下发到开泵 1.47 秒、开泵到停泵 9.99 秒（目标 10 秒），设备 uptime 每秒加 1。
  - App 门禁复跑：`npm run lint` 通过、`npm run build` 通过、`npm run test:web` 81 项通过、0 失败。
  - 待办：修复版重新安装到 iPhone 后由用户复测；评审尚未复评。
- 存疑或未解决：
  - 个人团队签名的描述文件约 7 天后过期，重新安装需再次签名构建。
  - 舵机 90° 计时 600 毫秒仍需硬件标定。
  - XL8574 未就绪（摄像头模组在位），水位告警与按键未在本轮验证，拔掉摄像头后需复测。
  - 控制通道属安全边界与跨模块契约变更，按 AGENTS.md 第 8 节需要不同模型的独立评审与 GPT 裁决；本机未配置 GPT 模型，裁决待用户指派。

## 评审记录（评审者填写）

- 评审者：MiniMax-M4，独立只读会话（verifier，session mvs_20be0e1bd4b4464c9a91e855e5a03110），未改动任何文件。按 AGENTS.md 第 8 节，本卡需要不同模型的评审者；本机没有其它可用模型，实际模型名如实记录为 MiniMax-M4。
- 结论：退回。阻塞 2 项、非阻塞 4 项，均已由实现者修复并复验，尚未复评。
- 阻塞问题：
  - 并发控制指令的分片在同一连接上互相覆盖，指令被静默丢弃（`src/platform/control.ts` 的 `send()` 无串行化，连接后立即下发的 status 与用户点击的指令会交错；固件每会话只有一个控制重组缓冲）。
  - 状态通知在主循环内同步发送（单条约 24 帧、每帧间隔 15 毫秒），阻塞主循环约 360 毫秒，把 100 毫秒的 tick 计时拉长约 1.36 倍，固件 WiFi 入网超时逼近 App 的 45 秒配网超时。
- 非阻塞建议：
  - 控制通道复用配网错误文案（提示 WiFi 相关）。
  - App 端分片重组出错后不复位，与固件不一致。
  - 扫描无命中时固定等 8 秒才回退系统选择器。
  - 固件密钥格式错误会在启动阶段 abort 并进入重启循环。
- 已核查未发现问题：AAD 与 UUID 两侧逐字节一致、分片规则一致、challenge 每次连接重生成、一次连接只接受一次配网写入、控制 requestId 重放窗口、密钥不落盘不入日志、配网与控制会话隔离与取消竞态、`discoverDeviceId` 回退、插件 `requestLEScan` 签名、水位告警互锁、舵机 LEDC 换算、任务栈配置。
- 评审未跑的门禁：lint、build、test:web、verify:parity 与真机 XCUITest（评审限定只读），由实现者补跑。

## 裁决

- 待裁决者填写。
