# T-20261210-03 iOS 原生验收路径 · 历史模拟器记录

当前验收按 [iPhone 真机任务卡](../../tasks/T-20261210-03-ios-native-acceptance.md) 执行。以下保留口径变更前的环境诊断。

- 日期：2026-12-10
- 分支：`task/T-20261210-03-ios-native-acceptance`（从 `codex/unified-capacitor` 切出）
- 环境：macOS 27.2.1（26B131）、Xcode 26.6（17F113）、iPhone 17 Pro / iPhone 17 模拟器（iOS 26.5）、Node 22.22.3、xcodegen 2.46.0

## 1. 结果总表

| 命令 | 结果 | 说明 |
| --- | --- | --- |
| `npm run lint` | 通过 | 无报错 |
| `npm run build` | 通过 | tsc + vite |
| `npm run test:web` | 通过 | 40 项通过、0 失败、0 跳过（Playwright iOS WebKit） |
| `npm run verify:parity` | 通过 | iOS 壳内 Web 资源与 dist 逐文件一致 |
| `npm run build:ios` | 通过 | 模拟器包构建成功 |
| `npm run test:ios` | **未运行（环境阻塞）** | 本机无法建立 XCUITest 运行器连接，见第 4 节；脚本与用例已按验收标准就绪 |

### 1.1 命令输出摘录

```
$ npm run lint
> eslint .
（无输出）
lint exit=0

$ npm run build          # tsc -b && vite build
- Use build.rolldownOptions.output.codeSplitting to improve chunking: https://rolldown.rs/reference/OutputOptions.codeSplitting
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
build exit=0             # 仅 chunk 大小提示

$ npm run test:web       # Playwright iOS WebKit
  40 passed (1.7m)
test:web exit=0

$ npm run verify:parity
PASS ios/App/App/public: 147 web files match dist byte-for-byte (SHA-256)
verify:parity exit=0

$ npm run build:ios
** BUILD SUCCEEDED **
build:ios exit=0
```

`test:web` 的 40 项完整列表在 `.build/log-test-web.txt`（本地运行日志，未提交）。最终版 XCUITest 工程另用
`xcodegen generate --spec tests/ios/project.yml && xcodebuild -scheme ParityUITests build-for-testing`
验证过编译（只编译不运行，不需要 DTServiceHub）；输出见 1.2 节。

### 1.2 最终版测试工程的编译输出

```
$ xcodegen generate --spec tests/ios/project.yml
Created project at /Users/fiyhong/Project/petsoul/petsoul_app_ios/tests/ios/ParityTests.xcodeproj
$ xcodebuild -project tests/ios/ParityTests.xcodeproj -scheme ParityUITests \
    -destination "platform=iOS Simulator,id=BD8BEFB4-D581-4CC4-8648-456CB75B2777" \
    -derivedDataPath .build/ios-tests CODE_SIGNING_ALLOWED=NO build-for-testing
** TEST BUILD SUCCEEDED **
build-for-testing exit=0
```

## 2. 交接计数（④）

已运行检查：通过 5 项、失败 0 项、跳过 0 项（lint、build、test:web 40 项、verify:parity、build:ios）。
`test:ios`（XCUITest）未运行，无法给出真实计数。用例设计的预期计数与跳过原因如下：

| 用例 | 默认包预期 | 预览包预期 |
| --- | --- | --- |
| `ParityUITests.testDefaultPlanetHomeLoginAndInteraction` | 通过 | 通过 |
| `ParityUITests.testSharedAppNavigationAndPersistence` | 通过 | 通过 |
| `ParityUITests.testPetNameKeyboardDoesNotZoom` | 通过，猫不可见时跳过 | 同左 |
| `PlanetPreviewUITests.testGrasslandSampleThroughPreviewEntry` | **跳过** | 通过 |

跳过原因（写在用例的 `XCTSkip` 信息里，会进入测试报告）：

1. `testGrasslandSampleThroughPreviewEntry`（默认包）："默认构建不带开发预览入口；用 VITE_PLANET_PREVIEW=1 npm run build:ios 重新构建后本用例才会执行"。
2. `testPetNameKeyboardDoesNotZoom`（动态）："默认猫咪不在画面内；请手动打开宠物录入页后重跑本用例"。

## 3. ③ 同一台模拟器证据（安装与测试固定同一 UDID）

旧脚本用 `xcrun simctl install booted`，两台模拟器同开时它静默只装其中一台（本次实测装进 iPhone 17 Pro，iPhone 17 没有），与 xcodebuild 测试目的地不是同一个标识。

新脚本 `scripts/test-ios.sh` 解析一次 UDID（`IOS_SIMULATOR_UDID` 优先，其次 `IOS_SIMULATOR_NAME`，默认 iPhone 17 Pro），安装与测试目的地都用它。两台模拟器同开、指定 `IOS_SIMULATOR_NAME="iPhone 17"` 的实测日志：

```
[test-ios] target simulator: iPhone 17 (UDID=C149852B-F77D-4D15-A457-508E4DD16916)
[test-ios] booted simulators before this run:
    iPhone 17 Pro (BD8BEFB4-D581-4CC4-8648-456CB75B2777) (Booted)
    iPhone 17 (C149852B-F77D-4D15-A457-508E4DD16916) (Booted)
[test-ios] install .build/ios/Build/Products/Debug-iphonesimulator/App.app -> UDID=C149852B-F77D-4D15-A457-508E4DD16916
[test-ios] confirmed com.pawlink.petwater is installed on UDID=C149852B-F77D-4D15-A457-508E4DD16916
[test-ios] XCUITest destination: id=C149852B-F77D-4D15-A457-508E4DD16916
```

安装落点核对（执行安装后立刻核对两台）：

```
iPhone 17 Pro (BD8BEFB4-...) -> 无 com.pawlink.petwater
iPhone 17   (C149852B-...) -> com.pawlink.petwater 已安装
```

测试用例内部还会打印自身运行设备（`TestSupport.logRunningDevice`，输出 `[UITest] running on simulator: <name> (UDID=...)`），供与上面的安装日志逐字核对；该行随 `test:ios` 的运行输出，本次未运行所以没有实样。

## 4. ① 中 test:ios 的环境阻塞（证据）

xcodebuild 测试会话需要主机侧 `DTServiceHub`（`/Applications/Xcode.app/Contents/SharedFrameworks/DVTInstrumentsFoundation.framework/Resources/DTServiceHub`）。该二进制携带私有授权 `com.apple.private.amfi.version-restriction = 1`，macOS 27.2.1 的 AMFI 不再接受这个版本，直接在 exec 时杀死：

```
AMFI: When validating /Applications/Xcode.app/.../DTServiceHub:
  dynamic: com.apple.DTServiceHub disallowed without correct com.apple.private.amfi.version-restriction entitlement version
mac_vnode_check_signature: /Applications/Xcode.app/.../DTServiceHub: code signature validation fail
AMFI: hook..execve() killing xpcproxy (pid ...): Attempt to execute completely unsigned code (must be at least ad-hoc signed).
```

于是每次 `xcodebuild test` 都在约 6 分钟后失败，任何用例都到不了执行阶段：

```
[com.apple.DTServiceHub:Arbitration] Error Domain=DTServiceHubClient Code=1
  "Failed to establish connection with DTServiceHub service '/Applications/Xcode.app/Contents/SharedFrameworks/DVTInstrumentsFoundation.framework/Resources/DTServiceHub'"
ParityUITests-Runner (…) encountered an error (The test runner hung before establishing connection.)
** TEST FAILED **
```

已排除的方向：

- 模拟器状态：抹除（`simctl erase`）并重启无效；iPhone 17 Pro 与 iPhone 17 两台同样失败。
- 运行上下文：launchd（沙箱外）运行同样失败，与 DSH 会话沙箱无关。
- CoreSimulator 服务：强杀重启无效；模拟器内 `com.apple.instruments.deviceservice` 正常运行。
- 二进制本身：`codesign -vv` 校验通过（Apple 签名完好）；同 Xcode 其它二进制（如 CoreSimulatorService）不含该私有授权、运行正常。
- 机制定位：把 DTServiceHub 复制出来 ad-hoc 重签后即可执行（报错只剩缺 @rpath 框架），证明是私有授权版本校验问题。

经用户同意后尝试的"本地副本绕过"（克隆 Xcode.app、ad-hoc 重签其中的 DTServiceHub 等辅助二进制、`DEVELOPER_DIR` 指向副本）被 macOS 安全策略封死，两次（`~/Applications` 与 `.build/`）表现一致：

```
(AppleSystemPolicy) ASP: Security policy would not allow process: <pid>, .../Xcode-patched.app/Contents/Developer/usr/bin/xcodebuild
XprotectService: [com.apple.xprotect:xprotect] File .../Xcode-patched.app/Contents/SharedFrameworks/XCTest.framework/... failed on rPathCmd ...
```

副本在 1–3 分钟内被系统移除（不在废纸篓；`profiles status -type enrollment` 显示无 MDM，属标准系统安全行为）。为避免反复触发系统安全处置，不再重试该路线。

### 解除阻塞的办法

安装与 macOS 27.2.1 匹配的 Xcode（27.x，App Store 或 developer.apple.com 下载），选中后重跑：

```sh
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
npm run build:ios
npm run test:ios                                             # 默认包：3 通过 + 1 跳过（预览）
VITE_PLANET_PREVIEW=1 npm run build:ios && npm run test:ios   # 预览包：4 项全部执行
```

## 5. 本次改动（供评审核对）

- `scripts/test-ios.sh`：安装与 XCUITest 固定同一 UDID；自动启动目标模拟器；安装后校验落点；重装 App 保证用例从干净数据开始；日志打印 UDID 供核对。
- `tests/ios/UITests/ParityUITests.swift`：新增默认包验收用例（登录 → 星球首页 → 拖动旋转 → 点猫进入宠物录入表单并返回）；点猫改用最大色块定位并带旋转重试；保留导航/持久化与键盘用例。
- `tests/ios/UITests/PlanetPreviewUITests.swift`：改为跳过式门控（无"星球预览"入口即 `XCTSkip` 并写明原因），并按真实路径进入草原小样：母舰 → 星球预览 → 返回草原小样。
- `tests/ios/UITests/TestSupport.swift`：打印用例运行设备 UDID，与安装日志核对同一台。
- `README.md`、`AGENTS.md`、`docs/STATUS.md`：命令说明与状态更新；文档新增本记录与任务卡 `docs/tasks/T-20261210-03-ios-native-acceptance.md`。
