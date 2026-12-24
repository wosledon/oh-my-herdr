# Oh My Herdr Sidebar

A merged Herdr sidebar: Spaces and Agents are one tree — machine → space → agent. Machine headers keep their live CPU/memory/load line, each space row shows its agent rollup light and a fold chevron, and each agent sits under its space with its own status light, age, helpers and pin. Pinned agents sit in a Pinned group on top.

![Oh My Herdr Sidebar](preview.png)

## What you see

### Heading

"Spaces" with the space count and, when there are agents, `· N agents` (for example `Spaces 7 · 7 agents`) in 11.5px medium dim text, with the 26px New space `+` button on the right. There is no separate Agents column or heading.

### Machine headers

A header per machine (this computer first, then remote machines by name), unchanged from the shipped Spaces list: monitor/server icon, machine name, disconnected/rebuilt state, `+` button, connection dot and fold chevron. It folds all spaces and agents on that machine.

- **Agent rollup light** sits just before the connection dot: `blocked` shows a compact "!" pill in `blocked` on `blocked + "26"`, `working` a 12px spinner in `working`, `done` a 7px dot in `done`; `idle` shows no light. It is the highest urgency over all agents on that machine (helpers included, pinned included).
- **Machine resources** appear on a second line (10px dim text, 13px line height, indented under the machine name): `CPU 25% · 15.0/27.7 GB (54%)` for this computer and `CPU 3% · 3.4/23.5 GB (14%) · load 0.04` for a Linux machine. Memory is used/total GB plus percent; `load` is the 1-minute load average where `/proc/loadavg` exists. The line truncates and its tooltip spells it out (`CPU 25% · Memory 15.0 / 27.7 GB (54%) · Load average (1m) 0.04`). It stays visible when the machine is folded; rail mode hides it.

### Space rows

The shipped space row: color dot or letter/emoji mark, name, git tail (repo/branch/ahead/behind only when unusual), active highlight, drag reorder within the machine, right-click space menu, and worktree rows nested under their repo. Below 160px the rail shows the same compact space marks with the space status glyph.

Added on the right of each expanded space row:

- **Agent rollup light** for that space (same blocked/working/done marks; `idle` shows no light), taken over all agents in the space including helpers and pinned agents.
- **Fold chevron** (11px, down when open, right when folded) and the visible agent count when folded, only when the space has non-pinned agents. Clicking the chevron toggles the agents under that space and does not select or drag the space; the fold is remembered.
- A space with no agents, or with only pinned agents (shown in Pinned), has no chevron; a space with only pinned agents still shows its rollup light.
- **New tab button**: an 18px `+` button appears at the right of the space row while the row is hovered or when it is the active space (tooltip "New tab or agent"). Clicking it opens the new-tab menu targeting that space without selecting or dragging it. The space right-click menu also starts with `New tab…` for the same menu.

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
  - leave sidebar `top`, `foot` and the rest on the shipped mods (`sheet-side` parts `top`/`foot`, `sheet-tabs`, `sheet-pane`, `files`, `changes`).
- **`mods/oh-my-herdr-side/`**: a clone of the shipped `sheet-side` (`herdr-app do mod.clone '{"name":"sheet-side","as":"oh-my-herdr-side"}'`; `mod.clone` rewrote its self-opening overlay mod names).
  - `main.js`: heading changed to `Spaces N · N agents`; handles the `newMenu` overlay prop by rendering `NewMenu`; the rest of the shell is the clone's.
  - `new-menu.js`: adapted from the shipped `new-menu` mod so the popup can target a space from `props().space`; rows use `tree-new-*` ids.
  - `menus.js`: the space right-click menu gains a leading `New tab…` item that opens the popup for that space (the rest is the clone's).
  - `sidebar.js`, `agents.js`: the clone's unchanged files (`agents.js` is imported by `main.js` but the layout only uses `part: "spaces"`).
  - `spaces.js`: adds machine resource sampling and the machine-header resource line; merges agents into the tree. New helpers: `parseLinuxStat`, `parseLinuxMem`, `parseLoad`, `cpuFromCounters`, `sampleWindows`, `resourceSummary`, `resourceDetail`, `WINDOWS_RESOURCE_SCRIPT`; agent helpers `labelsFor`, `age`, `appIcon`, `statusMark`, `rollupLight`, `helperChoices`, `saveHelperChoices`; `SpaceList` methods `resourceMachines`, `refreshResources`, `sampleResource`, `buildAgentContext`, `agentRow`, `helperRow`, `pinnedItems`, `trackAgents`, `restorePins`, `togglePin`, `writePin`, `toggleSpaceFold`, `saveFoldedSpaces`. Imports `image` from `gpui-kit` and `agents, terminals, focused, setAgentOrder, readTextFile` from `herdr` in addition to the shipped imports.
  - Commands used: the shipped space actions plus `pane.focus`, `terminal.peek`, `terminal.pin`, `tab.new`, `space.new`, `exec("powershell", ...)`, `hc(["label", ...])`. Files read: `/proc/stat`, `/proc/meminfo`, `/proc/loadavg`.
- **`mods/agents-by-machine/`**: kept in the repo as an optional standalone Agents mod (machine-grouped agents, no resources). The merged layout no longer uses it.
- **Step Code integration**: `integrations/herdr/programs.json` + `integrations/herdr/my-icons/step.svg` are copies of `~/.config/herdr-app/programs.json` and `my-icons/step.svg`; `integrations/step/herdr-status/index.ts` is a copy of `~/.stepcode/agent/extensions/herdr-status/index.ts`. The extension uses `@step-harness/coding-agent` types, `process.env.HC_TERMINAL_ID`/`HC_TERMINAL_SOCKET`, `process.stdout.isTTY`, `Buffer.from(..., "utf8").toString("base64")`, and the Step events `session_start`, `agent_start`, `turn_start`, `agent_settled`, `ui_prompt_start`, `ui_prompt_end`, `session_shutdown`.
- **LocalStorage keys**: `oh-my-herdr-side.foldedSpaces`, `oh-my-herdr-side.agents.changed`, `oh-my-herdr-side.agents.helpers`, `oh-my-herdr-side.agents.pendingPins`; machine folds stay `machines.folded`.

## Watch out

- The machine header, its resource line and its rollup light only render when at least one remote machine is known (shipped Spaces behavior). With only this computer there is no machine header, though space rows and nested agents still appear.
- The clone `oh-my-herdr-side` is a personal mod and will not receive Herdr's updates; if Herdr updates `sheet-side`, re-clone and re-apply the `main.js` heading change and the `spaces.js` resource + merged-agent patches.
- Resource sampling assumes procfs on Unix-like machines (Linux, WSL) and `powershell.exe` on Windows; a machine with neither shows no resource line.
- Space row fold chevron is the only part of a space row that toggles agents; clicking elsewhere selects the space and dragging reorders it. Agent rows are not drag targets.
- Pinned agents appear only in the Pinned group. A space containing only pinned agents shows its rollup light but no chevron.
- Indicator lights hide `idle` (no light) to keep the tree quiet; agent rows still show the idle ring.
- Machine fold state for the cloned mod lives in its own `localStorage` (`machines.folded`), separate from the shipped `sheet-side`; space colors and sidebar width stay in shared state.
- The Step Code extension only reports inside a Herdr-managed terminal (`HC_TERMINAL_ID`/`HC_TERMINAL_SOCKET` present) whose stdout is a TTY; outside Herdr or with piped output it stays a plain terminal. `knownAgents()` results are cached for up to a minute per machine, so a freshly added `programs.json` entry can take up to a minute to appear in an already-open new-tab menu. The custom icon lives in `my-icons/` because Herdr rewrites `icons/` on start.

## Done when

- `herdr-app check` passes for `mods/oh-my-herdr-side`.
- With the cloned layout active, the sidebar shows `Spaces 7 · 7 agents`, then machine headers with resource lines (`This computer` `CPU 25% · 15.0/27.7 GB (54%)`, `bsi` `CPU 3% · 3.4/23.5 GB (14%) · load 0.04`, `rhome` `CPU 8% · 8.4/30.5 GB (28%) · load 0.74`) and rollup lights; there is no separate Agents column.
- Each space shows its agent under it (`oh-my-herdr` → `Read ~/.config/herdr...`; `coyote` → `upload file to oss failed...`; `ura`, `horsefly`, `BSI.Koala`, `anex`, `blog-craft`), with the space chevron folding/unfolding its agents and the folded state surviving a restart.
- Hovering a space row (or its active state) shows the `+` button; clicking it opens the new-tab popup for that space, and choosing Terminal or an agent runs `tab.new` with that space's id. The space right-click menu shows `New tab…` as its first item.
- Pinning an agent moves it into a top `Pinned` group with `space · detail`, and unpinning returns it under its space.
- Starting `step` inside a Herdr terminal shows a `Step Code` row with its brand icon and the idle ring in the space tree; `herdr-app ls` reports `status: "idle"`, `app: "step-code"`; the new-tab menu lists `Step Code` as installed (with a `3` shortcut) and starts it with `argv: ["step"]`.
- Folding a machine hides its spaces and agents while keeping its resource line; the rollup light stays visible on the machine header.
- Resizing the sidebar to 44px shows the rail with space marks and status glyphs plus the `»` button; clicking `»` restores the remembered expanded width.
- `herdr-app status` reports `"errors": []`.
