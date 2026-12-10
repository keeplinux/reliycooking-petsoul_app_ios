# T-20261210-02 隔离多工作树的 Web 验收

| 字段 | 内容 |
|---|---|
| 状态 | 已合并 |
| 集成分支 | codex/unified-capacitor |
| 起始提交 | 122d182bfea07c786311a72886e0a61491639eb1 |
| 工作分支 | `task/T-20261210-02-web-test-origin` |
| 实现者 | DeepSeek（本会话） |
| 评审者 | GPT-5（独立评审） |
| 需要裁决 | 否：只改测试配置与用例入口，不动渲染管线、业务接口和安全代码。 |
| 合并记录 | 2026-12-10 经用户确认后合入 `codex/unified-capacitor`，任务卡保留。 |

## 目标

每次 Web 验收都只连本工作树的开发服务，多个工作树可以同时跑测试而互不干扰。

## 背景

`playwright.config.ts` 原来把 `127.0.0.1:4173` 同时写进 `webServer.url` 和五个用例文件，`reuseExistingServer: true` 还会直接复用端口上已有的服务。同一台机器上并行跑两个工作树时，后启动的一方可能连到另一方的开发服务器，测出与本工作树 `dist` 无关的结果。见 [STATUS.md](../STATUS.md) 与 [AGENTS.md](../../AGENTS.md) 第 3 节的 `npm run test:web` 条目。

## 先读

1. [playwright.config.ts](../../playwright.config.ts)
2. [tests/web/parity.spec.ts](../../tests/web/parity.spec.ts)
3. [tests/web/planet-preview.spec.ts](../../tests/web/planet-preview.spec.ts)
4. [AGENTS.md](../../AGENTS.md) 第 7 节验收门禁

## 允许修改

- `playwright.config.ts`
- `tests/web/*.spec.ts`
- `tests/web/service-origin.spec.ts`（新增）
- `docs/tasks/T-20261210-02-web-test-origin.md`（本卡）

## 禁止触碰

- `src/`、`public/`、`ios/`、`android/`、`harmony/`、`firmware/`、`protocol/`
- `package.json` 的脚本与依赖
- `dist/`、`ios/App/App/public/`

## 验收标准

- [x] 两个工作树在不同端口同时运行，通过可区分的页面或资源证明各自命中自己的版本。
- [x] 指定端口已被其他工作树占用时，测试明确失败；未指定端口时自动改用独立端口。
- [x] 保留默认单工作树入口，`lint`、`build`、完整 `test:web` 通过。
- [x] 交接记录附端口、SHA 和结果。

## 验收命令

```sh
npm run lint
npm run build
npm run test:web
PLAYWRIGHT_BASE_ORIGIN=http://127.0.0.1:4173 npx playwright test --list   # 被他人占用时应报错退出
npm run test:web -- --list                                                # 默认入口
```

## 不做的事

- 不改 `package.json` 脚本，不引入新依赖，不换测试框架。
- 不做测试并行分片、不做 CI 编排，不处理 `android-chromium` 项目的浏览器安装。
- 不修任何与本卡无关的用例失败。

## 风险

| 风险 | 应对 |
|---|---|
| 端口探测依赖 `lsof`（macOS/Linux 自带，CI 常见） | `lsof` 不可用时退化为「连接被拒才算空闲」，此时占用端口一律按他人服务处理，仍然只会失败不会错连 |
| 配置在模块顶层做同步 I/O，加载变慢 | 只在 `chooseService()` 里跑一次，最多探测 10 个端口，实测 `--list` 约 1 秒 |
| 自动换端口让开发者不知道跑的是哪个地址 | 每次都打印 `[playwright] 服务地址 …（原因）；工作树 …` |
| 隐藏前置条件：外部已有本工作树服务时会被复用 | 复用前先校验该进程的 cwd 等于本工作树根目录，且 HTTP 200 |

## 交接记录（实现者填写）

### 改动摘要

1. `playwright.config.ts`
   - 新增 `chooseService()`：默认端口 4173 只在空闲或属于本工作树时使用；被他人占用时顺延到 4174–4182 的空闲端口。
   - 端口归属通过 `lsof` 查监听进程的 cwd，与 `realpath(process.cwd())` 比较；同时要求 HTTP 200 才算「本工作树的服务」。
   - `reuseExistingServer` 由配置决定：确认是自家服务才复用，否则 `webServer` 启动本工作树的 `vite --strictPort`，且 `reuseExistingServer: false`，抢端口失败会明确报错。
   - 新增 `PLAYWRIGHT_BASE_ORIGIN` / `PLAYWRIGHT_PORT`：显式指定；被他人占用直接抛错，两者不一致也抛错，非本机地址抛错。
   - `use.baseURL = service.origin`。
2. 五个用例文件去掉写死的 `http://127.0.0.1:4173`：`page.goto('/')`、`page.request.get('/…')` 走 `baseURL`；需要绝对地址的地方（`planetLink`、`route` 前缀、审核机位）取 `baseURL` fixture。
3. 新增 `tests/web/service-origin.spec.ts`：用 `request` 拉取 `package.json`、`AGENTS.md`（存在的话再拉 `verify-marker.txt`），与工作树内文件逐字节比较，证明响应来自本工作树。

### 验证输出

**门禁（默认单工作树，无其他服务占用）**

```
$ npm run lint
> eslint .
（无输出，退出 0）

$ npm run build
✓ built in 465ms（退出 0）

$ npm run test:web
[playwright] 服务地址 http://127.0.0.1:4173（默认端口空闲）；工作树 /Users/fiyhong/.codex/worktrees/t2026121002/petsoul_app_ios
Running 41 tests using 1 worker
  41 passed (4.0m)
TEST:WEB EXIT: 0
```

**验收 1：两个工作树同时运行，各自命中自己的版本**

对端工作树取自 `00c0797`（T-01 分支，与 T-02 的 `AGENTS.md` 内容不同），挂在 `/tmp/t02-peer`，先占用 4173：

```
pid=30188 127.0.0.1:4173 cwd=/private/tmp/t02-peer
pid=39869 127.0.0.1:4174 cwd=/Users/fiyhong/.codex/worktrees/t2026121002/petsoul_app_ios

async/peer  (4173)          : 4 passed（input-layout.spec.ts）
async/T-02  (4174)          : 41 passed (2.1m)
```

可区分性证据（同一路径在两棵树内容不同）：

```
peer  (4173) /AGENTS.md        sha256 54c1fb06db35735c1cc156308c30fd60c0bb2c01d9ed5710e3a91f6ad0e3af91
T-02  local  AGENTS.md         sha256 0dad34a66049ea1a33692cc57336631f51f4d8605ba5adaf0e4baaea8158998f
```

`tests/web/service-origin.spec.ts` 在上述并发运行中 41 项之一通过，断言 4174 返回的 `package.json`、`AGENTS.md` 与本工作树逐字节一致。

**验收 2：端口被他人占用时的行为**

```
$ PLAYWRIGHT_BASE_ORIGIN=http://127.0.0.1:4173 npx playwright test --list
Error: [playwright] 端口 4173 已被占用（/private/tmp/t02-peer），不是本工作树（/Users/fiyhong/.codex/worktrees/t2026121002/petsoul_app_ios）的服务。换一个端口，或释放它。
EXIT: 1

$ PLAYWRIGHT_PORT=4173 npx playwright test --list
Error: [playwright] 端口 4173 已被占用（/private/tmp/t02-peer），不是本工作树（…）的服务。换一个端口，或释放它。
EXIT: 1

$ PLAYWRIGHT_BASE_ORIGIN=http://127.0.0.1:4199 PLAYWRIGHT_PORT=4173 npx playwright test --list
Error: [playwright] PLAYWRIGHT_BASE_ORIGIN（http://127.0.0.1:4199）与 PLAYWRIGHT_PORT（4173）不一致
EXIT: 1

$ PLAYWRIGHT_BASE_ORIGIN=https://example.com npx playwright test --list
Error: [playwright] PLAYWRIGHT_BASE_ORIGIN 必须是本机 HTTP 地址，收到 https://example.com
EXIT: 1
```

未指定端口时自动换端口：

```
$ npx playwright test --project=ios-webkit      # 4173 被 peer 占用
[playwright] 服务地址 http://127.0.0.1:4174（默认端口被占用（/private/tmp/t02-peer），改用独立端口）；工作树 …/t2026121002/petsoul_app_ios
  41 passed (1.8m)
```

**验收 3：默认入口**

见上「门禁」段的 `npm run test:web`，4173 空闲时用自己的 4173，41 项通过。

### 存疑或未解决

- `lsof` 是 macOS/Linux 自带；如果将来的 CI 镜像缺失，配置会退化为「连不上才算空闲」，占用端口一律按他人处理，结果是报错而不是错连，符合验收 2 但会牺牲自动换端口。
- `android-chromium` 项目本次未运行（本机未装 chromium 的移动模拟环境），门禁只跑 `ios-webkit`，与仓库既有 `npm run test:web` 一致。
- 对端工作树是临时检出的 `00c0797`，验收后已 `git worktree remove --force` 清理，不留在仓库里。

## 评审记录（评审者填写）

- 阻塞问题：无。已复核端口选择逻辑、服务归属校验、并发工作树隔离、指定端口占用时的失败行为，以及完整 Web 验收结果。
- 非阻塞建议：如果未来在缺乏 lsof 的环境运行，允许显式报错而非自动换端口的降级策略；当前方案连不上会直接失败，不会误测其他工作树。
- 结论：通过。`lint`、`build`、完整 `test:web` 均通过；并发工作树测试、指定端口占用测试和默认入口测试均符合验收标准。

## 裁决记录（仅"需要裁决"时填写）

- 结论与理由：
