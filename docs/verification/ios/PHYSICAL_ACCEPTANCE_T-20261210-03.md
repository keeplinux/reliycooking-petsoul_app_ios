# T-20261210-03 iPhone 真机验收

2026-12-10，iPhone 13（iOS 27.2.1），Xcode 26.6，xcodegen 2.46.0。使用 Xcode 真机目的地 ID，安装日志、测试目的地与结果包中的设备 ID 交叉核对。

## 命令

默认包执行 `npm run sync`。预览包执行 `VITE_PLANET_PREVIEW=1 npm run sync`。两种包分别执行以下命令，沿用已配置的真机签名。

```sh
npm run verify:parity
sh ios/scripts/build-device-app.sh
diff -qr ios/App/App/public .build/ios-device/Build/Products/Debug-iphoneos/App.app/public
npm run test:ios
```

## 首轮发现与处理

- 签名构建与安装原来检查不同目录，旧目录里还有一个 App。两个脚本统一使用本次签名构建的 `.build/ios-device` 产物。
- 真机覆盖安装会保留会话。首页用例先退出已有会话，再走演示登录流程，保留设备上的 App 数据。
- 预览包首轮 2 通过、1 失败、1 跳过。草原小样成功打开并完成猫咪问候，随后用例查找旧的「近景」按钮失败。已改为操作真机界面中的「斜侧」机位。

## 最终结果

两种包的同步、签名构建、资源一致性和 XCUITest 命令均退出 0。同步后的 147 个 Web 文件与 `dist` 一致，签名包内的 Web 资源与 iOS 壳内资源一致。两次测试报告的设备 ID 均与安装日志和 XCUITest 目的地一致。

| 用例 | 默认包 | 草原预览包 |
| --- | --- | --- |
| 退出已有会话、演示登录、进入星球、拖动旋转 | 通过 | 通过 |
| 母舰设置、探针商品切换、扫码入口、重启后保留会话 | 通过 | 通过 |
| 草原小样入口、猫咪打招呼、斜侧机位、返回设置 | 跳过，默认包无预览入口 | 通过 |
| 宠物名输入键盘 | 跳过，用例等待稳定的宠物录入入口 | 同左 |
| 合计 | 2 通过、0 失败、2 跳过 | 3 通过、0 失败、1 跳过 |

默认包与预览包结果分别保存在 `.build/ios-device-tests/Logs/Test/` 下的 `Test-ParityUITests-2026.12.10_15-52-10-+0800.xcresult` 和 `Test-ParityUITests-2026.12.10_15-50-09-+0800.xcresult`。

## 真机画面取证

通过 XCUITest 截图检查了星球拖动前后，确认地形位置随拖动改变。默认包另外采集了首页、近景、河道、河岸、入海口和鱼特写六张截图，1170 × 2532，截图包完整性检查通过。截图包位于 `.build/planet-review-acceptance-20261210-155332/`。尚待同机位美术对照、FPS 与 P95 帧时间采样、完整手势和点选回归，以及相机扫码和 BLE 硬件联调。
