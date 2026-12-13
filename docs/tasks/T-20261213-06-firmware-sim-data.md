# T-20261213-06 固件仿真数据与监控照片接入 App

| 字段 | 内容 |
|---|---|
| 状态 | 进行中 |
| 集成分支 | codex/unified-capacitor |
| 起始提交 | 未取得：本机 `git` 无法读取远端 SHA（同 T-20261213-05） |
| 工作分支 | `codex/water-pairing`（未切新分支，承接 T-03/T-04/T-05 未提交改动） |
| 实现者 | MiniMax-M4 |
| 评审者 | 待指派（需另一模型独立评审） |
| 需要裁决 | 是。条件名称：**兼容与迁移**（状态新增 `sensors`/`intake` 字段，新增 `sim`/`photoList`/`photo` 动作与 `photos`/`photo` 回执，跨固件与 App 契约）、**安全边界**（设备回传的照片数据在 App 侧解码，需校验尺寸、编码与像素数）。本机未配置 GPT 模型，裁决待用户指派 |
| 合并记录 | 待合并 |

## 目标

用户在控制页能看到饮水量统计、液位与流量读数、监控照片，并可开关传感器仿真：蓝牙链路与加密通道是真实的 ESP32，液位、流量、饮水量与照片内容由固件仿真生成，界面如实标注。

## 背景

- 这台机器的水泵、液位与流量传感器尚未接入（XL8574 未就绪，摄像头模组在位）。
- 用户已定方向：假数据由**固件仿真**生成、蓝牙链路真实；四项能力全要（饮水量统计、监控照片、氛围灯、水位与传感器）；照片由设备端合成占位图（带时间戳）经蓝牙回传；仿真数据自动演进（宠物定时饮水、泵启停、液位变化）。
- App 内置的模拟饮水机入口（`src/platform/simDevice.ts`）与本方向不同：它连蓝牙外设都是模拟的，本卡不动它的行为，只补齐控制客户端的新接口。

## 先读

AGENTS.md、docs/STATUS.md、docs/tasks/T-20261213-05-control-wifi-data-voice.md，以及：
固件 `esp32_s3/src/{ble.rs,main.rs,proto.rs,sim.rs,photo.rs}`、
App `src/platform/{control.ts,deviceProtocol.ts,waterPhoto.ts}`、`src/views/Scan.tsx`。

## 允许修改

- 固件：`esp32_s3/src/{ble.rs,main.rs,proto.rs,sim.rs,photo.rs}`
- App：`src/platform/{control.ts,waterPhoto.ts,simDevice.ts}`、
  `src/components/{ControlIntakePanel.tsx,ControlPhotoPanel.tsx}`、`src/views/Scan.tsx`、
  `tests/web/water-sim.spec.ts`

## 禁止触碰

- `dist/`、`ios/App/App/public/` 等生成物
- `android/`、`harmony/`
- 设备密钥文件 `esp32_s3/src/device_config.rs`
- `public/planet-preview/`、星球相关源码
- `package.json` 的依赖与脚本

## 验收标准

- [ ] 状态带 `sensors`/`intake` 时，控制页显示净水箱液位、污水箱液位、流量、今日与累计饮水量、饮水次数、24 小时趋势
- [ ] 仿真数据有明确标识；可开关仿真，关闭后界面收起仿真读数，不沿用旧值
- [ ] 监控照片：可现场抓拍、可查看设备保留的照片，图片内容与设备合成一致
- [ ] 旧固件不因新动作崩溃；App 在设备不支持时提示升级
- [ ] 异常报文（尺寸越界、编码不支持、像素数不符、分段错乱、编号不符）整张拒绝，不画半张图
- [ ] 日志、报错、测试快照不出现密钥、令牌、WiFi 密码

## 验收命令

- 固件：`cargo build`（ESP-IDF v5.3 环境），烧录后抓串口启动日志与蓝牙探针实测
- App：`npm run lint`、`npm run build`、`npm run test:web`、`npm run sync`、`npm run verify:parity`
- iOS：签名构建并安装到目标 iPhone，人工在手机上体验控制页

## 不做的事

- 不接真实液位、流量传感器驱动，不改水泵与舵机控制
- 仿真只自动补水，不自动开排水阀（避免动可能已接的舵机）
- 不做云端同步、不做多设备数据聚合
- 不改配网通道（CONFIG/STATUS）的既有契约
- 不合并、不推送标签

## 风险

| 风险 | 应对 |
|---|---|
| 仿真数据每 tick 都在变，状态通知占满队列、照片回传变慢 | 状态变化触发的上报按 0.5 秒节流；照片传输期间暂停常规状态上报，只发回执 |
| 照片报文超过 2048 字节上限 | 照片按 `PHOTO_CHUNK` 分段、Base64 编码，App 逐段请求；分段编号或尺寸对不上就整张作废 |
| 新动作在旧固件上无回执 | App 侧按超时或「不支持」判定，提示升级固件，不影响其余控制 |
| 设备回传的照片数据异常把内存撑大 | App 侧限制尺寸上限与分段数，Base64 严格校验，像素数必须与尺寸一致 |
| 仿真读数被误当成真实传感器数据 | 状态里带 `simulated: true`，界面标「仿真数据」；关闭仿真后状态不再带这两段 |

## 交接记录（实现者填写）

- 改动摘要：
  - 固件新增 `sim.rs`：净水箱/污水箱各 2000 ml，开机预置 24 小时趋势与累计量；饮水事件 8–20 秒、30–60 ml/min、间隔 15–45 秒；水位低于 30% 自动补水；给出 `tank_low`/`dirty_full`/`flow_rate`/`tank_percent`/`dirty_percent`。
  - 固件新增 `photo.rs`：80×60 RGB565 合成图（渐变墙、地板、水碗水位、喝水时的猫、左上角时间戳），RLE 编码，保留最近 8 张，支持抓拍、清单与分段读取。
  - 固件 `ble.rs`：新增 `sim`/`photoList`/`photo` 动作与 `Outbound::Reply`（与状态同一 AAD `:state`，按 requestId 匹配）。
  - 固件 `main.rs`：状态增加 `sensors` 与 `intake`（`hourly` 只随计数报文附带）；仿真开关写入 NVS（默认开启）；泵/排水期间扣减仿真水量；状态变化上报按 0.5 秒节流；照片传输期间暂停常规状态上报。
  - 固件 `proto.rs`：新增 `to_base64`，照片分段改用 Base64（原先十六进制会让报文翻倍）。
  - App 新增 `src/platform/waterPhoto.ts`：Base64 与 RGB565 行程解码、尺寸与像素数校验、PNG data URL。
  - App `control.ts`：`WaterState` 增加 `sensors`/`intake`；新增 `sim`/`photoList`/`photo` 动作；`send` 改为返回回执报文；新增 `listPhotos()` 与 `fetchPhoto(id?, onProgress?)`（逐段请求、校验编号与尺寸）；仿真关闭时清除读数，趋势沿用最近一次。
  - App 新增 `components/ControlIntakePanel.tsx`（饮水量、24 小时趋势、「仿真数据」标识、仿真开关）与 `components/ControlPhotoPanel.tsx`（抓拍、照片列表、进度与错误）。
  - App `Scan.tsx`：状态区显示液位百分比与流量；接入两个新面板；进入控制页后读取照片清单并取回最新一张。
- 验证输出：
  - 固件 `cargo build` 通过（应用区 1,655,120 字节，占 52.61%），烧录成功。
  - 蓝牙探针实测（macOS `.app` 包内运行，设备身份取自本机 `.build/factory/SF000001/qr-payload.json`，不打印密钥）：
    - 状态带液位 71% / 污水 19% / 流量，饮水今日 286 ml、累计 18736 ml、次数 9。
    - `photoList` 与 `photo`：抓拍一张，分 2 段取回（400 + 377 字节，Base64），解码 4800 像素与 80×60 一致；**取图耗时从约 20 秒降到 2.5 秒**（节流 + 照片静默窗口 + Base64）。
    - `sim {on:false}` 后状态不再带 `sensors`/`intake`，`sim {on:true}` 恢复；45 秒观察内出现自动饮水（次数 9→11、今日 286→305 ml、流量 33 ml/min）。
  - `npm run lint` 通过；`npm run build`（tsc + vite）通过；`npm run test:web` **100 项全部通过**（0 失败），比上一轮 89 项多出的 11 项即新增的 `tests/web/water-sim.spec.ts`：状态解析与趋势沿用、仿真关闭清除、越界字段丢弃、抓拍分段解码与进度、清单过滤、编号不符、损坏报文、像素数不符、设备拒绝、旧固件超时、解码边界。
  - 新增 `tests/web/water-sim-ui.spec.ts`（界面，1 项）：注入带仿真数据的设备后进入控制页，核对液位 71% / 污水 19% / 流量 33 ml/min、饮水量四个读数、24 小时趋势、「仿真数据」标识、自动取回的照片（naturalWidth 为 4，与 4×2 测试图一致）、现场抓拍后列表新增一项、关闭仿真后标识与读数收起且开关可再打开。单独运行通过。
  - 签名构建并安装到 iPhone 13（UDID `00008110-0004310A3600401E`，个人团队 `4C6Q94KQJN`，标准构建，不带演示开关）：`npm run install:ios` 退出码 0，含 `npm run sync` 与 `npm run verify:parity`；App 已启动，进程存活。
  - 未运行 `npm run test:ios`：本轮未改 iOS 壳与原生交互，XCUITest 也不覆盖控制页。控制页需人工在手机上复测。
- 存疑或未解决：
  - 照片为设备端合成占位图，不是真实摄像头画面；摄像头模组在位但未接驱动。
  - 换水排水 60 秒、补水 20 秒为默认值，未按实际水箱标定；舵机 90° 的 600 毫秒计时仍需硬件标定。
  - XL8574 未就绪：水位告警与机身按键未验证。
  - App 内置模拟饮水机（`simDevice.ts`）不生成液位、饮水量与照片，进入其控制页会提示固件不支持照片。
  - GPT 裁决与独立评审均待指派。

## 评审记录（评审者填写）

- 评审者：verifier 子代理（独立模型，只读，未改项目文件）
- 首轮结论：**退回**，3 条阻塞问题：
  1. 仿真关闭后固件不再上报 sensors，App 重进控制页就看不到仿真开关，无法再打开。
  2. 通知队列（sync_channel(8)）满时 try_send 会静默丢掉一次性回执（照片分段、指令 ack），App 只能等到超时。
  3. 照片请求超时一律判为「固件不支持」并锁死抓拍按钮，链路抖动也会触发。
- 首轮非阻塞建议：照片时间戳超出画布宽度、parse_action 把非法 id 当成「抓拍新照片」、「流量」与「流动水：开启」并排时语义矛盾、「今日饮水」实为滚动 24 小时、开机头 4 秒误入静默窗口、内置模拟饮水机不支持新功能。
- 修复（实现者）：
  1. 固件状态新增常驻 simulated 标记；App 改用该字段判断是否显示开关；界面用例补「关掉后退出再进入仍可打开」。
  2. 固件队列容量 8 → 16；enqueue 区分一次性消息（回执、扫描结果、照片分段、带 ack 的状态）与周期状态，一次性消息在队列满时每 20 毫秒重试、最多约 3 秒；photo_tick 改为 Option，开机不再误入静默窗口。
  3. 固件状态新增能力位 photos: true；App 收到该位才请求照片清单，缺失时直接提示升级；超时改为可重试文案，只有设备明确回「不支持」才收起源码提示。
  4. 采纳的非阻塞建议：时间戳缩短为 S{id} hh:mm:ss；photo 动作的 id/index 非无符号整数时整条拒绝；「今日饮水」改为「近 24 小时」；「流量」改为「饮水流量」；仿真关闭时提示「传感器仿真已关闭，打开后显示饮水量」。
  5. 未采纳：静默窗口不按剩余段数动态延长（靠重试兜底）；内置模拟饮水机仍不支持仿真读数与照片（现在立即提示升级，不再等超时）。
- 复评结论：待回。

## 裁决记录（仅"需要裁决"时填写）

- 结论与理由：
