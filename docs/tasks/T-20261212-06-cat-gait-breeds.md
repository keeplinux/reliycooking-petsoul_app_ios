# T-20261212-06 猫咪步态与品种模型

- 分支 codex/cat-gait-breeds，承接已推送的英短修复 3f7f72c963f9b918e2a105e9f37ad53a470ae725。已获取集成分支 codex/unified-capacitor 的 122d182bfea07c786311a72886e0a61491639eb1，尚未包含前置模型。
- 范围为猫咪编辑器、行程猫、模板缩略图、生成脚本和相关测试。实现和裁决 GPT-6。保留原有巡游伙伴、世界布局和原生配置。
- 渲染与性能决定沿用 Blender 网格，按品种变形和着色，只有行程猫四肢增加相对形态键，限制步幅，避免逐帧重建网格。
- 兼容与迁移决定沿用原顶点顺序及蓝白资产标识。旧档案沿用原拓扑，主动选择新模板时才切换。保留原笔迹。

## 交付与验收

- 已安装至 iPhone 13，使用者可在猫咪捏脸中选择英短蓝白、暹罗猫、橘猫、布偶猫、美短银虎斑、三花猫、纯白猫、黑猫。旧档案保留旧网格，显式选择模板时采用共享顶点布局，旧版和新版分别保留编辑时的撤销栈。
- 在仓库根目录执行 `node scripts/build-cat-library.mjs`，调用 Blender 5.3.1 生成三个体型和八个品种的模板图及本地 Blender 集合，退出 0。重新打开集合核对 11 个对象组，每组十个部件。原二进制模型、星球世界布局和 GLB 不变，不适用世界布局重建。
- `npm run lint`、`npm run build`、`npm run sync`、`npm run verify:parity`、`npm run test:web` 退出 0。172 个资源匹配，56 项通过。八个品种逐一检查保存笔迹、档案回读与星球复用。步态网格检查覆盖 8 品种 × 3 体型 × 8 动作 × 25 采样点。检查项为前后间距、左右越界、局部脚底高度、腿根位移和行走摆幅，不代表所有地形接触均已验证。
- `sh ios/scripts/build-device-app.sh` 和 `npm run test:ios` 退出 0。iPhone 13 真机 3 项通过，0 失败，键盘及开发预览专项 2 项跳过。初次截图中两张模板未点中，新增选中状态断言后重新运行并核对全部八张、探针回前台、返首页和重启截图。临时性能检查包首页采样 19–21 FPS，帧间隔 P95 61–62 ms，无同机位旧版本基准。跟随镜头和帧率标注已从最终包移除。未执行持续压力测试。
- [真机验收截图](../../output/cat-library-review/review.html)和[模型总览](../../output/cat-library-review/breeds.png)随代码归档。运行 `node scripts/build-cat-library.mjs` 可重建 `.build/cat-library/CatLibrary.blend`。本次增量未进行独立模型复审，未合并。
