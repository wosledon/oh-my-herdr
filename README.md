# oh-my-herdr

我的 [Herdr](https://herdr.dev) 侧栏配置：把 Spaces 和 Agents 合并成一棵树（`machine → space → agent`），在机器标题上显示实时资源，用状态指示灯汇总 agent 状态，并补上了在任意 space 下新建 tab/agent 的入口。侧栏还接入了 Git 状态与常用操作，Changes 面板支持逐文件暂存和提交；如果 space 目录里有 VS Code 工作区配置，会自动识别并多出一层 workspace folder。另外接入了 Step Code（`step`），让它出现在新 tab 菜单和侧栏 agent 树里。

![preview](preview-sidebar.png)

## 特性

- **单一侧栏树**：机器 → space → agent 三级结构；标题显示 `Spaces N · N agents`；不再有独立的 Agents 栏。
  - 机器头：保留连接状态、`+`、折叠；第二行显示实时资源；右侧显示该机器所有 agent 的汇总指示灯。
  - space 行：保留颜色/字母标记、分支尾巴、拖拽排序、右键菜单；右侧显示该 space 的汇总指示灯和 agent 折叠箭头（折叠时显示数量）。
  - agent 行：缩进挂在所属 space 下，显示程序图标、tab/live 标题、helpers 树、时长、状态标记和 hover pin。
  - Pinned：有置顶 agent 时在顶部显示 `Pinned` 分组，行内显示 `space · detail`。
  - 窄侧栏（<160px）进入 rail 模式：显示 space 标记和状态 glyph。
- **状态指示灯**：`blocked` 显示 `!` 徽标，`working` 显示旋转 spinner，`done` 显示实心点，`idle` 不亮；机器头、space 行和 Pinned 头都是子节点状态的 rollup（`blocked > done > working > idle`）。agent 行右侧保留完整状态标记（含 idle 空心圈）。
- **机器资源**：机器头第二行显示 `CPU 25% · 15.0/27.7 GB (54%)`，Linux 机器还带 1 分钟 `load`。悬停显示完整 Memory/Load 说明。
  - Linux/procfs（本机 Linux 或远程 Unix）：每 4 秒读 `/proc/stat`、`/proc/meminfo`、`/proc/loadavg`。
  - Windows：每 10 秒用 PowerShell 的 `GlobalMemoryStatusEx` + `GetSystemTimes` 采样。
  - 窗口不可见时暂停采样；失败时保留上次数值；rail 模式不显示资源行。
- **在 space 下新建**：space 行 hover 或作为当前 space 时右侧显示 `+`，点击打开针对该 space 的新建菜单（不会切换当前 space）；space 右键菜单首项也是 `New tab…`。菜单包含 Terminal、已安装 agent（`1-9` 快捷键）、New space、New worktree…、Open worktree…。
- **Git 状态与操作**：
  - space 行显示分支/仓库尾巴（`main`/`master` 仅在脏时显示；worktree 隐藏重复的仓库名）；`↑N` 用绿色、`↓N` 用红色。
  - 未提交改动显示琥珀色 `±N`（有冲突时显示红色 `!N`），tooltip 列出 `staged / unstaged / untracked / conflicted` 明细；点击徽标会切到该 space 并打开 Changes 面板。
  - space 右键菜单新增：`Open Changes`、`Copy branch`、`Switch branch…`、`Fetch`、`Pull`、`Push`（Pull 使用 `--ff-only`，Pull/Push 前有确认框；确认/选择分支后浮层立即关闭，由常驻侧栏副本在后台执行 Git；执行期间对应的 space/folder 行显示旋转 spinner 和动作文字（`Pulling…` / `Pushing…` / `Fetching…` / `Switching to …` / `Creating …`），完成后恢复 Git 尾巴并用 toast 提示结果、定向刷新状态）。`Switch branch…` 弹层顶部带搜索框，实时过滤本地分支；输入不存在的合法分支名时出现 `Create branch "<name>"`，或点底部 `New branch…` 进入新建模式（从当前分支 `git checkout -b` 并切换）。
  - 状态通过 `git status --porcelain=v2 --branch -z` 采集，本地仓库用 `watchFolder` 刷新，远程仓库在命令/agent turn 结束或轮询时刷新；`--no-optional-locks` + `core.fsmonitor=false` 避免反复触发索引 watch。
- **增强的 Changes 面板**（`oh-my-herdr-changes`，克隆自 shipped `changes`）：在原有文件列表和 diff 预览上增加分支 tooltip、刷新按钮、`Stage all`、逐文件 `Stage`/`Unstage`，提交改为只提交已暂存内容（按钮显示 `Commit N`，未暂存时禁用）；提交/暂存后同步刷新侧栏状态。
- **VS Code 工作区**：
  - space 当前目录存在 `*.code-workspace` 时自动识别为多根工作区，解析 JSONC 的 `folders`（`path` / `name` / `uri`，相对路径按 workspace 文件所在目录解析），在 space 与 agent 之间增加一层 folder 行：folder 图标（黄色 `ansi3`，`Other` 分组保持灰色）、名称、与 space 相同的 Git 尾巴（repo/branch、绿色 `↑` / 红色 `↓`、琥珀 `±N` 或红色 `!N` 脏徽标）、rollup 指示灯、折叠箭头、agent 数，以及 `+`（在该 folder 里新建 tab/agent）。
  - folder 行的脏徽标可点击打开该 folder 的 Changes；右键 folder 行有 `New tab…`、`Open Changes`、`Copy branch`、`Switch branch…`、`Fetch`、`Pull`、`Push`、`New worktree`、`Open worktree` 菜单（worktree 操作针对该 folder 自己的仓库）。纯工作区（space 根目录不是 git 仓库）的 space 右键菜单也会显示 `New worktree (<folder>)` / `Open worktree (<folder>)`，默认指向第一个 git 工作区文件夹。
  - agent 按各自 pane 的 `cwd` 用最长前缀匹配归到 folder；不在任何 folder 下的 agent 放在 `Other` 分组；Pinned 仍在顶部，取消置顶后回到对应 folder；方向键顺序同步为 folder 分组顺序。
  - space 行显示 workspace 图标（`layers`），tooltip 显示 workspace 文件名和 folder 数；只有 `.vscode/` 而没有 `.code-workspace` 时识别为单根工作区，只显示图标提示，不增加层级。
  - 右键菜单高度自适应内容（最多 480px）；选项超出时在菜单内滚动并显示滚动条（滚轮和 ↑/↓ 都会滚动选中项），不会再被固定高度的弹窗裁掉。
  - 多个 `.code-workspace` 时优先与目录同名的文件，否则按名称排序取第一个；检测每 60 秒/新 space 刷新一次，本地用 `fs`，远程用 `sh`/PowerShell 列目录并 `readTextFile` 读取；folder 折叠状态存 `oh-my-herdr-side.foldedFolders`。
- **Step Code 集成**：`programs.json` 注册了 `step-code`（名称 Step Code、主题色 SVG 图标、`run: ["step"]`），新 tab 菜单会列出 Step Code；Step 扩展通过 OSC 7501 上报 `app=step-code` 的状态（idle/working/blocked/done/error/clear），侧栏据此显示图标、状态灯和通知。

## 仓库结构

```
mods/oh-my-herdr-side/          合并后的侧栏模组（从 shipped sheet-side 克隆并扩展；git.js/git-ui.js 为 Git，workspace.js 为 VS Code 工作区）
mods/oh-my-herdr-changes/       增强的 Changes 面板（从 shipped changes 克隆，支持暂存/取消暂存/提交）
mods/agents-by-machine/         可选的独立 Agents 模组（按机器分组，当前布局不再使用）
layouts/oh-my-herdr.json        本配置使用的布局（克隆自 main，changes 块指向 oh-my-herdr-changes）
integrations/herdr/programs.json        Step Code 的程序表条目
integrations/herdr/my-icons/step.svg    Step Code 图标（currentColor，随明暗主题变色）
integrations/step/herdr-status/index.ts Step 状态上报扩展
RECIPE.md                       完整行为与实现说明
preview-sidebar.png                     侧栏截图
```

## 安装

需要已安装 Herdr（`herdr-app` + `hc`）。

1. 复制模组、布局和 Step 集成文件：

   ```powershell
   $repo = "C:\path\to\oh-my-herdr"
   $app = "$env:USERPROFILE\.config\herdr-app"
   Copy-Item -Recurse -Force "$repo\mods\oh-my-herdr-side" "$app\mods\"
   Copy-Item -Recurse -Force "$repo\mods\oh-my-herdr-changes" "$app\mods\"
   Copy-Item -Force "$repo\layouts\oh-my-herdr.json" "$app\layouts\"
   New-Item -ItemType Directory -Force -Path "$app\my-icons" | Out-Null
   Copy-Item -Force "$repo\integrations\herdr\my-icons\step.svg" "$app\my-icons\"
   # 已有 programs.json 时请合并 programs 字段，而不是覆盖
   Copy-Item -Force "$repo\integrations\herdr\programs.json" "$app\programs.json"
   New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.stepcode\agent\extensions\herdr-status" | Out-Null
   Copy-Item -Force "$repo\integrations\step\herdr-status\index.ts" "$env:USERPROFILE\.stepcode\agent\extensions\herdr-status\"
   ```

2. 切换布局并检查：

   ```powershell
   herdr-app do layout.switch '{"name":"oh-my-herdr"}'
   herdr-app check "$env:USERPROFILE\.config\herdr-app\mods\oh-my-herdr-side"
   herdr-app check "$env:USERPROFILE\.config\herdr-app\mods\oh-my-herdr-changes"
   herdr-app status
   ```

   也可以随时用 `ctrl-shift-l` 在布局间切换。

3. 安装后标题栏/侧栏的 `top`、`foot` 仍使用 shipped `sheet-side`；`spaces` 块由 `oh-my-herdr-side` 绘制，原 `agents` 块已从布局中移除；`panel-body` 的 `changes` 块指向 `oh-my-herdr-changes`。

## 使用

- 新建 space：点击 `Spaces` 标题右侧的 `+`。
- 在某个 space 下新建：hover 该 space 行（或它处于选中状态）点右侧 `+`，或右键 → `New tab…`。
- 折叠 space 下的 agents：点击 space 行右侧的箭头；折叠状态会持久保存。
- VS Code 工作区：在 space 目录放 `.code-workspace` 后，space 下会出现 workspace folder 行；folder 行显示自己的 Git 尾巴，点脏徽标打开该 folder 的 Changes，右键有 Git、worktree（New/Open worktree）和新建菜单；点 folder 行/箭头折叠，点 folder 右侧 `+` 在该目录新建 tab/agent；无 agent 的 folder 也会显示。
- 置顶 agent：hover agent 行点击图钉；置顶后出现在顶部 `Pinned` 分组。
- Git 状态：space 行上的 `±N`/`!N` 徽标可点击打开该 space 的 Changes 面板；悬停可看暂存/未暂存/未跟踪/冲突明细。
- Git 操作：右键 space → `Open Changes`、`Copy branch`、`Switch branch…`、`Fetch`、`Pull`、`Push`；Pull/Push 会先弹确认框，点确认后浮层立即关闭、Git 在后台执行，执行中的 space/folder 行会转 spinner，完成后 toast 提示。`Switch branch…` 支持输入搜索过滤本地分支（不区分大小写，空格分隔多个关键词），↑/↓ 选择、Enter 切换、Esc 关闭；输入新分支名会出现 `Create branch "<name>"`，底部 `New branch…` 可从当前分支新建并切换（Esc 返回列表）。
- Changes 面板：顶部 `↻` 刷新、`+` 暂存全部；每个文件右侧 `+`/`−` 暂存或取消暂存；底部输入提交信息后点击 `Commit N` 提交已暂存内容（Enter 也可提交）。
- 资源/负载提示：悬停机器头的资源行可看完整文字说明。
- Step Code：在新 tab 菜单选择 Step Code，或直接运行 `step`；状态会随 turn 变化自动上报。

## 注意

- `oh-my-herdr-side` 是从 shipped `sheet-side` 克隆的个人模组，`oh-my-herdr-changes` 是从 shipped `changes` 克隆的个人模组，都不会随 Herdr 更新自动升级；Herdr 更新后需要重新克隆并重新应用改动。
- 机器头（以及资源行和机器级指示灯）只在已知至少一台远程机器时显示；只有本机时没有机器头，但 space 和 agent 仍正常显示。
- 资源采样依赖 procfs（Linux/WSL）或 `powershell.exe`（Windows）；两者都没有的机器不显示资源行。
- Git 的 `Pull` 使用 `git pull --ff-only`，无法快进时会报错并保留现状；`Fetch`/`Pull`/`Push` 通过 `exec` 非交互执行，需要交互认证时请在终端里操作。
- VS Code 工作区只读取配置文件（不读取 VS Code 实时状态/扩展）；目前只检查 space 当前目录根部的 `.code-workspace` 和 `.vscode/`，多个 `.code-workspace` 取第一个；`folders` 可以指向目录外，但 agent 归组只按实际 `cwd` 匹配；`folders` 里的 `~` 仅本机展开。JSONC 支持注释和尾随逗号。
- Step 扩展仅在 Herdr 管理的终端（存在 `HC_TERMINAL_ID` 或 `HC_TERMINAL_SOCKET`）且 stdout 是 TTY 时上报；`knownAgents()` 结果每台机器最多缓存一分钟，新加的 `programs.json` 条目最多一分钟后出现在已打开的新 tab 菜单里。
- 更详细的行为、命令、localStorage 键和验收步骤见 [RECIPE.md](RECIPE.md)。

## 致谢

- 侧栏/菜单实现基于 Herdr 自带的 `sheet-side`、`new-menu`、`changes` 模组改写。
- Step Code 状态上报使用 Herdr 的 OSC 7501 agent 协议。
