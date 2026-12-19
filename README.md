# AiKit

一个 AI 工具集合，提供各种 AI 代理、技能和模板。

## 快速开始

在仓库根目录运行。核心部署需要 Git、Python 3.11+；审计和测试还需要 PyYAML（Arch: `python-yaml`）。

```sh
./aikit doctor
./aikit presets
./aikit deploy --dry-run
./aikit deploy --project /path/to/project --preset coding --dry-run
```

默认 **minimal**。未指定目录时只预览。确认目标和列表后，去掉最后一行的 `--dry-run` 才会写入。
部署通过绝对路径引用本仓库。移动仓库后需重新部署。

## Harness

编码代理：

- pi
- opencode
- reasonix
- zerostack
- dsh

以及：

- codex
- claude code

### Pi 扩展

默认加载四个本地扩展：

- `pi-toolkit`：`/terse`、`/rtk`、`/toon`、`/role`、`/tools`、`/context`、`/doctor` 等。
- `pi-asks`：多问题选择、自定义输入、RPC 对话框。
- `pi-board`：`/board` 打开本地黑板；完整链接含临时访问密钥，不要分享。
- `pi-footer`：Git 状态、用量与费用；保留同级的 `shared/metrics.ts`。

另外使用 `npm:pi-herdr-agents`、`git:github.com/Andy8647/pi-tidy`、`npm:@ollama/pi-web-search`。
配置只记录来源，不固定这三个包的版本。Pi 首次加载可能需要联网。
`pi-agents`、`pi-pane`、`pi-tasks`、`pi-context-mode`、`pi-herdr-subagents`、`pi-ocgo` 仅备份。
不要一次启用所有备份：部分命令和工具重名。详见 [Pi 检查说明](harness/pi/extensions/checks/README.md)。

### opencode

### dsh

## 人设 (Persona)

自定义人设：

- build
- general
- scout
- audit
- plan
- reviewer

## 模块

### 基础 (Base)

基础工具：handoff、pickup、brainstorm、terse、night-run 等。

### 通用工具和形式化证明

`modules/util/` 保存 Obsidian、Herdr、OpenRig 等工具；`modules/solver/` 保存 Lean 4 技能。

### Spec 驱动

轻量工作流 (lite 全套, 文件驱动)：

- 技能：app / init / brainstorm / refine / plan / task + pickup/archive/rest/upgrade
- 代理：conductor / slicer / maker / tester / inspector
- 命令：init / task

### 使用 LightSpec

重型工作流 (SDD/LightSpec，按需选择)：

- 技能：app-sdd / init-sdd / spec-proposal / spec-driven-development / planning
- 代理：orchestrator / planner / plan-reviewer / builder / code-reviewer / documenter / releaser
- 命令：init-sdd / spec / plan / build / test / review / ship

### 开发工具 (Dev)

代码额外工具池：context7、Ponytail、TDD、安全等。`ponytail-task-to-pr` 只允许显式调用，不列入默认预设。

### 额外工具 (Extra)

文献 API、OCR、翻译、格式规范等。使用 `./aikit list` 查看当前清单。

### 论文 (Paper)

写论文 + 收到 review 后修改。skills/agents/commands 见 `manifest.toml`。

### 审稿 (Review)

审稿 + 读论文批注（论文 review）。

### 研究 (Research)

研究辅助（ideation/literature-survey/proof-exploration/orchestration/math-deep-research/research-loop）。

## 部署 (Deploy)

| 预设 | 技能 | 代理 | 命令 | 适用场景 |
| --- | ---: | ---: | ---: | --- |
| minimal | 0 | 0 | 2 | 默认，仅 handoff 和 pickup |
| coding | 10 | 5 | 10 | 日常开发 |
| spec | 18 | 8 | 11 | LightSpec |
| research | 3 | 5 | 0 | 文献与研究记录 |
| paper | 11 | 13 | 7 | 写作与审稿 |
| full | 20 | 12 | 13 | 原有轻重双工作流，不是全库 |

- `./aikit deploy --project DIR`：写入现有目录的 `.agents/` 和 `.pi/settings.json`。
  `--global` 改写用户目录下的 `.agents/` 和 `.pi/agent/settings.json`。二者互斥。
  可重复传入 `--preset`；同名目标冲突会在写入前报错。已有资源不自动清理。
- 冲突的资源会备份后改为符号链接。设置文件必须是有效 JSON 对象；备份后覆盖模板管理的键
  （包括 packages、skills、prompts 数组），保留其他顶层键。每个文件独立写入，不是整批事务。
- `./aikit tui`：仅部署资源链接。Bash、Lua、TypeScript 入口保留；共用 Python 核心。
  原 Bash 入口支持 fzf，Lua 和 TypeScript 默认使用数字菜单。旧版界面和生成行为见 [迁移记录](docs/aikit-maintenance.md)。
- `harness/agents.toml` 管理预设与包；模板为 `harness/pi/settings.example.json`。
  `.agents/mcp.json` 供 OpenCode 使用。Pi 的 MCP 通过 `pi mcp` 单独管理。
- `deploy/{manifest,preset}.toml` 引入各模块清单。预设可通过 `extends` 引用已有预设。
  修改 TOML 后运行 `./aikit gen --force`，不要手改 JSON、Lua 或 YAML 导出。

## 维护与验证

```sh
./aikit audit                 # 本地清单、名称、链接、元数据及疑似密钥
./aikit audit --json          # 逐项路径与发现，未输出文件内容
./aikit check --quick         # 校验、导出一致性、临时安装和离线回归测试
npm ci --prefix deploy --ignore-scripts
./aikit check                 # 额外执行 Pi SDK、扩展和黑板测试
```

完整检查使用 Node 26、Pi CLI 和已安装的 Pi SDK。若自动定位失败，设置 `PI_SDK` 指向
`@earendil-works/pi-coding-agent` 包根目录。未安装的 Lua、Bun 或 Node 不参与对应入口的对比。
密钥检查只查工作树的常见模式，不涵盖历史或未检出的子模块。审计中的 review 项不自动删除。

## 上游跟踪

```sh
./aikit upstream list         # 离线查看固定版本
./aikit upstream check        # 联网查询已登记项目的 HEAD
./aikit outdated              # 仅列出不同或无法查询的来源
./aikit upstream diff ponytail
```

`upstream.toml` 记录有证据的版本、路径和模式：`mirror` 原样副本、`adapted` 本地改编、
`reference` 仅参考。子模块直接取 `.gitmodules` 与 Git 索引中的版本。
命令仅比较上游固定提交与当前 HEAD，不比较本地改写，不自动下载到工作区或覆盖内容。
版本不同不代表可直接升级。无法查询时返回非零状态。

部署设计参考 [OpenAgentControl](https://github.com/darrenhinde/OpenAgentsControl)。
