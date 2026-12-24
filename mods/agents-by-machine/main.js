// Sidebar Agents grouped by machine: this computer first, then remote machines by
// name, with each agent row naming its space. Pinned agents stay on top.
// Adapted from Herdr's shipped sheet-side agents list for use as a layout block.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  agents, terminals, panes, focused, spaces, run, theme, shared, setShared,
  setAgentOrder, window, layout, layoutOptions, checking, hc,
} from "herdr";

const rank = { blocked: 4, done: 3, working: 2, idle: 1 };
const urgency = status => rank[status] ?? 0;

// --- Sidebar rail detection (same rule as sheet-side) -------------------------

const SIDEBAR = { id: "sidebar" };
const DEFAULT_SIDEBAR_WIDTH = 268;
const expanded = width => typeof width === "number" && width >= 160;
const railWidth = () => window()?.platform === "macos" ? 76 : 44;
const sidebarWidthKey = (name = shared("layout")) => JSON.stringify(["sidebar.width", name]);

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

const sidebarNode = () => findNode(layout(), SIDEBAR.id);
const narrowSidebar = () => !expanded(sidebarNode()?.size?.px ?? DEFAULT_SIDEBAR_WIDTH);

function rememberWidth(root, sidebar) {
  if (!sidebar || (!sidebar.hidden && expanded(sidebar.size?.px))) return;
  const key = sidebarWidthKey();
  if (expanded(shared(key))) return;
  const source = root?.cloned_from?.name;
  const inherited = [
    sidebar.size?.px,
    source ? shared(sidebarWidthKey(source)) : null,
    shared("sidebar.width"),
  ].find(expanded);
  if (inherited !== undefined) setShared(key, inherited);
}

function toggleSidebar() {
  const root = layout();
  const sidebar = findNode(root, SIDEBAR.id);
  if (!sidebar) return;
  const width = sidebar.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
  const margin = findNode(root, "sheet-left-margin");
  if (sidebar.hidden || !expanded(width)) {
    rememberWidth(root, sidebar);
    const remembered = shared(sidebarWidthKey());
    run("layout.resize", { ...SIDEBAR, px: expanded(width) ? width : expanded(remembered) ? remembered : DEFAULT_SIDEBAR_WIDTH });
    if (sidebar.hidden) {
      run("layout.show", SIDEBAR);
      if (margin) run("layout.hide", { id: "sheet-left-margin" });
    }
    return;
  }
  setShared(sidebarWidthKey(), width);
  if (layoutOptions().sidebar_button === "hide" && margin) {
    run("layout.hide", SIDEBAR);
    run("layout.show", { id: "sheet-left-margin" });
  } else {
    run("layout.resize", { ...SIDEBAR, px: railWidth() });
  }
}

// --- Agent rows ----------------------------------------------------------------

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

function mark(t, status, compact = false) {
  if (status === "blocked") return h_flex().h(18).px(compact ? 4 : 6).flex_none().items_center().justify_center().rounded(5)
    .bg(t.blocked + "26").text_color(t.blocked).text_size(10.5).font_semibold().child(compact ? "!" : "Needs you");
  const slot = h_flex().w(14).flex_none().items_center().justify_center();
  if (status === "working") return slot.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
  const dot = div().size(7).rounded_full();
  if (status === "idle") return slot.child(dot.border(1.5).border_color(t.idle ?? t.dim));
  return status === "done" ? slot.child(dot.bg(t.done)) : slot;
}

function helperChoices() {
  try {
    const value = JSON.parse(localStorage.getItem("agents-by-machine.helpers") ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
const saveHelperChoices = choices => localStorage.setItem("agents-by-machine.helpers", JSON.stringify(choices));

export default class AgentsByMachine extends View {
  init(_props, cx) {
    this.persist = !checking();
    this.folded = new Set();
    this.hovered = null;
    this.pendingPins = new Map();
    this.writingPins = new Set();
    this.restoringPins = new Set();
    try {
      const stored = JSON.parse(localStorage.getItem("agents-by-machine.folded") ?? "[]");
      if (Array.isArray(stored)) this.folded = new Set(stored.filter(id => typeof id === "string"));
    } catch {}
    try { this.changed = JSON.parse(localStorage.getItem("agents-by-machine.changed") ?? "{}"); }
    catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};

    if (this.persist) cx.timer.every(30000, cx => { if (window()?.visible && agents().length) cx.notify(); });
  }

  saveFolds() {
    if (this.persist) localStorage.setItem("agents-by-machine.folded", JSON.stringify([...this.folded]));
  }

  toggleFold(id, cx) {
    this.folded.has(id) ? this.folded.delete(id) : this.folded.add(id);
    this.saveFolds();
    cx.notify();
  }

  restorePins(all) {
    const stored = localStorage.getItem("agents-by-machine.pendingPins");
    if (!stored) return;
    let pins;
    try { pins = JSON.parse(stored); } catch { return; }
    if (!Array.isArray(pins) || !pins.length) return;

    const live = new Map(all.filter(terminal => terminal.state === "live").map(terminal => [terminal.address, terminal]));
    // The core's label is the confirmation, even if the write was sent earlier.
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
    if (pending.length !== pins.length) localStorage.setItem("agents-by-machine.pendingPins", JSON.stringify(pending));
  }

  togglePin(agent, cx) {
    const request = this.pendingPins.get(agent.address);
    this.writePin(agent.address, !(request?.visible ? request.pinned : agent.pinned), cx);
  }

  writePin(address, pinned, cx) {
    const request = { pinned, accepted: false, visible: true };
    this.pendingPins.set(address, request);
    this.hovered = null;
    cx.notify();
    // The feedback can expire while an older request still holds up this one.
    cx.timer.after(4000, cx => {
      if (this.pendingPins.get(address) !== request) return;
      request.visible = false;
      if (request.accepted) this.pendingPins.delete(address);
      cx.notify();
    });

    // Use the same core label as terminal.pin, with a result we can check.
    // Serialize clicks on one row so a slow pin cannot overwrite a newer unpin.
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

  track(list, now) {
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
    // A fold outlives its agent only as long as the agent's age record does.
    if (this.persist) {
      const choices = helperChoices();
      const stale = Object.keys(choices).filter(a => !addresses.has(a) && !(a in this.changed));
      if (stale.length) { for (const a of stale) delete choices[a]; saveHelperChoices(choices); }
      localStorage.setItem("agents-by-machine.changed", JSON.stringify(this.changed));
    }
  }

  row(t, a, { label, detail }, members, now, folded, forced) {
    const toggle = (_e, cx) => {
      cx.stop_propagation();
      saveHelperChoices({ ...helperChoices(), [a.address]: !folded });
      cx.notify();
    };
    const changedAt = this.changed[a.address]?.at ?? a.since ?? now;
    const duration = age(now - changedAt);
    const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
    const pic = appIcon(a.program, 15, t);
    // Under a machine header every row names its space, then its tab or live title.
    const title = a.space_name || label;
    const helperStatus = members.reduce((top, kid) => urgency(kid.status) > urgency(top) ? kid.status : top, null);
    return h_flex().id(`abs-agent-${a.address}`).h(30).px(8).gap(7).rounded(7).flex_none().items_center()
      .when(a.focused, el => el.bg(t.selected))
      .hover(s => s.bg(t.hover)).cursor_pointer()
      .tooltip([a.space_name, detail, machine].filter(Boolean).join(" · "))
      .on_hover((over, cx) => {
        if (over) this.hovered = a.address;
        else if (this.hovered === a.address) this.hovered = null;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane: a.pane }))
      .when(Boolean(pic), el => el.child(div().id(`abs-icon-${a.address}`).flex_none().child(pic)
        .when(members.length > 0 && !forced, icon => icon.on_click(toggle))))
      .child(h_flex().flex_1().min_w(0).items_center().gap(5)
        .child(div().min_w(0).max_w(detail ? 112 : 200).truncate().text_color(a.status === "idle" && !a.focused ? t.muted : t.foreground).child(title))
        .when(Boolean(detail), el => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${detail}`))))
      .when(members.length > 0, el => el.child(h_flex().id(`abs-helper-fold-${a.address}`).gap(2).flex_none().items_center()
        .text_size(11.5).text_color(folded ? t[helperStatus] ?? t.dim : t.dim)
        .when(!forced, btn => btn.h(18).px(3).rounded(4).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(toggle).tooltip(folded ? "Show helpers" : "Hide helpers"))
        .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11))
        .when(folded, btn => btn.child(String(members.length)))))
      .when(this.hovered === a.address, el => el.child(
        div().id(`abs-pin-${a.address}`).p(2).rounded(4).flex_none().text_color(t.dim).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .tooltip(a.pinned ? "Unpin" : "Pin to the top")
          .on_click((_e, cx) => {
            cx.stop_propagation();
            this.togglePin(a, cx);
          })
          .child(svg(`mods/workspace-chrome/${a.pinned ? "pin-off" : "pin"}.svg`).size(13))))
      .when(this.hovered !== a.address, el => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(duration)))
      .child(mark(t, a.status, false));
  }

  subRow(t, parent, { terminal: k, status, lines }, shown, listed) {
    const pic = appIcon(k.program, 14, t);
    return h_flex().id(`abs-helper-${parent}-${k.address}`).h(26).pl(28).pr(8).rounded(7).flex_none().items_center()
      .when(k.address === shown, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer()
      .on_click(() => run(listed.has(k.address) ? "pane.focus" : "terminal.peek", { terminal: k.address }))
      .children(lines.map(line => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(line), el => el.border_l(1.5).border_color(t.input))
        .when(line === "└" || line === "├", el => el.border_b(1.5).rounded_bl(6))))
      .when(Boolean(pic), el => el.child(div().mr(8).child(pic)))
      .child(div().flex_1().min_w(0).truncate().text_color(k.address === shown ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
      .child(mark(t, status, false));
  }

  rows(t, rail) {
    const all = terminals();
    if (this.persist) this.restorePins(all);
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
      .reduce((top, next) => urgency(next) > urgency(top) ? next : top, null);
    const now = Date.now();
    this.track(list, now);
    const top = list.filter(a => rail || a.pinned || !nested.has(a.address)).map(a => ({ agent: a, state: statusOf(a) }));
    const pinned = top.filter(item => item.agent.pinned);
    const rest = top.filter(item => !item.agent.pinned);
    pinned.sort((a, b) => urgency(b.state) - urgency(a.state)
      || (this.changed[b.agent.address]?.at ?? 0) - (this.changed[a.agent.address]?.at ?? 0)
      || b.agent.seq - a.agent.seq);

    const spaceById = new Map(spaces().map(s => [s.id, s]));
    const machineOf = a => spaceById.get(a.space)?.machine ?? (a.address.includes("/") ? a.address.split("/")[0] : null);
    const byMachine = new Map();
    for (const item of rest) {
      const machine = machineOf(item.agent);
      if (!byMachine.has(machine)) byMachine.set(machine, []);
      byMachine.get(machine).push(item);
    }
    const groups = [];
    if (pinned.length) groups.push({ id: "pinned", kind: "pinned", label: "Pinned", members: pinned });
    // This computer first, then remote machines by name, as in the Spaces list.
    const remote = [...byMachine.keys()].filter(Boolean).sort();
    for (const machine of [null, ...remote]) {
      const members = byMachine.get(machine);
      if (members?.length) groups.push({ id: `machine-${machine ?? "local"}`, kind: "machine", machine, label: machine ?? "This computer", members });
    }

    const ordered = groups.flatMap(g => g.members);
    setAgentOrder(ordered.map(({ agent }) => agent.address));

    if (rail) {
      return ordered.map(({ agent: a }, i) => h_flex().flex_none().justify_center().child(
        h_flex().id(`abs-agent-${a.address}`).w(36).h(26).px(1).gap(3).rounded(6).flex_none().items_center()
          .when(a.focused, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
          .tooltip(`${a.space_name} · ${a.tab_name}`)
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .child(h_flex().flex_1().min_w(0).justify_end().child(appIcon(a.program, 15, t) ?? div().text_color(a.focused ? t.foreground : t.muted).child(String(i + 1))))
          .child(mark(t, a.status, true))));
    }

    const titles = labelsFor(ordered.map(({ agent }) => agent));
    const shown = focused()?.agent;
    const choices = helperChoices();

    // Drop folds for machines that are gone, so the saved set stays tidy.
    const liveIds = new Set(groups.map(g => g.id));
    let foldsChanged = false;
    for (const id of [...this.folded]) if (!liveIds.has(id)) { this.folded.delete(id); foldsChanged = true; }
    if (foldsChanged) this.saveFolds();

    return groups.flatMap(group => {
      const open = !this.folded.has(group.id);
      const topStatus = group.members.reduce((top, { state }) => urgency(state) > urgency(top) ? state : top, null);
      const name = group.label;
      const header = h_flex().id(`abs-group-${group.id}`).mt(4).h(28).px(8).gap(7).flex_none().items_center().rounded(7)
        .text_size(11.5).text_color(t.dim)
        .hover(s => s.bg(t.hover)).cursor_pointer()
        .tooltip(open ? `Fold ${name}` : `Show ${name}`)
        .on_click((_e, cx) => this.toggleFold(group.id, cx))
        .when(group.kind === "machine", el => el.child(h_flex().w(15).flex_none().items_center().justify_center()
          .child(svg(`mods/workspace-chrome/${group.machine ? "server" : "monitor"}.svg`).size(13).text_color(t.dim))))
        .when(group.kind === "pinned", el => el.child(h_flex().w(15).flex_none().items_center().justify_center()
          .child(svg("mods/workspace-chrome/pin.svg").size(13).text_color(t.dim))))
        .child(div().font_medium().truncate().text_color(t.muted).child(name))
        .child(div().flex_1())
        .when(!open && topStatus && topStatus !== "idle", el => el.child(mark(t, topStatus, true)))
        .child(div().flex_none().text_color(t.dim).child(String(group.members.length)))
        .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(12).text_color(t.dim));
      return [header, ...(open ? group.members.flatMap(({ agent: a }) => {
        const kids = helpers.get(a.address) ?? [];
        const forced = kids.some(k => k.status === "blocked");
        const folded = (choices[a.address] ?? layoutOptions().helpers === "folded") && !forced;
        return [this.row(t, a, titles.get(a.address), kids, now, folded, forced),
          ...(folded ? [] : kids.map(k => this.subRow(t, a.address, k, shown, listed)))];
      }) : [])];
    });
  }

  render(cx) {
    const t = theme();
    const rail = narrowSidebar();
    const list = agents();
    const needs = list.filter(a => a.status === "blocked").length;
    const title = h_flex().gap(6).items_center().child("Agents")
      .when(list.length > 0, el => el.child(div().text_color(t.dim).opacity(0.8).child(String(list.length))))
      .when(needs > 0, el => el.child(div().text_color(t.blocked).child(`${needs} ${needs === 1 ? "needs" : "need"} you`)));
    const heading = h_flex().h(30).flex_none().px(8).items_center().justify_between()
      .text_size(11.5).font_medium().text_color(t.dim).child(title)
      .child(h_flex().id("abs-grouped").flex_none().items_center().text_color(t.dim).tooltip("Grouped by machine")
        .child(svg("mods/workspace-chrome/layers.svg").size(14)));
    return v_flex().size_full().min_h(0).text_size(13)
      .when(!rail, el => el.child(heading.mx(8).mt(6)))
      .when(!rail && list.length === 0, el => el.child(div().px(16).text_size(12).line_height("18px").text_color(t.dim)
        .tooltip("Older versions and agents inside tmux may not report it.")
        .child("Agents show up here once they report their status.")))
      .child(v_flex().id("abs-list").flex_1().min_h(0).px(rail ? 0 : 8)
        .overflow_y_scrollbar().mode("hover").children(this.rows(t, rail)))
      .when(rail, el => el.child(h_flex().h(28).flex_none().items_center().justify_center()
        .child(div().id("abs-expand").text_color(t.dim).hover(s => s.text_color(t.foreground)).tooltip("Expand sidebar")
          .on_click(toggleSidebar).child("»"))));
  }
}
