# P0-03 环境就绪报告

2026-11-25，本轮实际执行；结果以evidence/build各JSON及log为证，不沿用历史测试作为本轮通过。

## 已核验环境

- Node 22.22.3、npm10.9.8；依赖实际安装Three0.186.1、React19.2.6、Vite8.0.11、Capacitor8.3.3、Playwright1.64.1。锁文件单列哈希。
- Xcode26.6（17F113），iOS26.5模拟器可用；本轮App模拟器构建成功。iPhone13历史配对但当前未连接，用户要求延后。
- DevEco26.0、SDK26.0.0.105 Release/API26存在，JBR25.0.2。工程compatible/target仍API12，没有擅自改变正式工程目标。
- 系统java_home只有Java8；DevEco内置Java25不作为现有Gradle8.14.3的默认兼容方案。本轮从Adoptium官方获取并校验Temurin21，安装在用户局部工具目录，未修改全局JAVA_HOME。
- Android SDK/adb常规位置及PATH未找到；用户明确暂不安装，不接受SDK协议、不下载Android SDK、不创建虚假构建产物。

## 构建问题与修复

原Web构建在transform阶段600秒超时；debug和单线程复验仍超时。采样定位在Tailwind oxide候选提取；仓库新增大体积参考资料/模型目录并未排除在默认扫描之外。

将src/index.css的Tailwind入口限定source(".")并显式加入../index.html，保持APP源码类名覆盖，排除美术/输出/报告扫描。npm run build本轮约5.47秒完成，Vite报告编译约564ms。页面/业务逻辑未改；回归结果独立记录，不能只因构建成功宣称视觉完全一致。

本轮构建提醒主JS块约1.414MB（gzip约408KB）；后续按场景拆包。所有三端宿主的17个共享Web文件已用原校验脚本验证SHA-256一致。

## 平台边界与解决路径

| 平台 | 当前结论 | 后续路径/负责人 | 截止关卡 |
| --- | --- | --- | --- |
| iOS | 本轮模拟器构建通过；真机按用户安排延后 | 用户在设计较完整后连接iPhone13；实施方读取系统、安装与实测 | 宣称iPhone13性能通过之前 |
| Android | 本轮SDK缺失；未编译APK，用户暂不安装 | 用户以后授权SDK许可/安装，实施方补Platform36、BuildTools与adb，再接小米14 | Android宿主/性能验收之前 |
| NEXT最新稳定模拟器 | 官方稳定开发套件26.0.0；模拟器清单显示HarmonyOS7.0.0(26.0.0) Release / 7.0.0.107，未下载 | 安装器要求SDK协议，用户拒绝，已输入n退出；未来由用户决定，实施方不能绕过 | 最新版宿主运行结论之前 |
| NEXT现有API13模拟器 | 镜像存在，但启动同样要求软件服务协议，已输入n退出，本轮未运行 | 协议条件未解决前只保留构建/静态证据 | 该模拟器运行结论之前 |

HAP构建通过不等于已签名安装。Release包未配置signingConfig；真实NEXT设备、相机/扫码/BLE和持续性能未验收。禁止把未签名HAP写成可直接安装到手机的交付包。

本轮用户决定不安装Android SDK/不接受华为协议，因此这些项作为明确环境待办保留，不继续下载或尝试其他路径。无须用户现在连接手机；实际系统版本后续读取。

## 官方依据

- [华为开发套件版本](https://developer.huawei.com/consumer/cn/doc/harmonyos-releases/overview-allversion/)：26.0.0为推荐Release，26.0.1 Beta1是另一个尝鲜分支；核对日期2026-11-25。消费系统名与SDK号分别记录。
- [Gradle兼容矩阵](https://docs.gradle.org/current/userguide/compatibility.html)：本工程Wrapper8.14.3，采用独立Java21，不因DevEco自带Java25擅自升级Gradle。
- [Tailwind扫描范围](https://tailwindcss.com/docs/detecting-classes-in-source-files)：source()及@source用于显式限定源码。
- [Android命令行工具/许可](https://developer.android.com/studio#command-line-tools-only)：用户本轮未授权安装。

## 本轮运行补充

iOS模拟器安装与进程启动已通过（ios-simulator-install.json / ios-app-launch.json）；XCUITest runner无法建立模拟器测试服务连接，目标导航和键盘用例未执行。人工画面捕获也遇到本机ScreenCaptureKit服务错误，未改变隐私设置或声称画面核验通过。测试模拟器已恢复关闭。

Web完整复验34项通过（web-regression-current.json），不是原生宿主或真机回归。完整白模由Three.js GLTFLoader在Node中解析通过，不等于GPU效果验证。
