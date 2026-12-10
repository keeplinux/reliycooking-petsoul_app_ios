# T-20261210-04 星球资产引用检查

| 字段 | 内容 |
|---|---|
| 状态 | 已合并 |
| 集成分支 | codex/unified-capacitor |
| 起始提交 | 1b17598330f67588da8bc7492735c2ef708e66e8 |
| 工作分支 | `task/T-20261210-04-planet-asset-reference` |
| 实现者 | GPT-5（用户指定执行本治理卡，本阶段由 Codex 接手收尾） |
| 评审者 | DeepSeek V4 Flash（独立模型） |
| 需要裁决 | 否，按要求补齐资产引用检查，不涉及渲染或安全边界。 |
| 合并记录 | 2026-12-10 经用户确认后合入 `codex/unified-capacitor`，任务卡保留。 |

## 目标

补一个只读的星球资产引用检查脚本，能区分真实引用、孤儿文件和缺失清单，并且在缺失必需清单时以非零状态失败。

## 背景

当前仓库缺少一个可重复的检查方法来确认 `world.json`、`manifest.json` 和源码直接加载的星球资产是否一一对应，容易漏掉旧资产或误判在用文件。

## 先读

[仓库规则](../../AGENTS.md)、[项目现状](../STATUS.md)、[任务卡模板](../TASK_CARD_TEMPLATE.md)。

## 允许修改

- `scripts/verify-planet-assets.mjs`
- 本卡

## 禁止触碰

- `public/planet-preview/`
- `src/planet-preview/`
- 其他应用、测试或配置文件

## 验收标准

- [x] 检查脚本能列出 world.json、manifest.json 和源码直接加载的资产引用。
- [x] 对未引用文件只报告，不删除文件。
- [x] world.json 或 manifest.json 缺失时，脚本以非零状态退出，并明确写出缺失的文件名。
- [x] 使用临时目录验证脚本在缺清单场景下的失败行为。

## 验收命令

在当前工作树运行 `node scripts/verify-planet-assets.mjs`，并用一个临时目录验证 `world.json` 和 `manifest.json` 缺失时返回非零。

## 不做的事

不删除任何星球资产；不改动星球生成器或运行时资产。

## 风险

| 风险 | 应对 |
|---|---|
| 清单缺失被误判为通过 | 显式报告缺失清单并设置非零退出码 |
| 未引用文件被误删 | 脚本只做检查和报告，不包含删除逻辑 |

## 交接记录（实现者填写）

- 改动摘要：新增只读检查脚本 `scripts/verify-planet-assets.mjs`，递归收集 `world.json` 和 `manifest.json` 的 `url` 引用，并核对源码直接加载的 5 个贴图。脚本区分在用、未引用和缺失资产；缺失必需清单时非零退出。本卡按任务卡合并后保留的要求归档。
- 验证输出：`node --check scripts/verify-planet-assets.mjs` 通过。当前资产目录检查退出码为 0，报告 127 个目录文件、115 个 JSON 清单引用和 5 个源码直接引用，8 个 GLB 未引用，引用缺失和缺失清单均为无。脚本输出各引用来源，验证 `world.json`、`manifest.json` 和源码直接加载文件。
  临时目录隔离测试通过：仅缺 `world.json` 时退出码为 1、输出“缺失清单：world.json”；仅缺 `manifest.json` 时退出码为 1、输出“缺失清单：manifest.json”；两个场景均输出“FAIL 引用缺失：清单或源码引用的文件不在目录中”。
- 存疑或未解决：当前存在 8 个未引用 GLB。本卡仅列明它们，不做清理；后续如需删除必须另建任务卡并先搜索引用。

## 评审记录（评审者填写）

- 阻塞问题：无。
- 非阻塞建议：汇总文案不应把 `world.json` 与 `manifest.json` 合并后的引用数统称为 `world.json` 引用；实现者已改为“JSON 清单引用”。任务卡需补录交接证据并更新状态，实现者已完成。
- 结论：通过，待合并。

## 裁决记录（仅"需要裁决"时填写）

- 本卡无需另行裁决。
