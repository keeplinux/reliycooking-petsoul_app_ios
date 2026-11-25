# 小样运行、复现与文件说明

所有命令均从项目根目录执行。当前仅开发iOS，不调用通用Capacitor全平台同步，不运行Android或鸿蒙构建。

## 查看

```sh
npm run dev -- --host 127.0.0.1 --port 4176 --strictPort
```

打开`http://127.0.0.1:4176/?preview=planet`。正式业务首页保持原入口；开发模式或显式预览构建中，在设置可以进入「星球预览」。临时预览地址允许不登录直接查看小样。

## 检查与iOS构建

```sh
node 素材/星球/技术规划/阶段1交付/tools/validate-assets.mjs
npm run test:planet-preview
npm run lint
npm run build:planet-preview:ios
npm run verify:parity
```

`build:planet-preview:ios`设置`VITE_PLANET_PREVIEW=1`，构建Web、仅同步iOS，再用Xcode生成无签名模拟器包。产物位于`.build/planet-preview-ios/Build/Products/Debug-iphonesimulator/App.app`，不能装到真实iPhone。只有`build:planet-preview`时仅构建Web。

普通`npm run build`不启用生产预览入口。不要把QA预览构建直接当成发布包；本次未归档、签名或发布。当前默认`npm run sync`已改为仅iOS；`test:web`只运行桌面WebKit项目，`verify:parity`默认也仅检查iOS。历史多端检查只有手工指定`--all`才会执行；暂停期间不调用。

`tests/ios/UITests/PlanetPreviewUITests.swift`检查真实Capacitor入口、加载、问候、近景和返回。`tools/check-ios-simulator.py`仅用于本机已有指定模拟器，带超时并在结束后关闭模拟器；不连接手机、不安装SDK。重复运行前将已有`.build/planet-preview-ios-tests-result.xcresult`另存，避免结果包同名阻止Xcode启动。本次服务连接失败，证据保存在reports，未记通过。

## 修改与重建模型

```sh
python3 素材/星球/技术规划/阶段1交付/source/generate-textures.py
node 素材/星球/技术规划/阶段1交付/source/generate-models.mjs
node 素材/星球/技术规划/阶段1交付/tools/validate-assets.mjs
```

Python需要NumPy与Pillow，可使用已有含依赖的Python解释器；无需为查看或构建App重新生成素材。建模依赖项目锁定的Three.js。两个生成器使用固定种子20261125；GLB文件名带内容哈希，清单随导出更新，仅清理本生成器产出的旧哈希GLB，不改原白模或审核图。

模型源包含局部球面采样、网格、材质槽、命名、摆放及猫层级。`public/planet-preview/manifest.json`记录每个模型的角色、放置姿态、实例位置、三角面、字节数、SHA与参考白模SHA。Three.js运行时替换材质并追加动态；在通用glTF查看器可看静态模型，风水和毛绒shader效果需本运行时复现。

## 关键运行约定

| 项目 | 当前实现 |
| --- | --- |
| 坐标 | 保留白模原点，R=3PU；+Y北、+Z前；局部资产+Y朝外 |
| 局部区域 | 纬度30°、经度−32°；局部X向东、Z向南；放置四元数记录在清单 |
| 球面采样 | 从白模首层512×320网格半径双线性采样；代理球96×64 |
| 主光 | 世界坐标(−6,9,9)，随转球保持不动；只有该光生成阴影 |
| 统一动态 | 单一simulationTime；风水开关各自冻结相位；后台停止且恢复不补算积欠时间 |
| 交互 | 位移超过8CSS px识别拖动；多指/取消禁点；射线只处理最前方命中物 |
| 画质 | 标准DPR≤1.5、1024阴影；低档DPR≤1、512阴影、草实例45%；尚无自动降档 |
| 生命周期 | AbortController终止加载，退出释放模型/材质/贴图/ImageBitmap/监听器与RAF；WebGL丢失可恢复 |
| 几何资源 | 一个资产多实例；含阴影统计需在整帧重置renderer.info，不能只计主渲染通道 |

切换系统「减少动态」会强制停止持续动画；UI指标只在小样中提供。隐藏指标输出供回归测试读取，不写入业务数据。小样猫咪与设备业务尚未绑定。
