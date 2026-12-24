# Oh My Herdr Sidebar

A merged Herdr sidebar: Spaces and Agents are one tree — machine → space → agent. Machine headers keep their live CPU/memory/load line, each space row shows its agent rollup light and a fold chevron, and each agent sits under its space with its own status light, age, helpers and pin. Pinned agents sit in a Pinned group on top.

![Oh My Herdr Sidebar](preview-sidebar.png)

## What you see

### Heading

"Spaces" with the space count and, when there are agents, `· N agents` (for example `Spaces 7 · 7 agents`) in 11.5px medium dim text, with the 26px New space `+` button on the right. There is no separate Agents column or heading.

### Machine headers

A header per machine (this computer first, then remote machines by name), unchanged from the shipped Spaces list: monitor/server icon, machine name, disconnected/rebuilt state, `+` button, connection dot and fold chevron. It folds all spaces and agents on that machine.

- **Agent rollup light** sits just before the connection dot: `blocked` shows a compact "!" pill in `blocked` on `blocked + "26"`, `working` a 12px spinner in `working`, `done` a 7px dot in `done`; `idle` shows no light. It is the highest urgency over all agents on that machine (helpers included, pinned included).
- **Machine resources** appear on a second line (10px dim text, 13px line height, indented under the machine name): `CPU 25% · 15.0/27.7 GB (54%)` for this computer and `CPU 3% · 3.4/23.5 GB (14%) · load 0.04` for a Linux machine. Memory is used/total GB plus percent; `load` is the 1-minute load average where `/proc/loadavg` exists. The line truncates and its tooltip spells it out (`CPU 25% · Memory 15.0 / 27.7 GB (54%) · Load average (1m) 0.04`). It stays visible when the machine is folded; rail mode hides it.

### Space rows

The shipped space row: color dot or letter/emoji mark, name, git tail, active highlight, drag reorder within the machine, right-click space menu, and worktree rows nested under their repo. Below 160px the rail shows the same compact space marks with the space status glyph.

Git tail details: the repo name and branch appear only when unusual (a worktree hides the repeated repo name; a branch equal to the space name is hidden; `main`/`master` is hidden while clean and shown when dirty). `↑N` is green (`ansi2`) and `↓N` red (`ansi1`). Uncommitted changes show an amber `±N` badge in `working` (unique changed paths); conflicts show a red `!N` badge in `blocked` instead. Hovering the badge shows `<branch> · N staged · N unstaged · N untracked · N conflicted · Click to open Changes`; clicking it opens Changes for that space (switching spaces when needed).

Added on the right of each expanded space row:

- **Agent rollup light** for that space (same blocked/working/done marks; `idle` shows no light), taken over all agents in the space including helpers and pinned agents.
- **Fold chevron** (11px, down when open, right when folded) and the visible agent count when folded, only when the space has non-pinned agents. Clicking the chevron toggles the agents under that space and does not select or drag the space; the fold is remembered.
- A space with no agents, or with only pinned agents (shown in Pinned), has no chevron; a space with only pinned agents still shows its rollup light.
- **New tab button**: an 18px `+` button appears at the right of the space row while the row is hovered or when it is the active space (tooltip "New tab or agent"). Clicking it opens the new-tab menu targeting that space without selecting or dragging it. The space right-click menu also starts with `New tab…` for the same menu.

### Workspace folder rows

When a space's current folder contains a `.code-workspace` with `folders` (or when a single-root `.vscode` workspace exists), the space row gains a small `layers` workspace icon. Multi-root workspaces add a folder row between the space and its agents: 26px high, indented 22px, folder icon, name, the same git tail as a space (repo/branch/ahead/behind/dirty badge, clickable dirty badge), rollup light, `+` for a new tab/agent in that folder, and a fold chevron/count when it has agents. Agents in that folder render at depth 1 (`pl(48)`, helpers `pl(64)`); agents whose cwd matches no folder go in an `Other` row. Folder right-click has `New tab…`, `Open Changes`, `Copy branch`, `Switch branch…`, `Fetch`, `Pull`, `Push`. Folder folds persist in `oh-my-herdr-side.foldedFolders`.

### Agent rows

Indented 30px under their space row, 30px high, 8px right padding, 7px radius; focused rows use `theme().selected`, hover `theme().hover`.

- 15px program icon (tinted SVG in foreground, or an image); clicking the icon folds/unfolds helpers when the agent has helpers and none is blocked.
- 13px title: the agent's tab name or live title, falling back to the program name for an unnamed numbered tab; 11.5px dim age since the last state change (`<1m`, `22m`, `5d`) at the right.
- Hovering replaces the age with a 13px `pin`/`pin-off` button (`Pin to the top` / `Unpin`).
- Status mark at the right edge: `blocked` "Needs you" pill (10.5px semibold, `blocked` on `blocked + "26"`, 18px high, 5px radius), `working` 12px spinner in `working` (900ms), `idle` 7px ring in `idle`/`dim`, `done` 7px dot in `done`.
- Helpers (live terminals whose `parent` is the agent) draw as 26px rows indented 46px with 1.5px `input` tree lines, 14px icon, 13px name and status mark. A parent with helpers shows an 11px chevron and, folded, the helper count tinted by the most urgent helper state.

### Pinned group

When any agent is pinned, a 26px `Pinned` header (13px pin icon, label, rollup light, count, fold chevron) appears above the machine headers, followed by its agents at 8px left padding. Pinned rows show `space · detail` and keep helpers, age, hover pin and status mark; pinned agents are removed from their space's nested rows. The Pinned fold is remembered under the same folded-spaces store.

### Empty and loading states

Unchanged from the shipped Spaces list: loading rows, "New space there" empty machine rows, and login guidance with Copy.

## How it behaves

### Tree and ordering

- Machine order is this computer first, then remote machines sorted by name, matching the shipped Spaces list. Inside a machine, spaces keep their order (worktrees under their repo). Agents inside a space keep `agents()` order (tab, pane).
- Pinned agents are sorted by urgency (`blocked > done > working > idle`), then change time, then `seq`, and are shown only in the Pinned group.
- Nested kept sub-agents (sub-agents that also have a pane and are in `agents()`) appear in their parent's helper tree, not as top-level rows, unless pinned.
- `setAgentOrder` publishes the tree order (Pinned first, then spaces in order with their visible agents) so `agent.next`, `agent.prev` and `agent.select` follow the display.
- Agent clicks run `pane.focus {pane}`; helper clicks run `pane.focus {terminal}` when the helper is a listed agent, else `terminal.peek {terminal}`.
- The heading count uses `spaces().length` and `agents().length`; it is purely derived from live data. No NeedsYou state is persisted: every light is computed on render from `agents()`, `spaces()` and helper terminals (`blocked > done > working > idle`).

### Creating tabs and agents in a space

- The space row's `+` button and the space menu's `New tab…` open the clone's new-tab popup with props `{ newMenu: true, space: <space id> }`. `new-menu.js` resolves the target space from `props().space` (falling back to the active space), so Terminal, Start an agent and worktree actions all target that space without switching to it.
- The popup shows Terminal (`tab.new {space}`), the installed agents (`tab.new {space, argv}`), New space (`space.new`), and New/Open worktree (`worktree` dialog with the target space and its first pane folder). Agent choices and the `1-9` shortcuts behave like the shipped new-menu; `knownAgents` is queried for the target space's machine and cached in shared `new-menu.agents`.
- Creating a terminal tab without an agent adds it to the space as usual but it only appears in the tree once an agent reports status, matching the Agents list behavior.

### Git status and actions

- `spaces.js` `check()` keeps the two `rev-parse` reads (top-level and common git dir), then runs one `git --no-optional-locks -c core.fsmonitor=false -c diff.autoRefreshIndex=false status --porcelain=v2 --branch -z --no-renames --untracked-files=all` per place. `git.js` `parseStatusV2` reads `# branch.head`, `# branch.ab`, normal entries (`1`/`2`, staged = X not `.`, unstaged = Y not `.`), unmerged (`u`), untracked (`?`) and skips ignored (`!`) plus the second NUL token of renames. `changed` counts unique changed paths; `staged`/`unstaged` may both include a file with both kinds of change. If `status` fails (older Git or transient error) the place falls back to the old `symbolic-ref` + `rev-list` ref-only answer with zero dirty counts and is marked `unsure` for retry.
- The existing refresh triggers remain: new spaces/locations, a command or agent turn ending, a machine reconnecting, local `watchFolder(repo)` events, and the 60-second `FALLBACK` while visible. The sidebar also watches shared `oh-my-herdr.gitRefresh` (a number, or a JSON string `{at, on, cwd, nonce}` bumped by git actions and Changes panel mutations). A targeted tick refreshes only locations matching that folder or repo (`sameRepo` keys), falling back to all known git places when the target is unknown; this avoids re-running every remote Git check after each action.
- `menus.js` detects a repo in the space menu constructor (`rev-parse --show-toplevel` / `--git-common-dir`) and loads the current branch (`symbolic-ref -q HEAD`; `space.branch` is used until that resolves). For repo spaces the menu adds, before the worktree entries: `Open Changes` (separated), `Copy branch` (hidden on detached HEAD), `Switch branch…`, `Fetch`, `Pull`, `Push`.
  - `Copy branch` writes the branch to the clipboard and posts a toast.
  - `Switch branch…` opens a popup listing local branches (`for-each-ref --format=%(HEAD)%09%(refname:short) refs/heads`, current first) with a focused search field at the top. The field filters case-insensitively by substring; whitespace-separated terms must all match (`feat api`). Typing resets the selection to the first match and scrolls to the top; ↑/↓ move through the list, Enter or click picks, and Esc closes. Empty results show `No branches match "<query>"`.
  - **New branch**: the selectable items are filtered branches plus an action row. When the query is non-empty, is a valid branch name (`branchProblem`), and matches no existing branch exactly, the action row is `Create branch "<query>"` (Enter on it creates directly; if there are existing matches, they stay first and the create row is below them). Otherwise the action row is `New branch…`, which switches the popup into a `New branch` mode with its own focused input (`New branch name…`, `git-branch-new-input`), a hint showing the base branch (`Creates a new branch from <current> and switches to it.`), a `Create branch` submit row (`git-branch-create-submit`), and `Enter create · Esc back`; Esc returns to the branch list. Invalid names (spaces, `~^:?*[\\`, `..`, leading `-`, etc.) show an inline `blocked` hint and disable creation. Choosing a branch or creating one queues a shared `oh-my-herdr-side.gitAction` request (`{branch}` for checkout, `{branch, create: true}` for new) and closes the popup immediately. The persistent sidebar copy runs `git checkout <branch>` or `git checkout -b <branch>` in the background, shows a toast (`Switched branch` / `Created branch` or failure), bumps the targeted refresh tick, and shows `Switching to <branch>…` / `Creating <branch>…` on the target row while running.
  - `Fetch` queues a shared `oh-my-herdr-side.gitAction` `fetch` request (after closing the menu) and reports the result via toast.
  - `Pull` and `Push` open a `GitConfirm` dialog first (`Pull <space>?` / `Push <space>?`, path + explanation); confirming closes the dialog immediately and queues a shared `oh-my-herdr-side.gitAction` request. The persistent sidebar copy picks it up on its 250ms `checkNew` tick (`handleGitAction`), runs `git pull --ff-only` or `git push` inside its own `cx.spawn` task (so closing the overlay cannot cancel it or lose the toast/refresh), and posts a result toast + targeted tick. A nonce prevents double runs and requests older than 10s are ignored.
  - While an action runs, `gitBusy` (keyed `space:<id>` or `folder:<id>::<path>`) marks the target row: `gitTail` replaces the normal git tail with a native spinning `spinner.svg` (`.spin(900)`) plus the action label (`Pulling…`, `Pushing…`, `Fetching…`, `Switching to <branch>…`); folder and compact-row tooltips include the same label. `handleGitAction` calls `cx.notify()` when setting and clearing the entry (in `finally`, guarded by the request nonce), so multiple concurrent actions on different rows each show their own spinner.
- `requestOpenChanges(spaceId)` writes shared `oh-my-herdr-side.openChanges` with a nonce. The persistent sidebar copy picks it up on its 250ms tick: if needed it runs `space.select`, waits for the active space and one more tick so `sheet-tabs` restores its own panel choice, then runs `layout.select {stack:"panel-body", child:"changes"}` and `layout.show {id:"panel"}`. The stale nonce is ignored on startup.
- All actions use `exec` on the space's `machine` and folder; output/errors are toasted (`success`/`error`). `notify` toasts use Herdr's toast mod.

### Changes panel (`oh-my-herdr-changes`)

- Cloned from shipped `changes` (same `mods/changes/main.js` base, `cloned_from` in `mod.json`), and the layout's `panel-body` `changes` block points at it.
- Keeps the shared `herdr.repoStatus.v2` scan cache, 10s polling/`watchFolder` refresh, file list with +/− stats, virtualized diff viewer, and commit input. Added per-file `staged`/`unstaged` flags from porcelain `XY`, branch fetch (`symbolic-ref --quiet --short HEAD`), and a header with branch tooltip, refresh (`↻`), and `Stage all` (`+`).
- Each file row has a stage toggle button: `+` runs `git add -- <path>`; `−` runs `git reset -q HEAD -- <path>` (or `git rm -q --cached -- <path>` before the first commit). `Stage all` runs `git add -A`. Buttons disable while a scan or action is in flight; failures show in the existing inline note.
- Commit now commits **staged** changes only (`git commit -m <message>`); the button is disabled unless a message is present and at least one file is staged, and shows `Commit N` for the staged count. Success clears the message/input.
- Every mutation bumps shared `oh-my-herdr.gitRefresh` with a targeted `{at, on, cwd: root, nonce}` JSON string; the changes mod also listens to that tick to force a catch-up refresh after sidebar actions (fetch/pull/push/checkout). While visible it polls; local repos also watch the folder.

### VS Code workspaces

- **Detection** (`workspace.js`): `detectWorkspace(root, machine)` lists the space's current folder (local `fs.readdir`, falling back to `exec`; remote `sh -c 'ls -1A -- "$1"'` with a PowerShell fallback). Root `*.code-workspace` files are sorted so one matching the folder basename comes first, then alphabetically; the first is read with `readTextFile(path, { on: machine })`. If none is readable and `.vscode` exists, the result is `kind: "single"`; otherwise `kind: null`.
- **Parsing**: `parseJsonc` strips `//` and `/* */` comments and trailing commas outside strings (VS Code workspace files are JSONC). `parseWorkspaceFolders` reads `folders[]` entries supporting `path`, `name`, and `uri` (`file://`, including `/C:/...` Windows URIs and percent-decoding); relative paths resolve against the `.code-workspace` file's directory; `~` expands only on this computer; paths are normalized (Windows paths case-insensitive for matching, POSIX case-sensitive) and deduped; duplicate display names get ` (2)` suffixes.
- **Scheduling**: `workspaces` is a `Map` keyed by the same `[machine, cwd]` key as git. `workspaceDue` runs from the 250ms `checkNew` tick while the window is visible: missing keys or keys older than `FALLBACK` (60s) are queued, removed location keys are dropped. `refreshWorkspaces` runs up to 3 detections at once (`checkWorkspace`), then `cx.notify()`. Detection is skipped during `herdr-app check`.
- **Tree**: for a `kind: "multi"` workspace with folders, `buildAgentContext` builds `workspaceBySpace` (even when the space has no agents) using `workspaceGroups`: each visible non-pinned agent's cwd (`agent.pane` → pane `cwd`, falling back to a pane in its tab) is matched against folder paths by longest prefix (`matchFolder`); unmatched agents go into a synthetic `Other` group; empty folders are still included. `entry.groups` is stored and `entry.visible` is flattened in folder order, so `setAgentOrder` and keyboard navigation follow the displayed order; Pinned agents stay in the Pinned group.
- **Rendering**: the space row shows a `layers` workspace icon with tooltip (`Workspace: <file> · N folders` or `VS Code workspace (.vscode)`). `workspaceFolderRows` draws each folder at 26px, `pl(22)`: folder icon, name (min 48px), the same `gitTail` used by spaces (repo/branch, green `↑`, red `↓`, amber `±N` / red `!N`), rollup light, `+` (opens new-menu with `{ newMenu: true, space, folder }`), and fold chevron/count. Folder rows toggle fold on click/chevron; folds persist in `oh-my-herdr-side.foldedFolders` as `${spaceId}::${folderKey}`. Agents under a folder use `agentRow(..., depth=1)` (`pl(48)`) and their helpers `pl(64)`; `Other` has no `+` or context menu.
- **Folder git status**: `due()` adds workspace folder locations (`JSON.stringify([machine, folder.path])`) to `placeByKey`, so the existing `check()` / `gitTail` pipeline, `sameRepo`, local `watchFolder`, fallback, and `oh-my-herdr.gitRefresh` all cover folders with the same data as spaces. Folder keys are pruned when the workspace disappears or changes. Folder dirty badges call `requestOpenChanges(space.id, folder.path)`; folder right-click opens `SidebarMenu` with `menu: "folder"` and items `New tab…`, `Open Changes`, `Copy branch` (if on a branch), `Switch branch…`, `Fetch`, `Pull`, `Push` (height 300 when a repo, 110 otherwise). `GitConfirm` and `BranchPicker` accept an optional `folder` prop so actions run in that folder instead of the space's first pane.
- **Opening Changes for a folder**: `requestOpenChanges(spaceId, folder = null)` writes shared `oh-my-herdr-side.openChanges` with `{ space, folder, nonce, at }`. The sidebar switches/shows the panel as before. `oh-my-herdr-changes` watches the same key: `applyOpenRequest` accepts requests younger than 15s; `folderOverride` makes `location()` return `{ cwd: folder, on: activeSpace.machine }` while the active space matches; init resets the override and applies a fresh request; `refreshIfDue` handles new nonces and clears the override when the active space changes away. A request without `folder` clears the override. This lets the panel show changes for a folder that has no focused pane.
- **New-tab menu**: `new-menu.js` uses `props().folder` when present (falling back to the space's first pane folder / `space.folder`) for Terminal and agent `tab.new` calls and the worktree dialog, so a folder row's `+` or `New tab…` starts terminals in that folder.

### Step Code integration

Step Code (`step`) is wired into Herdr so it appears in the new-tab menu and reports its state as an agent in the tree:

- **Program entry** (`~/.config/herdr-app/programs.json`, copied under `integrations/herdr/programs.json`): key `step-code`, name `Step Code`, icon `my-icons/step.svg`, `tint: true`, `tile: "#1c1d21"`, `color: "#ffffff"`, `run: ["step"]`, `match: ["step", "step.exe", "step-code"]`. The icon is a one-color SVG of Step's brand mark (circle with the five-square cutout, `fill="currentColor"`), so Herdr tints it with the theme foreground and it stays readable in both dark and light themes. The `run` makes `knownAgents()` list Step Code in both the shipped tab-bar new menu and the space-row `+` menu; the icon and name resolve from the `app=step-code` report.
- **Status extension** (`~/.stepcode/agent/extensions/herdr-status/index.ts`, copied under `integrations/step/herdr-status/index.ts`): a Step Code extension that writes Herdr's OSC 7501 reports with `app=step-code` and BEL termination, only when `HC_TERMINAL_ID` or `HC_TERMINAL_SOCKET` is set and stdout is a TTY.
  - `session_start` → `idle` (the agent appears in the sidebar as soon as Step starts).
  - `agent_start` and `turn_start` → `working`.
  - `agent_settled` → `done` on normal finish, or `error` with a base64 `msg` when `event.failure` is present (auto-retries/compaction/follow-ups are already folded into `agent_settled`).
  - `ui_prompt_start` → `blocked` with `kind=permission` for `confirm` prompts and `kind=question` otherwise, plus the prompt title as a base64 `msg`; `ui_prompt_end` returns to `working` while running or `idle` otherwise (nested prompts are counted).
  - `session_shutdown` → `clear`.
- The extension is auto-discovered from the global extensions folder; no Step config edit is needed. Reports are deduplicated and only sent on state changes.

### Folding and pins

- Machine folds use the shipped `machines.folded` key in this mod's `localStorage`.
- Space agent folds and the Pinned fold persist in `oh-my-herdr-side.foldedSpaces` (space ids plus `"pinned"`); stale ids are dropped on render.
- Helper folds persist in `oh-my-herdr-side.agents.helpers`; the default comes from the layout option `helpers === "folded"`, and a blocked helper always shows.
- Pin clicks write `herdr.pinned` through `hc(["label", address, ...])` with an optimistic pending state (`oh-my-herdr-side.agents.pendingPins`) and a 4-second feedback window; `terminal.pin` restores pending pins for terminals that have not reported the label yet.
- Agent state-change times are tracked in `oh-my-herdr-side.agents.changed` for the age column; a 30-second timer refreshes ages while the window is visible.

### Machine resources

- `SpaceList` samples machines on a 2-second timer that checks which machines are due, paused while the window is not visible and skipped during `herdr-app check` (`checking()`).
- Machines sampled are this computer plus every remote machine with a ready layout or a space: machine headers only render once a remote machine is known, so nothing is sampled while only this computer exists.
- **Linux/procfs machines** (local Linux or remote Unix) are sampled every 4 seconds with `readTextFile("/proc/stat", { on: machine })`, `/proc/meminfo` and `/proc/loadavg`. CPU usage is the delta between the previous and current `/proc/stat` counters (idle + iowait over the first 8 fields); the first sample takes a second read 300ms later so the first CPU number is real. Memory used is `MemTotal - MemAvailable` (falling back to `MemFree`); load is the first number of `/proc/loadavg`.
- **Windows machines** (local Windows, or a remote without procfs) are sampled every 10 seconds by running `powershell -NoProfile -NonInteractive -Command <script>` with `exec` (`{ on: machine, timeout: 15000 }`). The script calls `GlobalMemoryStatusEx` for total/available physical memory and samples `GetSystemTimes` twice 250ms apart for CPU usage.
- When sampling fails, the last known values stay on screen and the machine is retried on its next interval; a machine that never answers shows no resource line.
- Windows sampling starts a short PowerShell process (about 0.7-1.8s) every 10 seconds; Linux sampling is three small file reads every 4 seconds.

## Built from

- **Layout**: clone Herdr's `main` layout (`herdr-app do layout.clone '{"name":"main","as":"oh-my-herdr"}'`), then:
  - point the `spaces` block (id `spaces`, `weight: 1`, `min: 90`) at `{"mod":"oh-my-herdr-side","props":{"part":"spaces"}}`;
  - remove the separate `agents` block from `sidebar-lists` (the merged mod now draws agents under spaces);
  - point the `panel-body` `changes` block at `{"mod":"oh-my-herdr-changes","props":{"bare":true}}`;
  - leave sidebar `top`, `foot` and the rest on the shipped mods (`sheet-side` parts `top`/`foot`, `sheet-tabs`, `sheet-pane`, `files`).
- **`mods/oh-my-herdr-side/`**: a clone of the shipped `sheet-side` (`herdr-app do mod.clone '{"name":"sheet-side","as":"oh-my-herdr-side"}'`; `mod.clone` rewrote its self-opening overlay mod names).
  - `main.js`: heading changed to `Spaces N · N agents`; handles the `newMenu` overlay prop by rendering `NewMenu`, and `gitConfirm` / `gitBranchPicker` props by rendering `GitConfirm` / `BranchPicker`; the rest of the shell is the clone's.
  - `new-menu.js`: adapted from the shipped `new-menu` mod so the popup can target a space from `props().space` and a folder from `props().folder`; rows use `tree-new-*` ids.
  - `menus.js`: the space right-click menu gains `New tab…`, and for repo spaces `Open Changes`, `Copy branch`, `Switch branch…`, `Fetch`, `Pull`, `Push` (Pull/Push open `GitConfirm`); `menu: "folder"` adds the matching folder menu; the rest is the clone's.
  - `git.js`: `parseStatusV2`, `STATUS_ARGS`, `GIT_TICK`/`GIT_ACTION`/`OPEN_CHANGES` shared keys, `bumpGitRefresh`, `requestGitAction`/`requestCheckout`/`requestNewBranch`, `requestOpenChanges(spaceId, folder?)`, `copyBranch`, `runGitAction` (`fetch`/`pull --ff-only`/`push`), `loadBranches`, `checkoutBranch`, `createBranch` (`git checkout -b`).
  - `git-ui.js`: `GitConfirm` dialog and `BranchPicker` popup; both accept an optional `folder` override, close immediately on confirm/pick/create, and queue the git action through shared `oh-my-herdr-side.gitAction` (the persistent sidebar copy runs it and posts the toast/refresh). `BranchPicker` adds an `InputState` search field (`Search or create a branch…`, `git-branch-search`) with case-insensitive multi-term filtering via `filtered()`, scroll reset on change, a no-match message, and the new-branch flow (`items()`, `branchProblem`, `New branch…` mode with `newInput`, `startNew`/`backToList`/`create`).
  - `workspace.js`: `detectWorkspace`, `parseJsonc`/`stripJsonc`, `parseWorkspaceFolders`, `normalizePath`, `matchFolder`, `isWindowsPath`; directory listing via local `fs.readdir` or `exec("sh"/"powershell")`, reading `.code-workspace` via `readTextFile`.
  - `sidebar.js`, `agents.js`: the clone's unchanged files (`agents.js` is imported by `main.js` but the layout only uses `part: "spaces"`).
  - `spaces.js`: adds machine resource sampling and the machine-header resource line; merges agents into the tree; extends `check()` with `git status` counts; renders the dirty badge and colors; handles the shared open-changes request, refresh tick, and git action runner; detects workspaces and renders the folder level and folder git tails. New helpers: `parseLinuxStat`, `parseLinuxMem`, `parseLoad`, `cpuFromCounters`, `sampleWindows`, `resourceSummary`, `resourceDetail`, `WINDOWS_RESOURCE_SCRIPT`; agent helpers `labelsFor`, `age`, `appIcon`, `statusMark`, `rollupLight`, `helperChoices`, `saveHelperChoices`, `agentCwd`, `gitBusyKey`, `gitActionLabel`; `SpaceList` methods `resourceMachines`, `refreshResources`, `sampleResource`, `buildAgentContext`, `agentRow`, `helperRow`, `pinnedItems`, `workspaceGroups`, `workspaceFolderRows`, `folderMenu`, `toggleFolderFold`, `saveFoldedFolders`, `workspaceDue`, `refreshWorkspaces`, `checkWorkspace`, `trackAgents`, `restorePins`, `togglePin`, `writePin`, `toggleSpaceFold`, `saveFoldedSpaces`, `handleOpenChanges`, `handleGitAction`. Imports `image` from `gpui-kit` and `agents, terminals, focused, setAgentOrder, readTextFile` from `herdr` in addition to the shipped imports.
  - Commands used: the shipped space actions plus `pane.focus`, `terminal.peek`, `terminal.pin`, `tab.new`, `space.new`, `exec("powershell", ...)`, `exec("git", ...)`, `hc(["label", ...])`, `notify(...)`. Files read: `/proc/stat`, `/proc/meminfo`, `/proc/loadavg`.
- **`mods/oh-my-herdr-changes/`**: a clone of shipped `changes` (`main.js`, `changes.svg`, `mod.json` with `cloned_from`). Adds staged/unstaged parsing, branch fetch, header refresh + stage all, per-file stage/unstage, staged-only commit, shared refresh tick handling, and folder override via shared `oh-my-herdr-side.openChanges`. Uses the same `herdr.repoStatus.v2` cache and `READ` git flags as the shipped mod.
- **`mods/agents-by-machine/`**: kept in the repo as an optional standalone Agents mod (machine-grouped agents, no resources). The merged layout no longer uses it.
- **Step Code integration**: `integrations/herdr/programs.json` + `integrations/herdr/my-icons/step.svg` are copies of `~/.config/herdr-app/programs.json` and `my-icons/step.svg`; `integrations/step/herdr-status/index.ts` is a copy of `~/.stepcode/agent/extensions/herdr-status/index.ts`. The extension uses `@step-harness/coding-agent` types, `process.env.HC_TERMINAL_ID`/`HC_TERMINAL_SOCKET`, `process.stdout.isTTY`, `Buffer.from(..., "utf8").toString("base64")`, and the Step events `session_start`, `agent_start`, `turn_start`, `agent_settled`, `ui_prompt_start`, `ui_prompt_end`, `session_shutdown`.
- **LocalStorage / shared keys**: `oh-my-herdr-side.foldedSpaces`, `oh-my-herdr-side.agents.changed`, `oh-my-herdr-side.agents.helpers`, `oh-my-herdr-side.agents.pendingPins`, `oh-my-herdr-side.foldedFolders`; machine folds stay `machines.folded`. Shared state adds `oh-my-herdr.gitRefresh` (number or JSON string `{at, on, cwd, nonce}`), `oh-my-herdr-side.gitAction` (`{space, folder, action|branch, create?, nonce, at}`), and `oh-my-herdr-side.openChanges` (`{space, folder, nonce, at}`).

## Watch out

- The machine header, its resource line and its rollup light only render when at least one remote machine is known (shipped Spaces behavior). With only this computer there is no machine header, though space rows and nested agents still appear.
- The clone `oh-my-herdr-side` is a personal mod and will not receive Herdr's updates; if Herdr updates `sheet-side`, re-clone and re-apply the `main.js` heading change and the `spaces.js` resource + merged-agent + git patches. The same applies to `oh-my-herdr-changes` when Herdr updates `changes`.
- Dirty status runs `git status --porcelain=v2` on every known space (including remote ones) through the existing coalesced refresh path (`AT_ONCE` 6, fallback 60s, folder watch for local repos). Very large or slow repos may show stale counts until the next trigger; the status read uses `--no-optional-locks` and `core.fsmonitor=false` to avoid creating index-lock/watch loops.
- `Pull` is `--ff-only`; `Fetch`/`Pull`/`Push` are non-interactive `exec` calls (no credential prompts); failures appear as error toasts. Confirming Pull/Push or choosing a branch closes the overlay before the command runs: the request is queued through shared `oh-my-herdr-side.gitAction` and executed by the persistent sidebar copy, so slow SSH/network Git never freezes the dialog and closing the overlay does not cancel the action or its toast. The branch picker only lists local branches and runs `git checkout` (dirty-tree conflicts surface as a checkout-failed toast).
- The Changes panel commits only staged files. Use the per-file `+` buttons or `Stage all` first; the commit button is disabled until a message is entered and at least one file is staged.
- VS Code workspaces are detected only at the space's current folder root (not recursively); multiple `.code-workspace` files pick the basename-matching one or the first alphabetically; only `.code-workspace` and `.vscode` are read, not VS Code's live state. `folders` outside the space root display and match agents by cwd; `~` in `folders` expands only locally. Detection adds one directory listing + config read per space per 60s and up to 3 concurrent detections; folder git checks join the existing coalesced git queue and share its 60s fallback/watch behavior.
- Folder dirty badge / `Open Changes` sets a Changes folder override until the active space changes or another open request arrives; the override is ignored after 15s (stale shared request from a previous session). Folder context menu mirrors the space Git menu but omits rename/close/color/worktree.
- Resource sampling assumes procfs on Unix-like machines (Linux, WSL) and `powershell.exe` on Windows; a machine with neither shows no resource line.
- Space row fold chevron is the only part of a space row that toggles agents; clicking elsewhere selects the space and dragging reorders it. Agent rows are not drag targets.
- Pinned agents appear only in the Pinned group. A space containing only pinned agents shows its rollup light but no chevron.
- Indicator lights hide `idle` (no light) to keep the tree quiet; agent rows still show the idle ring.
- Machine fold state for the cloned mod lives in its own `localStorage` (`machines.folded`), separate from the shipped `sheet-side`; space colors and sidebar width stay in shared state.
- The Step Code extension only reports inside a Herdr-managed terminal (`HC_TERMINAL_ID`/`HC_TERMINAL_SOCKET` present) whose stdout is a TTY; outside Herdr or with piped output it stays a plain terminal. `knownAgents()` results are cached for up to a minute per machine, so a freshly added `programs.json` entry can take up to a minute to appear in an already-open new-tab menu. The custom icon lives in `my-icons/` because Herdr rewrites `icons/` on start.

## Done when

- `herdr-app check` passes for `mods/oh-my-herdr-side` and `mods/oh-my-herdr-changes`.
- With the cloned layout active, the sidebar shows `Spaces N · N agents`, then machine headers with resource lines (for example `This computer` `CPU 25% · 15.0/27.7 GB (54%)`, and a remote Linux machine `CPU 3% · 3.4/23.5 GB (14%) · load 0.04`) and rollup lights; there is no separate Agents column.
- Each space shows its agent under it (for example `oh-my-herdr` → `Read ~/.config/herdr...`, and other spaces with their own agent titles), with the space chevron folding/unfolding its agents and the folded state surviving a restart.
- Hovering a space row (or its active state) shows the `+` button; clicking it opens the new-tab popup for that space, and choosing Terminal or an agent runs `tab.new` with that space's id. The space right-click menu shows `New tab…` as its first item.
- In a dirty repo space, the row shows `main ±N` (or the branch + `±N`/`!N`) with `↑`/`↓` colored; hovering the badge shows staged/unstaged/untracked/conflicted counts; clicking the badge opens Changes for that space (switching spaces if needed).
- The space menu for a repo shows `Open Changes`, `Copy branch`, `Switch branch…`, `Fetch`, `Pull`, `Push`, and the worktree entries. `Copy branch` fills the clipboard; `Switch branch…` lists local branches with a search box (typing filters live; ↑/↓, Enter, Esc work; typing a new valid name offers `Create branch "<name>"` and `New branch…` opens the inline create form); Pull/Push show a confirmation dialog that closes immediately on confirm (the persistent sidebar runs the command and toasts the result). While that command runs, the target space/folder row replaces its Git tail with a spinning indicator and action label (`Pulling…`, `Pushing…`, `Fetching…`, `Switching to …`, `Creating …`); the normal tail returns when the action finishes.
- Changes shows the cloned panel: branch tooltip, refresh, `Stage all`, per-file `+`/`−`, and a commit row whose button reads `Commit N` and commits only staged files.
- A workspace space shows the workspace icon and folder rows (for example `api` → `main ±N`, `Web` → `feature ±N`) with the same git tail/colors as spaces; agents are nested under their matching folder (or `Other`); folder `+` opens the new-tab menu for that folder; folder right-click shows the Git menu; folder dirty badge/`Open Changes` opens Changes for that folder.
- Pinning an agent moves it into a top `Pinned` group with `space · detail`, and unpinning returns it under its space/folder.
- Starting `step` inside a Herdr terminal shows a `Step Code` row with its brand icon and the idle ring in the space tree; `herdr-app ls` reports `status: "idle"`, `app: "step-code"`; the new-tab menu lists `Step Code` as installed (with a `3` shortcut) and starts it with `argv: ["step"]`.
- Folding a machine hides its spaces and agents while keeping its resource line; the rollup light stays visible on the machine header.
- Resizing the sidebar to 44px shows the rail with space marks and status glyphs plus the `»` button; clicking `»` restores the remembered expanded width.
- `herdr-app status` reports `"errors": []`.
