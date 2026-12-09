# 阶段0执行与移交报告

版本1.1.0；2026-11-25。

> 本文是 2026-11-25 的执行报告。最新状态见[项目现状](../../../../docs/STATUS.md)（2026-12-09）。

## 结论

按用户最新D07决定，当前范围仅iOS，Android/鸿蒙暂停并转入待办。阶段0的资料、规格与iOS开发准备已完成，移交阶段1小样制作。此结论不表示iPhone13性能或iOS原生UI回归已通过；后续实测与测试服务问题在阶段1继续验证。

用户已明确将手机连接/真机测试延后，且本轮不安装Android SDK、不接受华为模拟器协议；对应项目按用户安排保留待办，不继续要求用户立即提供手机或绕过协议。

本报告的审计数据、三端历史构建和代码哈希描述均为阶段0冻结时的记录。阶段1已开始修改App与新增模型代码，当前进展见[阶段1移交报告](../阶段1交付/PHASE1_REVIEW.md)；历史三端成功记录不表示恢复Android/鸿蒙开发。

## 本轮完成并有证据的工作

- 6张整体图、1张地图、34类图板和白模重新计算哈希；有效R2图正确引用，原图/白模未改。
- 逐图核对后，经用户确认将小岛与熔岩湖的遗漏变体补齐，正式台账为34类66款。
- 白模GLB由数值审计和Three.js GLTFLoader独立加载：约110.8万定义面、236.9万实例展开面，4189个三角网格实例和1个线段对象；没有正式贴图、骨骼和动画。数值记录不代替生产渲染验收。
- 坐标以白模原点、海平面R=3为基准；候选树根径向误差接近零；6标准方向与38中间机位配置已生成。
- 修复Tailwind源码扫描范围造成的Web构建超时，生产构建成功；17份Web资源在三端宿主逐文件SHA-256一致。
- iOS模拟器App构建、安装和进程启动通过；NEXT本轮Release未签名HAP编译和包内资源/字节码/CRC校验通过。
- 桌面Chromium/WebKit现有回归34项通过；硬件协议6样例+11非法报文通过；场景合同1正常样例+12负例检查通过。
- 当前旧程序化首页30秒桌面采样和WebGL2/WASM/Worker能力探针已保存，明确不是手机或未来毛绒星球性能。

## 尚未通过或按安排延后

| 项目 | 本轮状态 | 影响 |
| --- | --- | --- |
| Android APK构建/运行 | 缺SDK，用户暂不安装 | 不能声称Android宿主已验证 |
| HarmonyOS7最新模拟器 | 用户未同意协议，未安装镜像 | 不能声称最新版ArkWeb已运行 |
| 现有API13鸿蒙模拟器 | 启动也要求协议，已退出 | 本轮没有NEXT运行证据 |
| iOS原生UI自动化 | runner无法连接模拟器测试服务；目标用例未执行 | 不能声称原生页面回归通过；不是页面断言失败结论 |
| iOS模拟器画面人工核验 | 本机捕获服务失败，未调整隐私设置绕过 | 进程启动证据与画面观察证据分开 |
| iPhone13/小米14实际系统与性能 | 用户要求后续再连接 | 不猜系统，不用桌面/模拟器替代 |
| 正式模型、KTX2实际转码、动态和导航 | 属阶段1及以后实物验收 | 合同样例通过不代表模型或玩法已完成 |

## 14组材料索引

| 编号 | 材料 | 当前状态 | 入口 |
| --- | --- | --- | --- |
| P0-01 | 范围与验收 | 已确认范围；工程数值初值 | [scope-acceptance.md](spec/scope-acceptance.md) |
| P0-02 | 三端设备表 | 型号与延后安排已确认；实际系统待读 | [device-matrix.csv](platform/device-matrix.csv) |
| P0-03 | 构建与环境 | Web/iOS模拟器/NEXT编译已通过；Android/NEXT运行待条件 | [environment-readiness.md](platform/environment-readiness.md) |
| P0-04 | 资料版本与白模审计 | 文件/哈希/CPU加载与数值审计已完成；视觉/生产优化另验收 | [manifest.json](baseline/manifest.json) / [whitebox-audit.json](baseline/whitebox-audit.json) / [reference-findings.md](baseline/reference-findings.md) |
| P0-05 | 资产台账 | 34类66款逐图映射，尚未建模 | [asset-inventory.csv](assets/asset-inventory.csv) |
| P0-06 | 制作交付规范 | 工程基线已建立，阶段1校准 | [asset-conventions.md](spec/asset-conventions.md) |
| P0-07 | 坐标相机 | 核对源预览与数值，6+38机位已配置 | [coordinates.md](spec/coordinates.md) / [cameras.json](spec/cameras.json) |
| P0-08 | 运行数据合同 | 正常样例+12负例验证通过；实物几何后续验证 | [runtime-contract.schema.json](spec/runtime-contract.schema.json) / [sample-scene.json](spec/sample-scene.json) / [runtime-contract.md](spec/runtime-contract.md) |
| P0-09 | 画质性能预算 | 三平台九档初始预算，手机性能未测 | [budgets.csv](performance/budgets.csv) |
| P0-10 | 采样与基线 | 规程和30秒桌面补充实测齐备；手机按用户安排延后 | [benchmark-protocol.md](performance/benchmark-protocol.md) / [current-home-baseline.csv](performance/current-home-baseline.csv) / [desktop-home-supplement.csv](performance/desktop-home-supplement.csv) |
| P0-11 | 兼容矩阵 | 桌面基础能力通过；原生大部分能力待验收 | [compatibility-matrix.csv](platform/compatibility-matrix.csv) / [capability-runbook.md](platform/capability-runbook.md) |
| P0-12 | 业务回归 | 34Web用例通过；原生UI runner连接失败，硬件/云边界另列 | [regression-matrix.csv](qa/regression-matrix.csv) / [regression-scope.md](qa/regression-scope.md) |
| P0-13 | 风险与决策 | 用户7项决定与环境/制作风险已登记 | [risks-decisions.csv](governance/risks-decisions.csv) / [user-decisions.json](governance/user-decisions.json) / [decision-register.md](governance/decision-register.md) |
| P0-14 | 评审移交 | 本报告与哈希索引齐备；无全部三端通过结论 | [PHASE0_REVIEW.md](PHASE0_REVIEW.md) / [deliverables-manifest.json](deliverables-manifest.json) |

## 阶段1移交

制作一颗低精度整球与代表性精细球面区域，优先引用grassland_a、broadleaf_a、cat_a、river_water_b及配对river_bed_b；生产规格与锚点按本包合同。弯河连接处、水波几何高度、树根径向和猫脚支撑需要真实运行验证。

检查区域位于画面中央、斜侧、轮廓边缘的连续变化，固定世界主光；包含点击与拖动互斥、双指缩放、区域聚焦、风场和水流。所有验收截图来自实际交付模型。

当前仅推进iOS球面小样；Android和NEXT见platform/backlog-platforms.md，不再作为当前阶段门槛。预算只激活iOS条目。iPhone13性能、iOS原生页面与生命周期仍需后续验证。

## 复查与资源

从仓库根目录运行tools/audit_baseline.py（需NumPy/Pillow）、tools/load_whitebox.mjs、tools/validate_contract.mjs可复查核心资料与合同；调用前按报告读取工具版本，不自动重新下载SDK或接受协议。deliverables-manifest.json登记本包文件路径、字节数和哈希，不包含自身以避免循环校验。

本轮只修改src/index.css的构建扫描声明及共享宿主资源指纹；HomeScene、Home、App业务代码与Git HEAD字节哈希一致。没有开始正式建模、没有改动白模、没有接受被拒绝的协议、没有连接手机或发布应用。

下载的Temurin21安装在用户局部工具目录，没有更改全局JAVA_HOME；Playwright补齐官方测试浏览器。Android SDK没有安装。已启动的测试模拟器在本轮结束时恢复关闭，测试服务失败日志保留。

## 当前平台范围

[平台范围决策](governance/platform-scope.json)及[暂停平台待办](platform/backlog-platforms.md)优先于本文历史三端表述；本报告保留历史结果，不继续执行暂停平台工作。阶段0状态：iOS开发基线完成；阶段1：进行中。
