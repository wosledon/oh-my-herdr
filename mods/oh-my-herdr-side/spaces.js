// Workspace spaces adapted from Herdr's shipped spaces mod. Worktrees sit under their checkout,
// grouped by machine when more than one is known. After a space's name, its git tail:
// repo/branch when unusual, ahead/behind (green/red) and an uncommitted-changes badge
// that opens the Changes panel. Agent state lives in the agents list, not here. Click to
// switch, right-click for its menu, drag to reorder.

import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, machines, panes, agents, terminals, focused, setAgentOrder, run, openOverlay, exec, hc, shared, setShared, watchFolder, window, checking, layoutOptions, readTextFile } from "herdr";
import { GIT_ACTION, GIT_TICK, OPEN_CHANGES, STATUS_ARGS, checkoutBranch, createBranch, parseStatusV2, requestOpenChanges, runGitAction } from "./git.js";
import { detectWorkspace, matchFolder } from "./workspace.js";

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
export function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

function spaceLocations(sp, ps) {
  const spaceByTab = new Map();
  const cwdBySpace = new Map();
  for (const s of sp) for (const tab of s.tabs ?? []) spaceByTab.set(tab.id, s.id);
  // Pane order decides the first live folder, even for a space with multiple tabs.
  for (const pane of ps) {
    const id = spaceByTab.get(pane.tab);
    if (id && pane.cwd && !cwdBySpace.has(id)) cwdBySpace.set(id, pane.cwd);
  }
  const locations = sp.map(s => {
    const machine = s.machine ?? null;
    const cwd = cwdBySpace.get(s.id) ?? s.folder;
    return { machine, cwd, key: JSON.stringify([machine, cwd]) };
  });
  return { spaceByTab, locations };
}

function agentCwd(agent, ps) {
  if (!agent) return null;
  if (agent.pane) {
    const pane = ps.find(p => p.pane === agent.pane);
    if (pane?.cwd) return pane.cwd;
  }
  if (agent.tab) {
    const pane = ps.find(p => p.tab === agent.tab && p.cwd);
    if (pane?.cwd) return pane.cwd;
  }
  return null;
}

const gitBusyKey = (spaceId, folder) => folder ? `folder:${spaceId}::${folder}` : `space:${spaceId}`;
const gitActionLabel = req => {
  if (req.branch) return `${req.create ? "Creating" : "Switching to"} ${req.branch}\u2026`;
  if (req.action === "fetch") return "Fetching\u2026";
  if (req.action === "pull") return "Pulling\u2026";
  if (req.action === "push") return "Pushing\u2026";
  return `Running git ${req.action}\u2026`;
};
const RAIL_CELL = 32;
// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
const SIDE_MIN = 48;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
const FOLDED_WORKSPACE_KEY = "oh-my-herdr-side.foldedFolders";
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

export const PALETTE = [
  ["ansi6", "Cyan"], ["ansi3", "Yellow"], ["ansi4", "Blue"],
  ["ansi5", "Magenta"], ["ansi2", "Green"], ["ansi1", "Red"],
];
export const DEFAULT_COLOR = PALETTE[0][0];
// A colored square with the space's first letter, or its leading emoji. Theme colors can be
// too pale under a letter, so color names map to one strong color per hue, light and dark alike.
const STRONG = { ansi6: "#1b8a7e", ansi3: "#c8653a", ansi4: "#3f74d9", ansi5: "#7461e0", ansi2: "#2f8f55", ansi1: "#c24f84" };
const lettersOn = () => layoutOptions().space_marks === "letter";
// The color a space shows: the swatches in its menu use the same one.
export const markFill = (t, color) => lettersOn() && STRONG[color ?? DEFAULT_COLOR] || colorFill(t, color);
const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const letterMark = (name, fill, size, text) => h_flex().size(size).flex_none().rounded(5).bg(fill)
  .items_center().justify_center().text_size(text).font_bold()
  // White on the strong colors; on a custom color, whichever of white or near-black reads better.
  .text_color(/^#[0-9a-f]{6}$/i.test(fill) && !Object.values(STRONG).includes(fill) && luminance(fill) > 0.18 ? "#1b1b1b" : "#ffffff")
  .child(EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?"));

const colorFill = (t, color) => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)
  ? color : t[color ?? DEFAULT_COLOR] ?? t[DEFAULT_COLOR];

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;

// A space speaks up only when something in it needs you.
function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

function tone(t, status) {
  return t[status] ?? t.unknown;
}

export async function coreMachines() {
  const result = await hc(["machine", "ls", "--json"]);
  return result.code === 0 ? (JSON.parse(result.stdout).machines ?? []).filter(m => !m.temporary) : null;
}

// --- Machine resources (CPU, memory, load) ------------------------------------

const WINDOWS_RESOURCE_SCRIPT = [
  "Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class HerdrRes{[StructLayout(LayoutKind.Sequential)]public struct M{public uint dwLength;public uint dwMemoryLoad;public ulong ullTotalPhys;public ulong ullAvailPhys;public ulong ullTotalPageFile;public ulong ullAvailPageFile;public ulong ullTotalVirtual;public ulong ullAvailVirtual;public ulong ullAvailExtendedVirtual;}[DllImport(\"kernel32.dll\")]public static extern bool GlobalMemoryStatusEx(ref M m);[DllImport(\"kernel32.dll\")]public static extern bool GetSystemTimes(out long idle,out long kernel,out long user);}';",
  "$m = New-Object HerdrRes+M;",
  "$m.dwLength = [System.Runtime.InteropServices.Marshal]::SizeOf($m);",
  "[void][HerdrRes]::GlobalMemoryStatusEx([ref]$m);",
  "$i1=0L;$k1=0L;$u1=0L;$i2=0L;$k2=0L;$u2=0L;",
  "[void][HerdrRes]::GetSystemTimes([ref]$i1,[ref]$k1,[ref]$u1);",
  "Start-Sleep -Milliseconds 250;",
  "[void][HerdrRes]::GetSystemTimes([ref]$i2,[ref]$k2,[ref]$u2);",
  "$dt = ($k2-$k1)+($u2-$u1); $di = $i2-$i1;",
  "$cpu = if ($dt -gt 0) { [math]::Round((1 - $di/$dt)*100) } else { 0 };",
  "[pscustomobject]@{ cpu = [int]$cpu; total = [long]$m.ullTotalPhys; free = [long]$m.ullAvailPhys } | ConvertTo-Json -Compress",
].join(" ");

function parseLinuxStat(text) {
  const line = (text ?? "").split("\n").find(l => l.startsWith("cpu "));
  if (!line) return null;
  const nums = line.trim().split(/\s+/).slice(1).map(Number);
  if (nums.length < 4 || nums.some(n => !Number.isFinite(n))) return null;
  const idle = nums[3] + (nums[4] ?? 0);
  const total = nums.slice(0, 8).reduce((a, b) => a + b, 0);
  return total > 0 ? { idle, total } : null;
}

function parseLinuxMem(text) {
  const info = {};
  for (const line of (text ?? "").split("\n")) {
    const m = /^([A-Za-z_()]+):\s+(\d+)\s+kB/.exec(line);
    if (m) info[m[1]] = Number(m[2]) * 1024;
  }
  const total = info.MemTotal;
  if (!total) return null;
  const available = info.MemAvailable ?? info.MemFree ?? 0;
  return { used: Math.max(0, total - available), total };
}

function parseLoad(text) {
  const m = /^([\d.]+)\s/.exec(text ?? "");
  return m ? Number(m[1]) : null;
}

function cpuFromCounters(prev, next) {
  const total = next.total - prev.total;
  const idle = next.idle - prev.idle;
  if (total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((1 - idle / total) * 100)));
}

async function sampleWindows(machine) {
  const result = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_RESOURCE_SCRIPT], { on: machine, timeout: 15000 });
  if (result.code !== 0) return null;
  const data = JSON.parse(result.stdout.trim());
  const total = Number(data.total);
  const free = Number(data.free);
  if (!Number.isFinite(total) || total <= 0) return null;
  const cpu = Number(data.cpu);
  return {
    cpu: Number.isFinite(cpu) ? Math.max(0, Math.min(100, Math.round(cpu))) : null,
    used: Math.max(0, total - Math.max(0, free)),
    total,
  };
}

const formatGB = bytes => {
  const gb = bytes / 1073741824;
  return gb >= 100 ? gb.toFixed(0) : gb.toFixed(1);
};

function resourceSummary(r) {
  if (!r || (!Number.isFinite(r.cpu) && !(r.total > 0))) return "";
  const parts = [];
  if (Number.isFinite(r.cpu)) parts.push(`CPU ${r.cpu}%`);
  if (r.total > 0) {
    const pct = Math.round((r.used / r.total) * 100);
    parts.push(`${formatGB(r.used)}/${formatGB(r.total)} GB (${pct}%)`);
  }
  if (Number.isFinite(r.load)) parts.push(`load ${r.load.toFixed(2)}`);
  return parts.join(" · ");
}

function resourceDetail(r) {
  if (!r) return "";
  const parts = [];
  if (Number.isFinite(r.cpu)) parts.push(`CPU ${r.cpu}%`);
  if (r.total > 0) {
    const pct = Math.round((r.used / r.total) * 100);
    parts.push(`Memory ${formatGB(r.used)} / ${formatGB(r.total)} GB (${pct}%)`);
  }
  if (Number.isFinite(r.load)) parts.push(`Load average (1m) ${r.load.toFixed(2)}`);
  return parts.join(" · ");
}

// --- Agents merged into the space tree ----------------------------------------

const rank = { blocked: 4, done: 3, working: 2, idle: 1 };
const urgency = status => rank[status] ?? 0;
const pickStatus = (a, b) => urgency(b) > urgency(a) ? b : a;
const AGENT_CHANGED_KEY = "oh-my-herdr-side.agents.changed";
const AGENT_HELPERS_KEY = "oh-my-herdr-side.agents.helpers";
const AGENT_PINS_KEY = "oh-my-herdr-side.agents.pendingPins";
const FOLDED_SPACES_KEY = "oh-my-herdr-side.foldedSpaces";

const clean = s => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

function labelsFor(list) {
  const leads = new Map();
  for (const pane of panes()) {
    if (!pane.terminal) continue;
    const lead = leads.get(pane.tab);
    if (!lead || (!lead.program?.agent && (pane.program?.agent || (!lead.focused && pane.focused)))) leads.set(pane.tab, pane);
  }
  const tabs = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, tab]));
  const counts = new Map();
  for (const a of list) counts.set(a.tab, (counts.get(a.tab) ?? 0) + 1);
  const labels = new Map();
  const seen = new Map();
  for (const a of list) {
    const tab = tabs.get(a.tab);
    const many = counts.get(a.tab) > 1;
    const lead = many ? a : leads.get(a.tab);
    const program = lead?.program?.name;
    const live = clean(lead?.title);
    const path = /^[~/]|^[A-Za-z]:\\/.test((lead?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
    const telling = live && live !== (lead?.terminal ?? lead?.address) && live !== program && !path && !live.includes("@") && live.toLowerCase() !== lead?.program?.key;
    const label = tab ? ((tab.name === program || !tab.named || many) && telling ? live : tab.name) : a.title || a.program?.name || "";
    const detail = /^\d+$/.test(label) ? null : label;
    const key = JSON.stringify([a.space_name, detail]);
    seen.set(key, (seen.get(key) ?? 0) + 1);
    labels.set(a.address, { label, detail, key });
  }
  for (const entry of labels.values()) {
    if (entry.detail === null && seen.get(entry.key) > 1) entry.detail = entry.label;
  }
  return labels;
}

function age(ms) {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

function appIcon(program, size, t) {
  if (!program?.icon) return null;
  return program.tint
    ? svg(program.icon).size(size).flex_none().text_color(t.foreground)
    : image(program.icon).size(size).flex_none();
}

function statusMark(t, status, compact = false) {
  if (status === "blocked") return h_flex().h(18).px(compact ? 4 : 6).flex_none().items_center().justify_center().rounded(5)
    .bg(t.blocked + "26").text_color(t.blocked).text_size(10.5).font_semibold().child(compact ? "!" : "Needs you");
  const slot = h_flex().w(14).flex_none().items_center().justify_center();
  if (status === "working") return slot.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
  const dot = div().size(7).rounded_full();
  if (status === "idle") return slot.child(dot.border(1.5).border_color(t.idle ?? t.dim));
  return status === "done" ? slot.child(dot.bg(t.done)) : slot;
}

// Indicator light for a folded group or a parent row: only the states worth a look.
function rollupLight(t, status) {
  if (!status || status === "idle") return null;
  if (status === "blocked") return statusMark(t, "blocked", true);
  if (status === "working") return statusMark(t, "working", true);
  if (status === "done") return statusMark(t, "done", true);
  return null;
}

function helperChoices() {
  try {
    const value = JSON.parse(localStorage.getItem(AGENT_HELPERS_KEY) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
const saveHelperChoices = choices => localStorage.setItem(AGENT_HELPERS_KEY, JSON.stringify(choices));

export class SpaceList {
  constructor(cx, persist) {
    this.persist = persist;
    this.git = {}; // location key -> { name, branch, ahead, behind, dirty, staged, unstaged, untracked, conflict, repo, linked }, null: not a repo
    this.checked = {}; // location key -> when it was last looked at
    this.unsure = new Set(); // locations git couldn't answer for (a machine away)
    this.pending = new Set(); // locations to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its location key at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    this.machinesLoaded = false;
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    this.resources = new Map();
    this.resourceBusy = new Set();
    this.foldedSpaces = new Set();
    try {
      const stored = JSON.parse(localStorage.getItem(FOLDED_SPACES_KEY) ?? "[]");
      if (Array.isArray(stored)) this.foldedSpaces = new Set(stored.filter(id => typeof id === "string"));
    } catch {}
    this.changed = {};
    try { this.changed = JSON.parse(localStorage.getItem(AGENT_CHANGED_KEY) ?? "{}"); } catch {}
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
    this.pendingPins = new Map();
    this.writingPins = new Set();
    this.restoringPins = new Set();
    this.hoveredAgent = null;
    this.hoveredSpace = null;
    this.lastSpaceClick = null;
    this.openChanges = null;
    this.openChangesNonce = shared(OPEN_CHANGES)?.nonce ?? null;
    this.gitActionNonce = shared(GIT_ACTION)?.nonce ?? null;
    this.gitBusy = new Map();
    this.gitRefreshTick = shared(GIT_TICK) ?? null;
    this.workspaces = new Map();
    this.workspacePending = new Set();
    this.workspaceBusy = new Set();
    this.workspaceRefreshing = false;
    this.foldedFolders = new Set();
    try {
      const stored = JSON.parse(localStorage.getItem(FOLDED_WORKSPACE_KEY) ?? "[]");
      if (Array.isArray(stored)) this.foldedFolders = new Set(stored.filter(id => typeof id === "string"));
    } catch {}
    if (checking()) return;
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => { if (window()?.visible) this.refreshMachines(cx); });
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, cx => { if (window()?.visible) this.checkNew(cx); });
    cx.timer.every(2000, cx => this.refreshResources(cx));
    this.refreshResources(cx);
  }

  resourceMachines() {
    const names = new Set();
    for (const m of machines()) if (m.name && m.layout !== "unavailable") names.add(m.name);
    for (const s of spaces()) if (s.machine) names.add(s.machine);
    // Machine headers only show once a remote machine is known.
    if (!names.size) return [];
    return [null, ...names];
  }

  refreshResources(cx) {
    if (!window()?.visible) return;
    const now = Date.now();
    for (const machine of this.resourceMachines()) {
      const key = machine ?? "";
      if (this.resourceBusy.has(key)) continue;
      const state = this.resources.get(key);
      const interval = state?.kind === "windows" ? 10000 : 4000;
      if (state && now - state.at < interval) continue;
      this.resourceBusy.add(key);
      cx.spawn(async cx => {
        try {
          const result = await this.sampleResource(machine, state, cx);
          this.resources.set(key, result ? { ...result, at: Date.now() } : { ...(state ?? {}), at: Date.now() });
          if (result) cx.notify();
        } finally {
          this.resourceBusy.delete(key);
        }
      });
    }
  }

  async sampleResource(machine, previous, cx) {
    if (machine === null && window()?.platform === "windows") {
      try {
        const result = await sampleWindows(null);
        return result ? { kind: "windows", ...result } : null;
      } catch { return null; }
    }
    // Linux and other procfs systems, local or on another machine.
    try {
      const [statText, memText] = await Promise.all([
        readTextFile("/proc/stat", { on: machine }),
        readTextFile("/proc/meminfo", { on: machine }),
      ]);
      if (statText && memText) {
        const stat = parseLinuxStat(statText);
        const mem = parseLinuxMem(memText);
        if (stat && mem) {
          let cpu = previous?.counters ? cpuFromCounters(previous.counters, stat) : null;
          let counters = stat;
          if (cpu === null) {
            // One short second sample so the first CPU number is real.
            await new Promise(resolve => cx.timer.after(300, () => resolve()));
            const again = await readTextFile("/proc/stat", { on: machine });
            const second = parseLinuxStat(again ?? "");
            if (second) {
              cpu = cpuFromCounters(stat, second);
              counters = second;
            }
          }
          const loadText = await readTextFile("/proc/loadavg", { on: machine }).catch(() => null);
          return { kind: "linux", cpu, used: mem.used, total: mem.total, load: parseLoad(loadText), counters };
        }
      }
    } catch {}
    // Fallback for Windows (remote, or local when the platform is not reported).
    try {
      const result = await sampleWindows(machine);
      return result ? { kind: "windows", ...result } : null;
    } catch { return null; }
  }

  // --- Agents in the tree ------------------------------------------------------

  saveFoldedSpaces() {
    if (this.persist) localStorage.setItem(FOLDED_SPACES_KEY, JSON.stringify([...this.foldedSpaces]));
  }

  toggleSpaceFold(id, cx) {
    this.foldedSpaces.has(id) ? this.foldedSpaces.delete(id) : this.foldedSpaces.add(id);
    this.saveFoldedSpaces();
    cx.notify();
  }

  restorePins(all) {
    const stored = localStorage.getItem(AGENT_PINS_KEY);
    if (!stored) return;
    let pins;
    try { pins = JSON.parse(stored); } catch { return; }
    if (!Array.isArray(pins) || !pins.length) return;
    const live = new Map(all.filter(terminal => terminal.state === "live").map(terminal => [terminal.address, terminal]));
    const pending = pins.filter(address => {
      if (typeof address !== "string" || !address) return false;
      const terminal = live.get(address);
      if (!terminal || terminal.labels?.["herdr.pinned"]) {
        this.restoringPins.delete(address);
        return !terminal;
      }
      if (!this.restoringPins.has(address)) {
        this.restoringPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length !== pins.length) localStorage.setItem(AGENT_PINS_KEY, JSON.stringify(pending));
  }

  togglePin(agent, cx) {
    const request = this.pendingPins.get(agent.address);
    this.writePin(agent.address, !(request?.visible ? request.pinned : agent.pinned), cx);
  }

  writePin(address, pinned, cx) {
    const request = { pinned, accepted: false, visible: true };
    this.pendingPins.set(address, request);
    this.hoveredAgent = null;
    cx.notify();
    cx.timer.after(4000, cx => {
      if (this.pendingPins.get(address) !== request) return;
      request.visible = false;
      if (request.accepted) this.pendingPins.delete(address);
      cx.notify();
    });
    if (this.writingPins.has(address)) return;
    this.writingPins.add(address);
    cx.spawn(async cx => {
      try {
        for (let next = this.pendingPins.get(address); next; next = this.pendingPins.get(address)) {
          let accepted = false;
          try {
            const result = await hc(["label", address, `herdr.pinned=${next.pinned ? "1" : ""}`]);
            accepted = result.code === 0;
          } catch {}
          if (this.pendingPins.get(address) !== next) continue;
          if (accepted && next.visible) next.accepted = true;
          else this.pendingPins.delete(address);
          cx.notify();
          break;
        }
      } finally {
        this.writingPins.delete(address);
      }
    });
  }

  trackAgents(list, now) {
    let dirty = false;
    for (const a of list) {
      const status = a.status === "done" ? "idle" : a.status;
      const previous = this.changed[a.address];
      if ((previous?.s ?? previous?.status) === status) continue;
      this.changed[a.address] = { s: status, at: previous ? now : a.since ?? now };
      dirty = true;
    }
    if (!dirty) return;
    const addresses = new Set(list.map(a => a.address));
    for (const [address, entry] of Object.entries(this.changed)) {
      if (!addresses.has(address) && now - entry.at > 30 * 86400000) delete this.changed[address];
    }
    if (this.persist) {
      const choices = helperChoices();
      const stale = Object.keys(choices).filter(a => !addresses.has(a) && !(a in this.changed));
      if (stale.length) { for (const a of stale) delete choices[a]; saveHelperChoices(choices); }
      localStorage.setItem(AGENT_CHANGED_KEY, JSON.stringify(this.changed));
    }
  }

  workspaceGroups(visible, ws, ps) {
    const groups = ws.folders.map(f => ({ key: f.key, name: f.name, path: f.path, items: [], light: null, synthetic: false }));
    const other = { key: "other", name: "Other", path: "", items: [], light: null, synthetic: true };
    for (const item of visible) {
      const cwd = agentCwd(item.agent, ps);
      let best = -1, bestLen = -1;
      if (cwd) {
        for (let i = 0; i < groups.length; i++) {
          const len = matchFolder(cwd, groups[i].path);
          if (len > bestLen) { bestLen = len; best = i; }
        }
      }
      if (best >= 0) groups[best].items.push(item);
      else other.items.push(item);
    }
    for (const g of groups) g.light = g.items.reduce((top, item) => pickStatus(top, item.state), null);
    if (other.items.length) {
      other.light = other.items.reduce((top, item) => pickStatus(top, item.state), null);
      groups.push(other);
    }
    return groups;
  }

  buildAgentContext() {
    const all = terminals();
    if (this.persist) this.restorePins(all);
    const sp = spaces(), ps = panes();
    const list = agents().map(agent => {
      const request = this.pendingPins.get(agent.address);
      if (!request?.visible) return agent;
      if (request.accepted && agent.pinned === request.pinned) {
        this.pendingPins.delete(agent.address);
        return agent;
      }
      return { ...agent, pinned: request.pinned };
    });
    const listed = new Map(list.map(a => [a.address, a.status]));
    const families = new Map();
    for (const k of all) {
      if (!k.parent || k.state !== "live") continue;
      if (!families.has(k.parent)) families.set(k.parent, []);
      families.get(k.parent).push(k);
    }
    const tree = (parent, lead = []) => {
      const members = families.get(parent) ?? [];
      return members.flatMap((k, i) => {
        const last = i === members.length - 1;
        const status = listed.get(k.address) ?? (k.status === "error" ? "blocked" : k.status === "done" ? "idle" : k.status);
        return [{ terminal: k, status, lines: [...lead, last ? "└" : "├"] }, ...tree(k.address, [...lead, last ? "" : "│"])];
      });
    };
    const helpers = new Map(list.map(a => [a.address, tree(a.address)]));
    const nested = new Set([...helpers.values()].flatMap(ks => ks.map(k => k.terminal.address)));
    const statusOf = a => [a.status, ...helpers.get(a.address).map(k => k.status)]
      .reduce((top, next) => pickStatus(top, next), null);
    const now = Date.now();
    this.trackAgents(list, now);
    const spaceById = new Map(sp.map(s => [s.id, s]));
    const machineOf = a => spaceById.get(a.space)?.machine ?? (a.address.includes("/") ? a.address.split("/")[0] : null);
    const items = list.filter(a => !nested.has(a.address) || a.pinned)
      .map(a => ({ agent: a, state: statusOf(a), kids: helpers.get(a.address) ?? [] }));
    const bySpace = new Map();
    const machineStatus = new Map();
    for (const item of items) {
      const a = item.agent;
      let entry = bySpace.get(a.space);
      if (!entry) { entry = { all: [], visible: [], light: null, groups: null }; bySpace.set(a.space, entry); }
      entry.all.push(item);
      if (!a.pinned) entry.visible.push(item);
      entry.light = pickStatus(entry.light, item.state);
      const m = machineOf(a);
      machineStatus.set(m, pickStatus(machineStatus.get(m) ?? null, item.state));
    }
    const { locations } = spaceLocations(sp, ps);
    const workspaceBySpace = new Map();
    for (let i = 0; i < sp.length; i++) {
      const ws = this.workspaces.get(locations[i].key);
      if (ws?.kind !== "multi" || !ws.folders?.length) continue;
      const entry = bySpace.get(sp[i].id);
      const groups = this.workspaceGroups(entry?.visible ?? [], ws, ps);
      workspaceBySpace.set(sp[i].id, { ws, groups });
      if (entry) {
        entry.groups = groups;
        entry.visible = groups.flatMap(g => g.items);
      }
    }
    const pinned = items.filter(i => i.agent.pinned).sort((a, b) =>
      urgency(b.state) - urgency(a.state)
      || (this.changed[b.agent.address]?.at ?? 0) - (this.changed[a.agent.address]?.at ?? 0)
      || b.agent.seq - a.agent.seq);
    const order = pinned.map(i => i.agent.address);
    for (const s of sp) {
      const entry = bySpace.get(s.id);
      if (entry) for (const item of entry.visible) order.push(item.agent.address);
    }
    setAgentOrder(order);
    return {
      titles: labelsFor(list),
      listed,
      helpers,
      bySpace,
      workspaceBySpace,
      machineStatus,
      pinned,
      now,
      shown: focused()?.agent,
      choices: helperChoices(),
    };
  }

  agentRow(t, item, ctx, pinned = false, depth = 0) {
    const { agent: a, kids } = item;
    const info = ctx.titles.get(a.address) ?? { label: a.title || a.program?.name || "", detail: null };
    const { label, detail } = info;
    const changedAt = this.changed[a.address]?.at ?? a.since ?? ctx.now;
    const duration = age(ctx.now - changedAt);
    const pic = appIcon(a.program, 15, t);
    const forced = kids.some(k => k.status === "blocked");
    const folded = (ctx.choices[a.address] ?? layoutOptions().helpers === "folded") && !forced;
    const toggle = (_e, cx) => {
      cx.stop_propagation();
      saveHelperChoices({ ...helperChoices(), [a.address]: !folded });
      cx.notify();
    };
    const title = pinned ? (a.space_name || label) : (detail ?? (/^\d+$/.test(label) ? a.program?.name || label : label));
    const helperStatus = kids.reduce((top, kid) => urgency(kid.status) > urgency(top) ? kid.status : top, null);
    const row = h_flex().id(`tree-agent-${a.address}`).h(30).pl(pinned ? 8 : 30 + depth * 18).pr(8).gap(7).rounded(7).flex_none().items_center()
      .when(a.focused, el => el.bg(t.selected))
      .hover(s => s.bg(t.hover)).cursor_pointer()
      .tooltip([a.space_name, detail].filter(Boolean).join(" · "))
      .on_hover((over, cx) => {
        if (over) this.hoveredAgent = a.address;
        else if (this.hoveredAgent === a.address) this.hoveredAgent = null;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane: a.pane }))
      .when(Boolean(pic), el => el.child(div().id(`tree-agent-icon-${a.address}`).flex_none().child(pic)
        .when(kids.length > 0 && !forced, icon => icon.on_click(toggle))))
      .child(h_flex().flex_1().min_w(0).items_center().gap(5)
        .child(div().min_w(0).max_w(pinned && detail ? 112 : 200).truncate().text_color(a.status === "idle" && !a.focused ? t.muted : t.foreground).child(title))
        .when(pinned && Boolean(detail), el => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${detail}`))))
      .when(kids.length > 0, el => el.child(h_flex().id(`tree-helper-fold-${a.address}`).gap(2).flex_none().items_center()
        .text_size(11.5).text_color(folded ? t[helperStatus] ?? t.dim : t.dim)
        .when(!forced, btn => btn.h(18).px(3).rounded(4).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(toggle).tooltip(folded ? "Show helpers" : "Hide helpers"))
        .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11))
        .when(folded, btn => btn.child(String(kids.length)))))
      .when(this.hoveredAgent === a.address, el => el.child(
        div().id(`tree-pin-${a.address}`).p(2).rounded(4).flex_none().text_color(t.dim).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .tooltip(a.pinned ? "Unpin" : "Pin to the top")
          .on_click((_e, cx) => {
            cx.stop_propagation();
            this.togglePin(a, cx);
          })
          .child(svg(`mods/workspace-chrome/${a.pinned ? "pin-off" : "pin"}.svg`).size(13))))
      .when(this.hoveredAgent !== a.address, el => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(duration)))
      .child(statusMark(t, a.status, false));
    return [row, ...(folded ? [] : kids.map(k => this.helperRow(t, a.address, k, ctx, pinned, depth)))];
  }

  helperRow(t, parent, { terminal: k, status, lines }, ctx, pinned = false, depth = 0) {
    const pic = appIcon(k.program, 14, t);
    return h_flex().id(`tree-helper-${parent}-${k.address}`).h(26).pl(pinned ? 24 : 46 + depth * 18).pr(8).rounded(7).flex_none().items_center()
      .when(k.address === ctx.shown, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer()
      .on_click(() => run(ctx.listed.has(k.address) ? "pane.focus" : "terminal.peek", { terminal: k.address }))
      .children(lines.map(line => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(line), el => el.border_l(1.5).border_color(t.input))
        .when(line === "└" || line === "├", el => el.border_b(1.5).rounded_bl(6))))
      .when(Boolean(pic), el => el.child(div().mr(8).child(pic)))
      .child(div().flex_1().min_w(0).truncate().text_color(k.address === ctx.shown ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
      .child(statusMark(t, status, false));
  }

  pinnedItems(t, ctx) {
    if (!ctx.pinned.length) return [];
    const folded = this.foldedSpaces.has("pinned");
    const light = rollupLight(t, ctx.pinned.reduce((top, item) => pickStatus(top, item.state), null));
    const head = h_flex().id("tree-pinned").h(26).flex_none().px(8).gap(7).items_center().rounded(7)
      .text_size(11).text_color(t.dim).hover(s => s.bg(t.hover)).cursor_pointer()
      .tooltip(folded ? "Show pinned agents" : "Hide pinned agents")
      .on_click((_e, cx) => this.toggleSpaceFold("pinned", cx))
      .child(h_flex().w(15).flex_none().items_center().justify_center()
        .child(svg("mods/workspace-chrome/pin.svg").size(13).text_color(t.dim)))
      .child(div().font_medium().truncate().text_color(t.muted).child("Pinned"))
      .child(div().flex_1())
      .when(Boolean(light), el => el.child(light))
      .child(div().flex_none().text_color(t.dim).child(String(ctx.pinned.length)))
      .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).text_color(t.dim));
    if (folded) return [head];
    return [head, ...ctx.pinned.flatMap(item => this.agentRow(t, item, ctx, true))];
  }

  workspaceFolderRows(t, space, group, ctx) {
    const foldKey = `${space.id}::${group.key}`;
    const folded = this.foldedFolders.has(foldKey);
    const light = rollupLight(t, group.light);
    const g = group.path ? this.git[JSON.stringify([space.machine ?? null, group.path])] ?? null : null;
    const busy = group.path ? this.gitBusy.get(gitBusyKey(space.id, group.path)) ?? null : null;
    const gitId = `${space.id}-${group.key}`;
    const head = h_flex().id(`tree-folder-${space.id}-${group.key}`).h(26).flex_none().pl(22).pr(8).gap(6).rounded(7).items_center()
      .text_size(11.5).text_color(t.muted)
      .when(group.items.length > 0, el => el.hover(s => s.bg(t.hover)).cursor_pointer())
      .tooltip(group.path ? `${group.name} \u00b7 ${group.path}${busy ? ` \u00b7 ${busy.label}` : ""}` : `${group.name}${busy ? ` \u00b7 ${busy.label}` : ""}`)
      .when(group.items.length > 0, el => el.on_click((_e, cx) => this.toggleFolderFold(space.id, group, cx)))
      .when(!group.synthetic && Boolean(group.path), el => el.on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.folderMenu(space, group);
      }))
      .child(svg("mods/workspace-chrome/folder.svg").size(13).flex_none().text_color(group.synthetic ? t.dim : t.ansi3))
      .child(div().flex_initial().min_w(SIDE_MIN).truncate().child(group.name))
      .when(g, el => el.child(this.gitTail(g, false, group.name, t, gitId, () => requestOpenChanges(space.id, group.path), busy)))
      .when(!g, el => el.child(div().flex_1()))
      .when(Boolean(light), el => el.child(h_flex().flex_none().w(14).items_center().justify_center().child(light)))
      .when(!group.synthetic, el => el.child(h_flex().id(`tree-folder-new-${space.id}-${group.key}`).size(18).flex_none()
        .items_center().justify_center().rounded(4).text_color(t.dim)
        .hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .tooltip("New tab or agent in this folder")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_mouse_up("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "oh-my-herdr-side", kind: "popup", width: 250, height: 512,
            props: { newMenu: true, space: space.id, folder: group.path } });
        })
        .child(svg("mods/workspace-chrome/plus.svg").size(12))))
      .when(group.items.length > 0, el => el.child(h_flex().id(`tree-folder-fold-${space.id}-${group.key}`).flex_none().gap(2).items_center()
        .when(folded, btn => btn.child(div().text_size(10.5).text_color(t.dim).child(String(group.items.length))))
        .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).text_color(t.dim))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_mouse_up("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); this.toggleFolderFold(space.id, group, cx); })
        .tooltip(folded ? "Show agents" : "Hide agents")));
    if (folded) return [head];
    return [head, ...group.items.flatMap(item => this.agentRow(t, item, ctx, false, 1))];
  }

  folderMenu(space, group) {
    const g = group.path ? this.git[JSON.stringify([space.machine ?? null, group.path])] : null;
    openOverlay({ mod: "oh-my-herdr-side", kind: "popup", width: 232, height: g ? 520 : 110,
      props: { menu: "folder", space: space.id, folder: group.path } });
  }

  toggleFolderFold(spaceId, group, cx) {
    const key = `${spaceId}::${group.key}`;
    if (this.foldedFolders.has(key)) this.foldedFolders.delete(key);
    else this.foldedFolders.add(key);
    this.saveFoldedFolders();
    cx.notify();
  }

  saveFoldedFolders() {
    if (this.persist) localStorage.setItem(FOLDED_WORKSPACE_KEY, JSON.stringify([...this.foldedFolders]));
  }

  save(key, value) {
    if (this.persist) localStorage.setItem(key, JSON.stringify(value));
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces(), ms = machines(), ps = panes();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const tick = shared(GIT_TICK);
    if (tick && tick !== this.gitRefreshTick) {
      this.gitRefreshTick = tick;
      const keys = Object.keys(this.git);
      if (keys.length) {
        let target = null;
        if (typeof tick === "string") {
          try { target = JSON.parse(tick); } catch {}
        }
        let hit = null;
        if (target?.cwd) {
          const on = target.on ?? null;
          const key = JSON.stringify([on, target.cwd]);
          const gitDir = JSON.stringify([on, target.cwd.replace(/[\\/]+$/, "") + "/.git"]);
          hit = keys.filter(k => k === key || this.git[k]?.repo === key || this.git[k]?.repo === gitDir);
        }
        this.refreshGit(hit?.length ? hit : keys, cx);
      }
    }
    this.handleOpenChanges();
    this.handleGitAction(cx, sp, ps);
    const wsDue = this.workspaceDue(now, sp, ps);
    if (wsDue.size) this.refreshWorkspaces(wsDue, cx);
    const due = this.due(now, sp, ps, ms);
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now, ms)) cx.notify();
  }

  workspaceDue(now, sp, ps) {
    const { locations } = spaceLocations(sp, ps);
    const keys = new Set(locations.map(l => l.key));
    for (const k of [...this.workspaces.keys()]) if (!keys.has(k)) this.workspaces.delete(k);
    const due = new Set();
    for (const loc of locations) {
      if (!loc.cwd) continue;
      const known = this.workspaces.get(loc.key);
      if (!known || now - known.at > FALLBACK) due.add(loc.key);
    }
    return due;
  }

  refreshWorkspaces(keys, cx) {
    for (const k of keys) this.workspacePending.add(k);
    if (this.workspaceRefreshing) return;
    this.workspaceRefreshing = true;
    cx.spawn(async cx => {
      while (this.workspacePending.size) {
        const batch = [...this.workspacePending];
        this.workspacePending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(3, batch.length) }, async () => {
          while (next < batch.length) await this.checkWorkspace(batch[next++]);
        }));
      }
      this.workspaceRefreshing = false;
      cx.notify();
    });
  }

  async checkWorkspace(key) {
    if (this.workspaceBusy.has(key)) return;
    const [on, cwd] = JSON.parse(key);
    if (!cwd) return;
    this.workspaceBusy.add(key);
    try {
      this.workspaces.set(key, await detectWorkspace(cwd, on));
    } catch {
      this.workspaces.set(key, { kind: null, file: null, filePath: null, folders: [], at: Date.now() });
    } finally {
      this.workspaceBusy.delete(key);
    }
  }

  // A sidebar click asks the persistent copy to switch space, wait for the tab
  // row to restore its own panel choice, then show Changes for that space.
  handleOpenChanges() {
    const req = shared(OPEN_CHANGES);
    if (req?.nonce && req.nonce !== this.openChangesNonce) {
      this.openChangesNonce = req.nonce;
      this.openChanges = { space: req.space, start: Date.now(), selected: false, waitedAt: 0 };
    }
    const pending = this.openChanges;
    if (!pending) return;
    const target = spaces().find(s => s.id === pending.space);
    if (!target || Date.now() - pending.start > 2500) { this.openChanges = null; return; }
    if (!target.active) {
      if (!pending.selected) {
        pending.selected = true;
        run("space.select", { id: pending.space });
      }
      return;
    }
    if (!pending.waitedAt) { pending.waitedAt = Date.now(); return; }
    if (Date.now() - pending.waitedAt < 60) return;
    run("layout.select", { stack: "panel-body", child: "changes" });
    run("layout.show", { id: "panel" });
    this.openChanges = null;
  }

  // Menus and confirm dialogs ask the persistent copy to run Git, so the action,
  // its toast, and the refresh survive the overlay closing immediately.
  handleGitAction(cx, sp, ps) {
    const req = shared(GIT_ACTION);
    if (!req?.nonce || req.nonce === this.gitActionNonce) return;
    this.gitActionNonce = req.nonce;
    if (!req.at || Date.now() - req.at > 10000) return;
    const space = sp.find(s => s.id === req.space);
    const cwd = req.folder ?? (space && place(space, ps));
    if (!space || !cwd) return;
    const key = gitBusyKey(space.id, req.folder ?? null);
    this.gitBusy.set(key, { label: gitActionLabel(req), nonce: req.nonce });
    cx.notify();
    cx.spawn(async cx => {
      try {
        if (req.branch && req.create) await createBranch(space, cwd, req.branch);
        else if (req.branch) await checkoutBranch(space, cwd, req.branch);
        else if (req.action) await runGitAction(space, cwd, req.action);
      } catch {} finally {
        if (this.gitBusy.get(key)?.nonce === req.nonce) {
          this.gitBusy.delete(key);
          cx.notify();
        }
      }
    });
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps, ms) {
    // Moved there: what it knew of that place may be old.
    const { spaceByTab, locations } = spaceLocations(sp, ps);
    const at = Object.fromEntries(sp.map((s, i) => [s.id, locations[i].key]));
    const placeByKey = new Map();
    for (const loc of locations) if (loc.cwd) placeByKey.set(loc.key, loc.machine);
    for (const loc of locations) {
      if (!loc.cwd) continue;
      const ws = this.workspaces.get(loc.key);
      if (ws?.kind !== "multi") continue;
      for (const folder of ws.folders ?? []) {
        if (!folder.path) continue;
        const folderKey = JSON.stringify([loc.machine, folder.path]);
        if (!placeByKey.has(folderKey)) placeByKey.set(folderKey, loc.machine);
      }
    }
    const keys = new Set(placeByKey.keys());
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const busy = {};
    for (const p of ps) {
      const space = spaceByTab.get(p.tab);
      if (!p.terminal || !space) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[space], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    const returned = new Set();
    for (const m of ms) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) returned.add(m.name);
      this.ready[m.name] = ready;
    }
    const active = window()?.active;
    for (const [key, machine] of placeByKey) {
      if (returned.has(machine)) due.add(key);
      if (active && (this.git[key] || this.unsure.has(key)) && !this.folded.has(machine)
        && now - (this.checked[key] ?? 0) > FALLBACK) due.add(key);
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try {
        const known = await coreMachines();
        if (known) {
          this.machines = known;
          this.machinesLoaded = true;
          // Another version may have re-paired the machine while this store was inactive.
          let repaired = false;
          for (const machine of known) {
            if (machine.state !== "connected" || !Object.hasOwn(this.reconnecting, machine.name)) continue;
            if (this.reconnecting[machine.name].busy) continue;
            delete this.reconnecting[machine.name];
            repaired = true;
          }
          if (repaired) this.save("machines.reconnecting", this.reconnecting);
        }
      } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    this.save("machines.reconnecting", this.reconnecting);
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          this.save("machines.reconnecting", this.reconnecting);
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        this.save("machines.folded", [...this.folded]);
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      this.save("machines.reconnecting", this.reconnecting);
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, uncommitted counts, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const status = await exec("git", STATUS_ARGS, { cwd, on });
      let branch, ahead, behind, counts;
      if (status.code === 0) {
        const parsed = parseStatusV2(status.stdout);
        branch = parsed.branch || "(detached)";
        ahead = parsed.ahead;
        behind = parsed.behind;
        counts = { dirty: parsed.changed, staged: parsed.staged, unstaged: parsed.unstaged, untracked: parsed.untracked, conflict: parsed.conflict };
      } else {
        // Older Git or a transient status failure: keep the ref-only answer and retry later.
        this.unsure.add(key);
        const [b, c] = await both(
          exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
          exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
        );
        branch = b.code === 0 ? b.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)";
        [ahead, behind] = c.code === 0 ? c.stdout.trim().split(/\s+/).map(Number) : [0, 0];
        counts = { dirty: 0, staged: 0, unstaged: 0, untracked: 0, conflict: 0 };
      }
      const name = repoName(repo);
      const info = { name, branch, ahead, behind, ...counts, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    const cwd = place(w, panes());
    const key = JSON.stringify([w.machine ?? null, cwd]);
    const g = this.git[key];
    let worktreeFolder = null;
    if (!g) {
      const ws = this.workspaces.get(key);
      if (ws?.kind === "multi") {
        for (const folder of ws.folders ?? []) {
          if (!folder.path) continue;
          if (this.git[JSON.stringify([w.machine ?? null, folder.path])]) { worktreeFolder = folder.path; break; }
        }
      }
    }
    openOverlay({ mod: "oh-my-herdr-side", kind: "popup", width: 232, height: g ? 520 : 260,
      props: { menu: "space", space: w.id, ...(worktreeFolder ? { worktreeFolder } : {}) } });
  }

  orderingDue(now, ms) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => ms.some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered(sp, ms) {
    const { locations } = spaceLocations(sp, panes());
    const now = Date.now();
    const list = sp.map((w, i) => {
      const key = locations[i].key;
      if (!this.shown.has(w.id) && (key in this.git || now - (this.born[w.id] ??= now) > 1500))
        this.shown.add(w.id);
      return { w, i, g: this.git[key] ?? null, key };
    });
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const worktrees = new Map();
    for (const r of list) {
      if (!nested(r)) continue;
      if (!worktrees.has(r.g.repo)) worktrees.set(r.g.repo, []);
      worktrees.get(r.g.repo).push({ ...r, tree: true });
    }
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: false });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      for (const k of worktrees.get(r.g.repo) ?? []) out.push(k);
    }
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = JSON.stringify([order, target, ms]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(now, ms)) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter(r => this.shown.has(r.w.id));
  }

  // The rows: Pinned, then a header per machine once one isn't this computer,
  // then each space and the agents under it.
  grouped(t, collapsed, sp, ms, colors) {
    const rows = this.ordered(sp, ms);
    const fromIndex = this.pressed === null ? -1 : sp.findIndex(s => s.id === this.pressed);
    const ctx = collapsed ? null : this.buildAgentContext();
    if (ctx) {
      const ids = new Set(sp.map(s => s.id));
      let dirty = false;
      for (const id of [...this.foldedSpaces]) {
        if (id === "pinned") { if (!ctx.pinned.length) { this.foldedSpaces.delete(id); dirty = true; } continue; }
        if (!ids.has(id)) { this.foldedSpaces.delete(id); dirty = true; }
      }
      if (dirty) this.saveFoldedSpaces();
    }
    const draw = r => {
      const fill = markFill(t, colors[r.w.id]);
      return collapsed ? this.compact(r, t, fill) : this.row(r, t, fill, fromIndex, sp, ctx);
    };
    const childrenFor = r => {
      if (collapsed || this.foldedSpaces.has(r.w.id)) return [];
      const workspace = ctx.workspaceBySpace.get(r.w.id);
      if (workspace) return workspace.groups.flatMap(group => this.workspaceFolderRows(t, r.w, group, ctx));
      const entry = ctx.bySpace.get(r.w.id);
      if (!entry || !entry.visible.length) return [];
      return entry.visible.flatMap(item => this.agentRow(t, item, ctx, false));
    };
    // Where the active space's row lands among the children this returns: the list scrolls by its direct
    // children, and pinned rows, machine headers, login notes and loading rows count too.
    this.activeAt = -1;
    const out = [];
    if (ctx) out.push(...this.pinnedItems(t, ctx));
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = ms.find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || sp.some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (loading(null) && !rows.length) return out.length ? [...out, loadingRow(null)] : [loadingRow(null)];
      for (const r of rows) {
        if (r.w.active) this.activeAt = out.length;
        out.push(draw(r));
        out.push(...childrenFor(r));
      }
      return out;
    }
    const machineNames = [null, ...remote];
    for (const m of machineNames) {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const res = this.resources.get(m ?? "");
      const summary = resourceSummary(res);
      const light = collapsed ? null : rollupLight(t, ctx?.machineStatus.get(m) ?? null);
      const headTop = h_flex().h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.justify_center())
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .when(Boolean(light), el => el.child(light))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const head = v_flex().id(`machine-${m ?? "local"}`).flex_none()
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).items_center().rounded(6))
        .when(!collapsed, el => el.rounded(7))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer")
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          this.save("machines.folded", [...this.folded]);
          cx.notify();
        })
        .child(headTop)
        .when(!collapsed && Boolean(summary), el => el.child(h_flex().id(`machine-res-${m ?? "local"}`).pl(28).pr(8).pb(5).flex_none()
          .text_size(10).line_height("13px").text_color(t.dim).tooltip(resourceDetail(res))
          .child(div().min_w(0).truncate().child(summary))));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      let items;
      if (!collapsed && rebuilt) {
        items = [cell(head)];
      } else if (folded) {
        items = [cell(head), ...guidance];
      } else if (mine.length) {
        const mineItems = [];
        let activeRel = -1;
        for (const r of mine) {
          if (r.w.active) activeRel = mineItems.length;
          mineItems.push(draw(r));
          mineItems.push(...childrenFor(r));
        }
        items = [cell(head), ...guidance, ...mineItems];
        if (activeRel >= 0) this.activeAt = out.length + 1 + guidance.length + activeRel;
      } else {
        items = [cell(head), ...guidance, loading(m) ? loadingRow(m) : cell(empty)];
      }
      out.push(...items);
    }
    return out;
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go while clean: nearly every space is on one. Dirty spaces show
  // an amber \u00b1N badge (or red !N for conflicts) that opens Changes. When the row is
  // full, it and the name both start from their text's width and give way in proportion.
  gitTail(g, tree, name, t, id, openChanges = null, busy = null) {
    const raw = g.branch ?? "detached";
    const fullName = name.toLowerCase();
    const emoji = EMOJI.exec(name)?.[0];
    const label = emoji ? name.slice(emoji.length).trim().toLowerCase() : fullName;
    const same = (a) => {
      const text = a.toLowerCase();
      return text === fullName || text === label;
    };
    const dirty = g.dirty ?? 0;
    const conflict = g.conflict ?? 0;
    const branch = same(raw) || ((raw === "master" || raw === "main") && !dirty) ? "" : raw;
    const repo = tree || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    const parts = [];
    if (g.staged) parts.push(`${g.staged} staged`);
    if (g.unstaged) parts.push(`${g.unstaged} unstaged`);
    if (g.untracked) parts.push(`${g.untracked} untracked`);
    if (conflict) parts.push(`${conflict} conflicted`);
    const detail = [raw, ...parts, "Click to open Changes"].join(" \u00b7 ");
    return h_flex()
      .flex_auto()
      .min_w(where || dirty ? SIDE_MIN : 0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .when(Boolean(busy), (el) => el.child(h_flex().flex_none().items_center().gap(4).tooltip(busy.label)
        .child(svg("mods/workspace-chrome/spinner.svg").size(11).text_color(t.accent).spin(900))
        .child(div().max_w(120).truncate().text_color(t.muted).child(busy.label))))
      .when(!busy && Boolean(where), (el) => el.child(div().min_w(0).max_w(110).truncate().tooltip(where).child(where)))
      .when(!busy && dirty > 0, (el) => el.child(div().id(`space-git-${id}`).flex_none().font_medium()
        .text_color(conflict > 0 ? t.blocked : t.working).cursor_pointer().tooltip(detail)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_mouse_up("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); if (openChanges) openChanges(); else requestOpenChanges(id); })
        .child(conflict > 0 ? `!${conflict}` : `\u00b1${dirty}`)))
      .when(!busy && g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)))
      .when(!busy && g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)));
  }

  row({ w, i, g, tree, key }, t, fill, fromIndex, sp, ctx) {
    const on = w.active;
    const emoji = EMOJI.exec(w.name)?.[0];
    const letters = lettersOn();
    const entry = ctx?.bySpace.get(w.id);
    const visible = entry?.visible ?? [];
    const workspace = ctx?.workspaceBySpace.get(w.id);
    const ws = this.workspaces.get(key);
    const spaceFolded = this.foldedSpaces.has(w.id);
    const light = rollupLight(t, entry?.light);
    const busy = this.gitBusy.get(gitBusyKey(w.id, null)) ?? null;
    const childCount = visible.length > 0 ? visible.length : (workspace?.groups.length ?? 0);
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(tree ? 28 : 30)
      .flex_none()
      .justify_center()
      .rounded(7)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_hover((over, cx) => {
        if (over) {
          if (this.hoveredSpace !== w.id) { this.hoveredSpace = w.id; cx.notify(); }
        } else if (this.hoveredSpace === w.id) {
          this.hoveredSpace = null;
          cx.notify();
        }
      })
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        if (this.pressed === null) return;
        const source = sp.find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
          this.lastSpaceClick = null;
        } else if (from === w.id) {
          if (e.click_count >= 2) {
            const prior = this.lastSpaceClick;
            if (prior?.id === w.id && prior.toggled) {
              if (prior.folded) this.foldedSpaces.add(w.id);
              else this.foldedSpaces.delete(w.id);
              this.saveFoldedSpaces();
            }
            this.lastSpaceClick = null;
            run("space.select", { id: w.id });
          } else if (childCount > 0) {
            const folded = this.foldedSpaces.has(w.id);
            this.toggleSpaceFold(w.id, cx);
            this.lastSpaceClick = { id: w.id, toggled: true, folded };
          } else {
            this.lastSpaceClick = null;
            run("space.select", { id: w.id });
          }
        }
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .tooltip(childCount > 0 ? "Click to fold/unfold \u00b7 Double-click to switch space" : "Switch to space")
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree && letters, el => el.child(letterMark(w.name, fill, 18, 10.5)))
          .when(!tree && !letters, el => el.child(h_flex().w(15).flex_none().items_center().justify_center()
            .child(emoji ? div().text_size(13).child(emoji) : div().size(9).rounded(3).bg(fill))))
          .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_color(on ? t.foreground : t.muted).child(emoji && !tree ? w.name.slice(emoji.length).trimStart() : w.name))
          .when(Boolean(ws && ws.kind), el => el.child(svg("mods/workspace-chrome/layers.svg").size(12).flex_none().text_color(t.dim)
            .tooltip(ws.kind === "multi"
              ? `Workspace: ${ws.file}${ws.folders.length ? ` \u00b7 ${ws.folders.length} folders` : ""}`
              : "VS Code workspace (.vscode)")))
          .child(g ? this.gitTail(g, tree, w.name, t, w.id, null, busy) : div().flex_1())
          .when(Boolean(light), el => el.child(h_flex().flex_none().w(14).items_center().justify_center().child(light)))
          .when(this.hoveredSpace === w.id || on, el => el.child(h_flex().id(`space-new-${w.id}`).size(18).flex_none()
            .items_center().justify_center().rounded(4).text_color(t.dim)
            .hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
            .tooltip("New tab or agent")
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_mouse_up("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => {
              cx.stop_propagation();
              openOverlay({ mod: "oh-my-herdr-side", kind: "popup", width: 250, height: 512, props: { newMenu: true, space: w.id } });
            })
            .child(svg("mods/workspace-chrome/plus.svg").size(12))))
          .when(childCount > 0, el => el.child(h_flex().id(`space-agents-${w.id}`).flex_none().gap(2).items_center()
            .when(spaceFolded, btn => btn.child(div().text_size(10.5).text_color(t.dim).child(String(childCount))))
            .child(svg(`mods/workspace-chrome/chevron-${spaceFolded ? "right" : "down"}.svg`).size(11).text_color(t.dim))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_mouse_up("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { cx.stop_propagation(); this.toggleSpaceFold(w.id, cx); })
            .tooltip(spaceFolded ? "Show agents" : "Hide agents"))),
      );
  }

  compact({ w }, t, fill) {
    const emoji = EMOJI.exec(w.name)?.[0];
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .on_mouse_down("right", () => this.menu(w))
      .tooltip(this.gitBusy.get(gitBusyKey(w.id, null))?.label ? `${w.name} \u00b7 ${this.gitBusy.get(gitBusyKey(w.id, null)).label}` : w.name)
      // The same mark as the open list (the color dot a size up), so a folded space is still recognised.
      .child(lettersOn() ? letterMark(w.name, fill, 18, 10.5)
        : emoji ? div().text_size(14).child(emoji)
        : div().size(12).rounded(4).bg(fill).opacity(w.active ? 1 : 0.75))
      .child(div().absolute().right(2).text_size(10).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  rows(t, collapsed, sp) {
    const ms = machines();
    const colors = { ...(shared("space.colors") ?? {}) };
    let changed = false;
    // Absent spaces can be on a machine whose layout has not loaded yet.
    if (sp.length && this.machinesLoaded && ms.length && ms.every(m => m.layout === "ready")
      && this.machines.every(m => m.state === "connected" && ms.some(slot => slot.name === m.name))) {
      const ids = new Set(sp.map(p => p.id));
      for (const id of Object.keys(colors)) {
        if (ids.has(id)) continue;
        delete colors[id];
        changed = true;
      }
    }
    const counts = new Map(PALETTE.map(([token]) => [token, 0]));
    for (const color of Object.values(colors)) if (counts.has(color)) counts.set(color, counts.get(color) + 1);
    for (const p of sp) {
      if (colors[p.id] || p.name === "~") continue;
      let color = DEFAULT_COLOR;
      for (const [token, count] of counts) if (count < counts.get(color)) color = token;
      colors[p.id] = color;
      counts.set(color, counts.get(color) + 1);
      changed = true;
    }
    if (changed) setShared("space.colors", colors);
    return this.grouped(t, collapsed, sp, ms, colors);
  }
}
