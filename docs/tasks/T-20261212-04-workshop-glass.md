# T-20261212-04 毛色工坊无框场景与退出确认

- 状态：待合并
- 集成分支：`codex/unified-capacitor`
- 远端起始提交：`122d182bfea07c786311a72886e0a61491639eb1`
- 工作分支：`task/T-20261212-04-workshop-glass`，承接当前工作区改动。
- 实现与裁决：主会话 Codex。独立评审：GPT-6 Luna。

## 目标与范围

- 毛色工坊去除模型窗口边界，模型与地面投影融入页面。画笔、橡皮擦、色盘和滑杆采用半透明面板，保留对比度及模型操作空间。
- 返回时若毛色或新宠物资料有未保存修改，允许确定保存、取消退出继续编辑，或明确放弃修改并退出。撤销到原始毛色及只转动视角时可直接返回。
- 允许调整 `src/views/CatStudio.tsx`、`src/cat-studio/` 的相关实现和对应 Web、iOS 用例。
- 渲染裁决：仅毛色工坊的现有 WebGL 场景使用透明背景以融入页面，保留现有材质、阴影、摄像机与按需渲染。宠物档案场景维持原底色。
- 验收 `npm run lint`、`npm run sync`、`npm run verify:parity`、`npm run test:web`、签名构建与 iPhone 真机 XCUITest。

## 交接与验证

- `npm run lint`、`npm run sync`、`npm run verify:parity`、签名构建和 `git diff --check` 通过。160 个 Web 资源与 iOS 壳一致。
- WebKit 全套 46 项通过，覆盖无边框布局、工具层重叠、画擦、提示后保存或放弃、取消保留输入、撤销后直接退出以及星球与档案毛色一致。另在 320×568 验证透明画布、滑杆可触达及弹窗焦点进入与返回。
- iPhone 13 已安装启动，XCUITest 3 项通过、0 失败、2 项默认跳过。专项覆盖无框工坊、模型手势、画擦、大小预览和退出提醒。真机确认取消后当前笔迹仍可撤销。
- 真机截图存于 `.build/workshop-glass-iphone/iphone-workshop.png` 和 `.build/workshop-glass-iphone/iphone-unsaved.png`。

## 评审与裁决

- 独立评审核对脏数据判断、弹窗操作、透明画布和层叠布局。复核已确认常驻确定按钮和弹窗均保留保存错误反馈，并补做小屏滑杆和 WebKit 焦点验证。
