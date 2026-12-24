# Oh My Herdr Sidebar

A two-mod sidebar setup for Herdr. The Spaces column keeps its machine groups ("This computer", `bsi`, `rhome`, ...) and now shows each machine's live CPU, memory and load average under its header. The Agents column groups agents by machine, with each row naming its space followed by its tab or live title; pinned agents stay in a Pinned group on top.

![Oh My Herdr Sidebar](preview.png)

## What you see

### Spaces column (`oh-my-herdr-side`, `part: "spaces"`)

Everything in the shipped Spaces list is unchanged: machine headers with monitor/server icon, connected dot, `+` button and fold chevron; space rows with color/letter marks, branch/ahead/behind tails, drag reorder and right-click menu; rail mode below 160px.

- **Machine resources** appear on a second line inside each machine header (10px dim text, 13px line height, indented under the machine name): `CPU 6% · 15.7/27.7 GB (57%)` for this computer, and `CPU 1% · 3.3/23.5 GB (14%) · load 0.04` for a Linux machine. Memory is used/total GB plus percent; `load` is the 1-minute load average where `/proc/loadavg` exists. The line truncates and its tooltip spells it out: `CPU 6% · Memory 15.7 / 27.7 GB (57%) · Load average (1m) 0.04`.
- The resource line stays visible when the machine group is folded; it is hidden in rail mode.
- Folding, expanding, hovering, the `+` button and the machine tooltip work on the whole header including the resource line.

### Agents column (`agents-by-machine`)

- **Heading** (30px high, 8px side padding, 6px top margin): "Agents" in 11.5px medium dim text, the agent count in dim, and a blocked count in `blocked` ("1 needs you"). On the right is a 14px `layers` icon tinted dim, tooltip "Grouped by machine".
- **Machine group headers** (28px high, 4px top margin, 8px side padding, 7px gap, 7px radius, hover `theme().hover`): a 15px icon slot (13px `monitor` for this computer, `server` for remote machines, `pin` for Pinned), the machine name in 11.5px medium muted, a flex spacer, the group count in dim, and a 12px chevron. A folded group with a non-idle urgent state shows a compact mark ("!" pill, spinner or dot) before the count. No resource line here.
- **Agent rows** (30px high, 8px side padding, 7px gap, 7px radius): focused rows use `theme().selected`, hover `theme().hover`. 15px program icon, 13px space-name title (max 112px when a detail follows), then a dim `· detail` (tab name or live title, falling back to the program name for an unnamed numbered tab). Hover replaces the age with a 13px `pin`/`pin-off` button; otherwise the age since the last state change shows in 11.5px dim (`<1m`, `22m`, `5d`).
- **Status marks** at the right edge: `blocked` "Needs you" pill (10.5px semibold, `blocked` on `blocked + "26"`, 18px high, 5px radius), `working` 12px spinner in `working` (900ms), `idle` 7px ring in `idle`/`dim`, `done` 7px dot in `done`.
- **Helpers** (live terminals whose `parent` is the agent): 26px rows indented 28px with 1.5px `input` tree lines, 14px icon, 13px name and status mark. Parents with helpers show an 11px chevron and, folded, the helper count tinted by the most urgent helper state.
- **Empty state**: "Agents show up here once they report their status." in 12px dim text with an 18px line height.
- **Rail** (sidebar narrower than 160px): centered 36x26 agent cells with 15px icon and compact status mark, tooltip "space · tab", plus a 28px "»" button to expand the sidebar.

## How it behaves

### Machine resources (in `oh-my-herdr-side/spaces.js`)

- `SpaceList` samples machines on a 2-second timer that checks which machines are due, paused while the window is not visible and skipped during `herdr-app check` (`checking()`).
- Machines sampled are this computer plus every remote machine with a ready layout or a space: machine headers only render once a remote machine is known, so nothing is sampled while only this computer exists.
- **Linux/procfs machines** (local Linux or remote Unix) are sampled every 4 seconds with `readTextFile("/proc/stat", { on: machine })`, `/proc/meminfo` and `/proc/loadavg`. CPU usage is the delta between the previous and current `/proc/stat` counters (idle + iowait over the first 8 fields); the first sample takes a second read 300ms later so the first CPU number is real. Memory used is `MemTotal - MemAvailable` (falling back to `MemFree`); load is the first number of `/proc/loadavg`.
- **Windows machines** (local Windows, or a remote without procfs) are sampled every 10 seconds by running `powershell -NoProfile -NonInteractive -Command <script>` with `exec` (`{ on: machine, timeout: 15000 }`). The script calls `GlobalMemoryStatusEx` for total/available physical memory and samples `GetSystemTimes` twice 250ms apart for CPU usage.
- When sampling fails, the last known values stay on screen and the machine is retried on its next interval; a machine that never answers shows no resource line.
- Windows sampling starts a short PowerShell process (about 0.7-1.8s) every 10 seconds; Linux sampling is three small file reads every 4 seconds.

### Agents grouping (in `agents-by-machine/main.js`)

- Groups are Pinned (if any), then "This computer" for agents whose space is on this machine, then remote machines sorted by name. Agents inside a group keep `agents()` order (space, tab, pane). Pinned agents are removed from their machine group and sorted by urgency, then change time, then `seq`. The display order is published with `setAgentOrder` so `agent.next`, `agent.prev` and `agent.select` follow it.
- An agent's machine comes from its space's `machine` field in `spaces()`; if the space is not listed yet, the prefix of a remote address (`bsi/t3`) is used.
- Clicking an agent row runs `pane.focus {pane}`; a helper row runs `pane.focus {terminal}` when the helper is a listed agent, else `terminal.peek {terminal}`.
- Clicking a group header folds/unfolds it, persisted in `localStorage` under `agents-by-machine.folded`; folds for machines with no agents left are dropped.
- Helper folds persist under `agents-by-machine.helpers`; the default comes from the layout option `helpers === "folded"`, and a blocked helper always shows.
- The pin button writes `herdr.pinned` through `hc(["label", address, ...])` with an optimistic pending state (`agents-by-machine.pendingPins`) and a 4-second feedback window; `terminal.pin` restores pending pins.
- The age column refreshes on a 30-second timer while the window is visible. The "»" rail button toggles the sidebar like the shipped sidebar: remembers expanded width per layout under `shared(["sidebar.width", layout])`, folds to 44px (76px on macOS), expands back, or hides the sidebar when the layout option `sidebar_button` is "hide" and the layout has a `sheet-left-margin` node.

## Built from

- **Layout**: clone Herdr's `main` layout (`herdr-app do layout.clone '{"name":"main","as":"oh-my-herdr"}'`), then:
  - change the `spaces` block (id `spaces`, `weight: 1`, `min: 90`) to `{"mod":"oh-my-herdr-side","props":{"part":"spaces"}}`;
  - change the `agents` block (id `agents`, `weight: 1`, `min: 90`) to `{"mod":"agents-by-machine"}`;
  - leave the sidebar `top`, `foot` blocks and everything else on the shipped mods (`sheet-side` parts `top`/`foot`, `sheet-tabs`, `sheet-pane`, `files`, `changes`).
- **`mods/agents-by-machine/`**: `mod.json` (`{"place":"none","title":"Agents by Machine"}`) and `main.js`, default-exporting `AgentsByMachine extends View`. Imports `div, image, svg, View` from `gpui-kit`; `v_flex, h_flex` from `gpui-base`; `agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, window, layout, layoutOptions, checking, hc` from `herdr`. Commands: `pane.focus`, `terminal.peek`, `terminal.pin`, `layout.resize`, `layout.show`, `layout.hide`, plus `hc label`. Assets: shipped `mods/workspace-chrome/{spinner,chevron-down,chevron-right,pin,pin-off,layers,monitor,server}.svg`. Adapted from the shipped `sheet-side` agents list. LocalStorage keys: `agents-by-machine.{changed,folded,helpers,pendingPins}`.
- **`mods/oh-my-herdr-side/`**: a clone of the shipped `sheet-side` (`herdr-app do mod.clone '{"name":"sheet-side","as":"oh-my-herdr-side"}'`; `mod.clone` rewrote its self-opening overlay mod names). `main.js`, `menus.js`, `sidebar.js` and `agents.js` are the clone's unchanged files; `spaces.js` adds the resource helper functions (`parseLinuxStat`, `parseLinuxMem`, `parseLoad`, `cpuFromCounters`, `sampleWindows`, `resourceSummary`, `resourceDetail`, `WINDOWS_RESOURCE_SCRIPT`), `SpaceList` resource state/methods (`resourceMachines`, `refreshResources`, `sampleResource`), the `readTextFile` import, and the second resource line in the machine header. Commands used: the shipped space actions plus `exec("powershell", ...)`; files read: `/proc/stat`, `/proc/meminfo`, `/proc/loadavg`. The `spaces` block keeps `props.part = "spaces"`, so only the Spaces part of the clone is used; top/foot remain the original `sheet-side`.

## Watch out

- The machine header and its resource line only render when at least one remote machine is known (shipped Spaces behavior). With only this computer there is no machine header to show resources under.
- The clone `oh-my-herdr-side` is a personal mod and will not receive Herdr's updates; if Herdr updates `sheet-side`, re-clone and re-apply the `spaces.js` resource patch.
- Resource sampling assumes procfs on Unix-like machines (Linux, WSL) and `powershell.exe` on Windows; a machine with neither shows no resource line. Windows sampling starts a PowerShell process every 10 seconds; Linux sampling is three small file reads every 4 seconds.
- Windows CPU is averaged over a 250ms sample; Linux CPU is averaged over the interval between samples. Load average is only shown for procfs machines.
- Machine fold state for the cloned spaces mod lives in that mod's own `localStorage` (`machines.folded`), separate from the shipped `sheet-side`; space colors and sidebar width stay in shared state, so they remain shared with the other `sheet-side` parts.
- Agents are grouped by machine in `agents-by-machine`; the two mods are independent, so either can be swapped out without breaking the other.

## Done when

- `herdr-app check` passes for both `mods/agents-by-machine` and `mods/oh-my-herdr-side`.
- With the cloned layout active, the Spaces column shows "This computer" (`CPU 6% · 15.7/27.7 GB (57%)`), `bsi` (`CPU 1% · 3.3/23.5 GB (14%) · load 0.04`) and `rhome` (`CPU 9% · 8.3/30.5 GB (27%) · load 1.16`) under their headers, updating on their intervals; hovering a resource line shows the spelled-out detail.
- The Agents column shows "Agents 7" with the layers icon, then "This computer" (1), `bsi` (4: coyote, ura, horsefly, BSI.Koala) and `rhome` (2: anex, blog-craft) with no resource line; each agent row shows its space name, dim `· detail`, icon, age and status mark.
- Folding a machine group in either column keeps its header behavior (the Spaces resource line stays visible); folding state survives a restart.
- Resizing the sidebar to 44px shows both rails with icons and the "»" button; clicking "»" restores the remembered expanded width.
- `herdr-app status` reports `"errors": []`.
