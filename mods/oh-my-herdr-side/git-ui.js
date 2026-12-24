// Git overlays opened from the sidebar: confirm Pull/Push and switch branches.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input } from "gpui-base";
import { closeOverlay, panes, props, spaces, theme } from "herdr";
import { place } from "./spaces.js";
import { loadBranches, requestCheckout, requestGitAction, requestNewBranch } from "./git.js";

function branchProblem(name) {
  if (!name) return null;
  if (/\s/.test(name)) return "Branch names cannot contain spaces.";
  if (/[\x00-\x1f\x7f~^:?*\[\\]/.test(name) || name === "@" || name.startsWith("-")
    || name.startsWith("/") || name.endsWith("/") || name.endsWith(".")
    || name.includes("..") || name.includes("//") || name.includes("@{") || name.endsWith(".lock"))
    return "Not a valid branch name.";
  return null;
}

export class GitConfirm {
  constructor(_options, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.busy = false;
  }

  confirm() {
    if (this.busy) return;
    const p = props() ?? {};
    const { space: id, action, folder } = p.gitConfirm ?? {};
    const space = spaces().find(s => s.id === id);
    const cwd = folder ?? (space && place(space, panes()));
    if (!space || !cwd) { closeOverlay(p.overlay); return; }
    this.busy = true;
    requestGitAction(id, folder ?? null, action);
    closeOverlay(p.overlay);
  }

  render(t) {
    const p = props() ?? {};
    const action = p.gitConfirm?.action ?? "pull";
    const space = spaces().find(s => s.id === p.gitConfirm?.space);
    const cwd = p.gitConfirm?.folder ?? (space && place(space, panes()));
    const label = action === "pull" ? "Pull" : action === "push" ? "Push" : action;
    const detail = action === "pull"
      ? "Runs git pull --ff-only in this space. Uncommitted changes may block it or carry over."
      : "Runs git push in this space.";
    const button = (id, text, primary, onClick) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).cursor_pointer()
      .hover(s => s.opacity(0.88)).on_click(onClick).child(text);
    return v_flex().id("git-confirm").track_focus(this.handle).size_full().min_h(0).p(18).gap(12).rounded(8)
      .bg(t.popover).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => {
        if (e.key === "enter") this.confirm();
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child(`${label} ${space?.name ?? "space"}?`))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().flex_1().min_h(0).overflow_y_scrollbar().text_color(t.muted)
        .child(h_flex().gap(6).items_center().when(Boolean(cwd), el => el.child(div().truncate().text_size(11.5).text_color(t.dim).tooltip(cwd).child(cwd))))
        .child(div().pt(8).child(detail)))
      .child(h_flex().justify_end().gap(8).text_size(12)
        .child(button("git-confirm-no", "Cancel", false, () => closeOverlay(props().overlay)))
        .child(button("git-confirm-yes", "Confirm", true, () => this.confirm())));
  }
}

export class BranchPicker {
  constructor(options, cx) {
    this.handle = cx.focus_handle();
    this.at = 0;
    this.branches = null;
    this.error = null;
    this.loading = true;
    this.filter = "";
    this.mode = "list";
    this.newName = "";
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Search or create a branch…" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = 0;
      if (this.filtered().length || this.filter.trim()) this.scroll.scroll_to_item(0);
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.selectItem(this.items()[this.at], cx));
    this.newInput = InputState.new({ placeholder: "New branch name…" });
    this.newInput.on("change", (_e, cx) => {
      this.newName = this.newInput.value();
      cx.notify();
    });
    this.newInput.on("submit", () => this.create(this.newName));
    const id = options.gitBranchPicker?.space;
    this.spaceId = id;
    this.folder = options.gitBranchPicker?.folder ?? null;
    this.space = spaces().find(s => s.id === id);
    this.cwd = this.folder ?? (this.space && place(this.space, panes()));
    if (!this.space || !this.cwd) {
      this.error = "No folder for this space";
      this.loading = false;
      this.handle.focus();
      return;
    }
    const space = this.space, cwd = this.cwd;
    this.input.focus();
    cx.timer.after(600, () => (this.mode === "new" ? this.newInput : this.input).focus());
    cx.spawn(async cx => {
      try {
        this.branches = await loadBranches(space, cwd);
        if (this.filter) this.at = 0;
        else {
          const current = this.branches.findIndex(b => b.current);
          if (current >= 0) this.at = current;
        }
      } catch (e) {
        this.error = String(e.message ?? e);
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  filtered() {
    const list = this.branches ?? [];
    const terms = this.filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return list;
    return list.filter(b => {
      const name = b.name.toLowerCase();
      return terms.every(term => name.includes(term));
    });
  }

  items() {
    const branches = this.filtered().map(branch => ({ kind: "branch", branch }));
    const query = this.filter.trim();
    if (query && !branchProblem(query)) {
      const exact = branches.some(item => item.branch.name.toLowerCase() === query.toLowerCase());
      if (!exact) return [...branches, { kind: "create", name: query }];
    }
    return [...branches, { kind: "new" }];
  }

  selectItem(item, cx) {
    if (!item || this.busy) return;
    if (item.kind === "branch") this.pick(item.branch);
    else if (item.kind === "create") this.create(item.name);
    else if (item.kind === "new") this.startNew(cx);
  }

  startNew(cx) {
    if (this.busy) return;
    this.mode = "new";
    this.newName = "";
    this.newInput.set_value("");
    this.newInput.focus();
    cx?.notify?.();
  }

  backToList(cx) {
    this.mode = "list";
    this.input.focus();
    cx?.notify?.();
  }

  create(name) {
    if (this.busy) return;
    const branch = (name ?? "").trim();
    if (!branch || branchProblem(branch)) return;
    this.busy = true;
    requestNewBranch(this.spaceId, this.folder, branch);
    closeOverlay(props().overlay);
  }

  pick(branch) {
    if (!branch || this.busy) return;
    if (branch.current) { closeOverlay(props().overlay); return; }
    this.busy = true;
    requestCheckout(this.spaceId, this.folder, branch.name);
    closeOverlay(props().overlay);
  }

  render(t) {
    const query = this.filter.trim();
    const branches = this.filtered();
    const items = this.mode === "new" ? [] : this.items();
    if (this.mode !== "new" && this.at >= items.length) this.at = Math.max(0, items.length - 1);
    const current = items[this.at];
    const header = h_flex().h(26).px(8).gap(7).items_center().flex_none().text_size(11).text_color(t.dim)
      .child(svg(this.mode === "new" ? "mods/workspace-chrome/plus.svg" : "mods/workspace-chrome/git-branch.svg").size(13).flex_none())
      .child(div().font_medium().child(this.mode === "new" ? "New branch" : "Switch branch"))
      .child(div().flex_1())
      .when(Boolean(this.space?.name), el => el.child(div().max_w(110).truncate().child(this.space.name)));
    const searchBox = h_flex().id("git-branch-search").h(32).mx(3).mb(4).px(8).gap(7).items_center().flex_none().rounded(8)
      .border_1().border_color(t.accent).bg(t.background)
      .child(svg("mods/workspace-chrome/search.svg").size(13).flex_none().text_color(t.dim))
      .child(Input.new(this.input).flex_1().h_full().text_size(12).text_color(t.foreground));
    const newBox = h_flex().id("git-branch-new-input").h(32).mx(3).mb(4).px(8).gap(7).items_center().flex_none().rounded(8)
      .border_1().border_color(t.accent).bg(t.background)
      .child(svg("mods/workspace-chrome/plus.svg").size(12).flex_none().text_color(t.dim))
      .child(Input.new(this.newInput).flex_1().h_full().text_size(12).text_color(t.foreground));
    const actionRow = (id, label, onClick, selected, enabled = true) => h_flex().id(id).h(31).px(8).gap(8).rounded(7).flex_none()
      .items_center().when(selected, el => el.bg(t.selected))
      .when(enabled, el => el.cursor_pointer().hover(s => s.bg(t.hover)))
      .when(!enabled, el => el.opacity(0.5))
      .on_click((_e, cx) => { cx.stop_propagation(); if (enabled) onClick(cx); })
      .child(div().size(14).flex_none().flex().items_center().justify_center()
        .child(svg("mods/workspace-chrome/plus.svg").size(12).text_color(t.accent)))
      .child(div().flex_1().min_w(0).truncate().child(label));
    const branchRow = (branch, i) => h_flex().id(`git-branch-${branch.name}`).h(31).px(8).gap(8).rounded(7).flex_none()
      .items_center().cursor_pointer().when(i === this.at, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      .on_click((_e, cx) => { cx.stop_propagation(); this.pick(branch); })
      .child(div().size(14).flex_none().flex().items_center().justify_center()
        .when(branch.current, el => el.child(svg("mods/workspace-chrome/check.svg").size(13).text_color(t.accent))))
      .child(div().flex_1().min_w(0).truncate().child(branch.name))
      .when(branch.current, el => el.child(div().text_size(10.5).text_color(t.dim).child("current")));
    const base = (this.branches ?? []).find(b => b.current)?.name ?? "HEAD";
    const newName = this.newName.trim();
    const problem = branchProblem(newName);
    const body = this.mode === "new"
      ? v_flex().flex_1().min_h(0).p(3).gap(8)
          .child(div().px(6).pt(4).text_size(11.5).text_color(problem ? t.blocked : t.dim)
            .child(problem ?? `Creates a new branch from ${base} and switches to it.`))
          .child(div().flex_1())
          .child(actionRow("git-branch-create-submit", newName ? `Create branch "${newName}"` : "Create branch",
            () => this.create(newName), false, Boolean(newName) && !problem))
          .child(div().px(8).pb(2).text_size(10.5).text_color(t.dim).child("Enter create · Esc back"))
      : v_flex().id("git-branch-list").flex_1().min_h(0).overflow_y_scrollbar().mode("hover").track_scroll(this.scroll)
          .when(this.loading, el => el.child(div().p(8).text_color(t.dim).child("Loading branches…")))
          .when(!this.loading && Boolean(this.error), el => el.child(div().p(8).text_color(t.blocked).child(this.error)))
          .when(!this.loading && !this.error && !branches.length, el => el.child(div().p(8).text_color(t.dim)
            .child(query ? `No branches match "${query}"` : "No local branches")))
          .children(items.flatMap((item, i) => {
            if (item.kind === "branch") return [branchRow(item.branch, i)];
            if (this.loading || this.error) return [];
            if (item.kind === "create") return [actionRow("git-branch-create", `Create branch "${item.name}"`, () => this.create(item.name), i === this.at)];
            return [actionRow("git-branch-new", "New branch…", cx => this.startNew(cx), i === this.at)];
          }));
    return v_flex().id("git-branches").track_focus(this.handle).size_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (this.mode === "new") {
          if (e.key === "escape") this.backToList(cx);
          else if (e.key === "enter") this.create(this.newName);
          else return;
          cx.stop_propagation();
          cx.notify();
          return;
        }
        if (e.key === "escape") {
          closeOverlay(props().overlay);
        } else if (e.key === "up" || e.key === "down") {
          if (!items.length) return;
          this.at = (this.at + (e.key === "down" ? 1 : items.length - 1)) % items.length;
          this.scroll.scroll_to_item(this.at);
        } else if (e.key === "enter") {
          this.selectItem(current, cx);
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(header)
      .child(this.mode === "new" ? newBox : searchBox)
      .child(body);
  }
}
