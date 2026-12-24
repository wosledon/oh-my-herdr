import { div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { closeOverlay, exec, keys, machines, notify, openOverlay, panes, props, run, setShared, shared, spaces, window } from "herdr";
import { coreMachines, DEFAULT_COLOR, PALETTE, markFill, place } from "./spaces.js";
import { copyBranch, requestGitAction, requestOpenChanges } from "./git.js";

export function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = text => text.replace(/[A-Z]/g, letter => letter.toLowerCase());

  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map(stroke => {
    const parts = stroke.split("-");
    const held = new Set();
    let key;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const lower = lowerAscii(part);
      const mod = modifier.get(lower);
      if (mod) {
        held.add(mod);
      } else if (i === parts.length - 1) {
        if (/^[A-Z]$/.test(part)) held.add("shift");
        key = lower;
      } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
        key = "-";
        break;
      } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
        key = part;
        i++;
      } else {
        return stroke;
      }
    }
    // A modifier-only stroke presses the first held key in GPUI's priority order.
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find(mod => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter(mod => held.has(mod)).map(mod => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}

export function icon(name, size) {
  return svg(`mods/workspace-chrome/${name}.svg`).size(size).flex_none();
}

export class SidebarMenu {
  constructor(options, cx) {
    this.options = options;
    this.at = 0;
    this.colors = false;
    this.scroll = ScrollHandle.new();
    this.focus = cx.focus_handle();
    this.focus.focus();
    if (options.menu !== "space" && options.menu !== "folder") {
      cx.spawn(async cx => {
        try { this.coreMachines = await coreMachines(); cx.notify(); } catch {}
      });
      return;
    }
    const isFolder = options.menu === "folder";
    const space = spaces().find(s => s.id === options.space);
    const cwd = isFolder ? options.folder : space && place(space, panes());
    this.branch = isFolder ? null : space?.branch ?? null;
    this.worktreeFolder = isFolder ? null : options.worktreeFolder ?? null;
    if (!cwd) return;
    cx.spawn(async cx => {
      try {
        const on = space?.machine ?? null;
        const [top, common, branch] = await Promise.all([
          exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
          exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
          exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        ]);
        if (branch.code === 0) this.branch = branch.stdout.trim().replace(/^refs\/heads\//, "");
        else if (branch.code === 1) this.branch = null;
        if (top.code === 0 && common.code === 0) {
          this.git = common.stdout.replace(/\n$/, "") === `${top.stdout.replace(/\n$/, "")}/.git` ? "main" : "linked";
        }
        cx.notify();
      } catch {}
    });
  }

  machines() {
    const close = () => closeOverlay(props().overlay);
    const active = spaces().find(s => s.active)?.machine ?? null;
    const next = machinesFromSpaces();
    const names = new Set([...machines(), ...(this.coreMachines ?? [])].map(m => m.name).filter(Boolean));
    for (const remote of [...names].sort()) {
      if (!next.has(remote)) next.set(remote, null);
    }
    return [
      ...[...next].map(([name, space]) => ({
        label: name ?? "This computer", icon: name ? "server" : "monitor", checked: name === active,
        action: () => {
          close();
          if (space) run("space.select", { id: space.id });
          else run("space.new", { machine: name ?? "" });
        },
      })),
      { label: "Add machine", icon: "plus", action: () => { close(); run("mod.open", { name: "machine-add" }); } },
      { label: "Manage machines", icon: "settings", action: () => { close(); run("app.settings", { section: "machines" }); } },
    ];
  }

  spaceItems() {
    const { space: id } = this.options;
    const space = spaces().find(s => s.id === id);
    const cwd = space && place(space, panes());
    const command = (label, icon, name) => ({ label, icon, hint: formatShortcut(keys().find(b => b.section === "global"
      && (b.action === name || b.action === `${name}:${id}`))?.keys, window()?.platform === "macos"), action: () => {
      closeOverlay(props().overlay);
      run(name, { id });
    } });
    const worktreeFolder = this.worktreeFolder;
    const worktreeBase = worktreeFolder ? worktreeFolder.replace(/[\\/]+$/, "").split(/[\\/]/).pop() : "";
    const worktree = (label, action) => ({ label, icon: "git-branch", action: () => {
      closeOverlay(props().overlay);
      openOverlay({ mod: "worktree", kind: "dialog",
        ...(action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }),
        props: worktreeFolder ? { space: id, folder: worktreeFolder, action } : { space: id, action } });
    } });
    const confirmGit = (action, label) => ({ label, icon: "git-branch", action: () => {
      closeOverlay(props().overlay);
      openOverlay({ mod: "oh-my-herdr-side", kind: "dialog", width: 430, height: 230,
        props: { gitConfirm: { space: id, action } } });
    } });
    const copy = { label: "Copy branch", icon: "git-branch", action: (cx) => {
      const branch = this.branch ?? space?.branch;
      if (branch) {
        copyBranch(branch, cx);
        closeOverlay(props().overlay);
        return;
      }
      cx.spawn(async cx => {
        try {
          const r = await exec("git", ["symbolic-ref", "--quiet", "--short", "HEAD"], { cwd, on: space?.machine });
          const name = r.code === 0 ? r.stdout.trim() : "";
          if (name) {
            copyBranch(name, cx);
            closeOverlay(props().overlay);
          } else notify({ title: "Copy branch", body: "Not on a branch (detached HEAD)", level: "warning", timeout: 3000 });
        } catch (e) {
          notify({ title: "Copy branch failed", body: String(e.message ?? e), level: "error", timeout: 4000 });
        }
      });
    } };
    const gitItems = this.git ? [
      { label: "Open Changes", icon: "git-compare", separated: true, action: () => {
        closeOverlay(props().overlay);
        requestOpenChanges(id);
      } },
      ...(this.branch ? [copy] : []),
      { label: "Switch branch…", icon: "git-branch", action: () => {
        closeOverlay(props().overlay);
        openOverlay({ mod: "oh-my-herdr-side", kind: "popup", width: 270, height: 400,
          props: { gitBranchPicker: { space: id } } });
      } },
      { label: "Fetch", icon: "git-branch", action: () => {
        if (space && cwd) requestGitAction(id, null, "fetch");
        closeOverlay(props().overlay);
      } },
      confirmGit("pull", "Pull"),
      confirmGit("push", "Push"),
      ...(this.git ? [{ ...worktree("New worktree", "new"), separated: true }, worktree("Open worktree", "open")] : []),
      ...(this.git === "linked" ? [worktree("Remove worktree", "remove")] : []),
    ] : [];
    const fallbackWorktreeItems = !this.git && worktreeFolder
      ? [{ ...worktree(`New worktree (${worktreeBase})`, "new"), separated: true }, worktree(`Open worktree (${worktreeBase})`, "open")]
      : [];
    return [
      { label: "New tab…", icon: "plus", action: () => {
        closeOverlay(props().overlay);
        openOverlay({ mod: "oh-my-herdr-side", kind: "popup", width: 250, height: 512, props: { newMenu: true, space: id } });
      } },
      command("Rename", "square-pen", "space.rename"),
      ...gitItems,
      ...fallbackWorktreeItems,
      { label: "Color", icon: "circle-check", action: () => { this.colors = !this.colors; this.colorAt = -1; } },
      { ...command("Close", "x", "space.close"), separated: true },
    ];
  }

  folderItems() {
    const { space: id, folder } = this.options;
    const space = spaces().find(s => s.id === id);
    const cwd = folder;
    const close = () => closeOverlay(props().overlay);
    const confirmGit = (action, label) => ({ label, icon: "git-branch", action: () => {
      close();
      openOverlay({ mod: "oh-my-herdr-side", kind: "dialog", width: 430, height: 230,
        props: { gitConfirm: { space: id, folder, action } } });
    } });
    const worktree = (label, action) => ({ label, icon: "git-branch", action: () => {
      close();
      openOverlay({ mod: "worktree", kind: "dialog",
        ...(action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }),
        props: { space: id, folder, action } });
    } });
    const copy = { label: "Copy branch", icon: "git-branch", action: (cx) => {
      const branch = this.branch;
      if (branch) {
        copyBranch(branch, cx);
        close();
        return;
      }
      cx.spawn(async cx => {
        try {
          const r = await exec("git", ["symbolic-ref", "--quiet", "--short", "HEAD"], { cwd, on: space?.machine });
          const name = r.code === 0 ? r.stdout.trim() : "";
          if (name) {
            copyBranch(name, cx);
            close();
          } else notify({ title: "Copy branch", body: "Not on a branch (detached HEAD)", level: "warning", timeout: 3000 });
        } catch (e) {
          notify({ title: "Copy branch failed", body: String(e.message ?? e), level: "error", timeout: 4000 });
        }
      });
    } };
    const gitItems = this.git ? [
      { label: "Open Changes", icon: "git-compare", separated: true, action: () => {
        close();
        requestOpenChanges(id, folder);
      } },
      ...(this.branch ? [copy] : []),
      { label: "Switch branch…", icon: "git-branch", action: () => {
        close();
        openOverlay({ mod: "oh-my-herdr-side", kind: "popup", width: 270, height: 400,
          props: { gitBranchPicker: { space: id, folder } } });
      } },
      { label: "Fetch", icon: "git-branch", action: () => {
        if (space && cwd) requestGitAction(id, folder, "fetch");
        close();
      } },
      confirmGit("pull", "Pull"),
      confirmGit("push", "Push"),
      ...(this.git ? [{ ...worktree("New worktree", "new"), separated: true }, worktree("Open worktree", "open")] : []),
    ] : [];
    return [
      { label: "New tab…", icon: "plus", action: () => {
        close();
        openOverlay({ mod: "oh-my-herdr-side", kind: "popup", width: 250, height: 512,
          props: { newMenu: true, space: id, folder } });
      } },
      ...gitItems,
    ];
  }

  chooseColor(token) {
    const id = this.options.space;
    if (spaces().some(s => s.id === id)) setShared("space.colors", { ...(shared("space.colors") ?? {}), [id]: token });
    closeOverlay(props().overlay);
  }

  render(t) {
    const menu = this.options.menu === "space" ? this.spaceItems()
      : this.options.menu === "folder" ? this.folderItems() : this.machines();
    const selected = shared("space.colors")?.[this.options.space] ?? DEFAULT_COLOR;
    return v_flex().id("sheet-side-menu").track_focus(this.focus).w_full().min_h(0).max_h(480).p(5).bg(t.popover).text_size(12.8)
      .overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          if (this.colors) { this.colors = false; this.colorAt = -1; }
          else closeOverlay(props().overlay);
        } else if (e.key === "up" || e.key === "down") {
          this.colorAt = -1;
          this.at = (this.at + (e.key === "down" ? 1 : menu.length - 1)) % menu.length;
          const colorIndex = menu.findIndex(item => item.label === "Color");
          this.scroll?.scroll_to_item(this.at + (this.colors && colorIndex >= 0 && this.at > colorIndex ? 1 : 0));
        } else if (this.colors && (e.key === "left" || e.key === "right")) {
          const count = PALETTE.length;
          this.colorAt = this.colorAt < 0 ? (e.key === "right" ? 0 : count - 1)
            : (this.colorAt + (e.key === "right" ? 1 : count - 1)) % count;
        } else if (e.key === "enter") {
          if (this.colors && this.colorAt >= 0) this.chooseColor(PALETTE[this.colorAt][0]);
          else menu[this.at]?.action(cx);
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(menu.flatMap((item, i) => {
        const color = item.label === "Color";
        const row = h_flex().id(`menu-item-${i}`).h(31).px(8).gap(9).rounded(7).items_center().flex_none()
          .text_color(t.foreground).when(i === this.at, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer()
          .on_click((_e, cx) => {
            this.at = i;
            item.action(cx);
            cx.notify();
          })
          .child(icon(item.icon, 14).text_color(t.muted))
          .child(div().flex_1().truncate().child(item.label))
          .when(Boolean(item.hint), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(item.hint)))
          .when(item.checked, el => el.child(icon("check", 14)))
          .when(color, el => el.child(icon(`chevron-${this.colors ? "down" : "right"}`, 11).text_color(t.dim)));
        if (item.separated) return [v_flex().flex_none().child(div().mx(7).my(4).h(1).bg(t.border)).child(row)];
        if (!color || !this.colors) return [row];
        return [row, h_flex().h(33).px(6).gap(3).items_center().children(PALETTE.map(([token, name], j) =>
          h_flex().id(`swatch-${token}`).size(28).items_center().justify_center().rounded(5)
            .tooltip(name).cursor_pointer().hover(s => s.bg(t.hover))
            .when(j === this.colorAt, el => el.bg(t.selected))
            .on_click(() => this.chooseColor(token))
            .child(h_flex().size(16).items_center().justify_center().rounded(4).bg(markFill(t, token))
              .when(token === selected, el => el.child(icon("check", 11).text_color(t.chrome))))))];
      }));
  }
}

function machinesFromSpaces() {
  const result = new Map([[null, null]]);
  for (const space of spaces()) {
    const name = space.machine ?? null;
    if (!result.get(name) || space.active) result.set(name, space);
  }
  return result;
}
