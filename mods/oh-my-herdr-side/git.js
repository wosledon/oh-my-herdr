// Git status parsing, shared refresh signals, and sidebar actions.
import { exec, notify, setShared } from "herdr";

export const GIT_TICK = "oh-my-herdr.gitRefresh";
export const GIT_ACTION = "oh-my-herdr-side.gitAction";
export const OPEN_CHANGES = "oh-my-herdr-side.openChanges";

// --no-optional-locks and core.fsmonitor=false keep status from writing the
// index or touching the fsmonitor cookie, so folder watches do not loop.
export const STATUS_ARGS = [
  "--no-optional-locks",
  "-c", "core.fsmonitor=false",
  "-c", "diff.autoRefreshIndex=false",
  "status", "--porcelain=v2", "--branch", "-z",
  "--no-renames", "--untracked-files=all",
];

export function parseStatusV2(text) {
  const tokens = (text ?? "").split("\0");
  let branch = "", ahead = 0, behind = 0;
  const counts = { staged: 0, unstaged: 0, untracked: 0, conflict: 0, changed: 0 };
  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i];
    if (!entry) continue;
    if (entry.startsWith("# ")) {
      const cut = entry.indexOf(" ", 2);
      const key = entry.slice(2, cut < 0 ? undefined : cut);
      const value = cut < 0 ? "" : entry.slice(cut + 1);
      if (key === "branch.head") branch = value;
      else if (key === "branch.ab") {
        const m = /^\+(\d+) -(\d+)$/.exec(value);
        if (m) { ahead = Number(m[1]); behind = Number(m[2]); }
      }
      continue;
    }
    if (entry[0] === "?") { counts.untracked++; counts.changed++; continue; }
    if (entry[0] === "!") continue;
    if (entry[0] === "1" || entry[0] === "2") {
      const xy = entry.split(" ", 2)[1] ?? "";
      counts.changed++;
      if (xy[0] && xy[0] !== ".") counts.staged++;
      if (xy[1] && xy[1] !== ".") counts.unstaged++;
      if (entry[0] === "2") i++; // skip the original path token of a rename/copy
      continue;
    }
    if (entry[0] === "u") { counts.conflict++; counts.changed++; }
  }
  return { branch, ahead, behind, ...counts };
}

export function bumpGitRefresh(location = null) {
  const value = location
    ? JSON.stringify({ at: Date.now(), on: location.on ?? null, cwd: location.cwd ?? null, nonce: Math.random() })
    : Date.now();
  setShared(GIT_TICK, value);
}

export function requestOpenChanges(spaceId, folder = null) {
  setShared(OPEN_CHANGES, { space: spaceId, folder, nonce: `${Date.now()}-${Math.random()}`, at: Date.now() });
}

function requestAction(payload) {
  setShared(GIT_ACTION, { ...payload, nonce: `${Date.now()}-${Math.random()}`, at: Date.now() });
}

export function requestGitAction(spaceId, folder, action) {
  requestAction({ space: spaceId, folder: folder ?? null, action });
}

export function requestCheckout(spaceId, folder, branch) {
  requestAction({ space: spaceId, folder: folder ?? null, branch });
}

export function requestNewBranch(spaceId, folder, branch) {
  requestAction({ space: spaceId, folder: folder ?? null, branch, create: true });
}

export function copyBranch(branch, cx) {
  if (!branch || !cx) return false;
  cx.write_to_clipboard(branch);
  notify({ title: "Branch copied", body: branch, level: "info", timeout: 1800 });
  return true;
}

function firstLine(text) {
  return (text ?? "").split("\n").map(line => line.trim()).find(Boolean) ?? "";
}

const ACTIONS = {
  fetch: ["fetch"],
  pull: ["pull", "--ff-only"],
  push: ["push"],
};

export async function runGitAction(space, cwd, action) {
  const args = ACTIONS[action];
  if (!args || !space || !cwd) return;
  try {
    const r = await exec("git", args, { cwd, on: space.machine, timeout: 60000 });
    const output = [r.stdout, r.stderr].filter(Boolean).join("\n").trim();
    if (r.code !== 0) {
      notify({ title: `git ${action} failed`, body: firstLine(output) || `Exit ${r.code}`, level: "error", timeout: 6000 });
    } else {
      notify({ title: `git ${action} done`, body: firstLine(output) || "Up to date", level: "success", timeout: 3500 });
    }
  } catch (e) {
    try { notify({ title: `git ${action} failed`, body: String(e.message ?? e), level: "error", timeout: 6000 }); } catch {}
  }
  try { bumpGitRefresh({ on: space.machine ?? null, cwd }); } catch {}
}

export async function loadBranches(space, cwd) {
  const r = await exec("git", ["for-each-ref", "--format=%(HEAD)%09%(refname:short)", "refs/heads"], { cwd, on: space.machine });
  if (r.code !== 0) throw new Error(firstLine([r.stderr, r.stdout].join("\n")) || "Not a git repository");
  const branches = r.stdout.split("\n").filter(Boolean).map(line => {
    const tab = line.indexOf("\t");
    const head = tab >= 0 ? line.slice(0, tab) : "";
    const name = tab >= 0 ? line.slice(tab + 1) : line;
    return { name, current: head === "*" };
  }).filter(b => b.name);
  return branches.sort((a, b) => Number(b.current) - Number(a.current) || a.name.localeCompare(b.name));
}

export async function checkoutBranch(space, cwd, branch) {
  try {
    const r = await exec("git", ["checkout", branch], { cwd, on: space.machine, timeout: 60000 });
    if (r.code !== 0) {
      notify({ title: "Checkout failed", body: firstLine([r.stderr, r.stdout].join("\n")) || `Exit ${r.code}`, level: "error", timeout: 6000 });
      return false;
    }
    notify({ title: "Switched branch", body: branch, level: "success", timeout: 2500 });
  } catch (e) {
    try { notify({ title: "Checkout failed", body: String(e.message ?? e), level: "error", timeout: 6000 }); } catch {}
    return false;
  }
  try { bumpGitRefresh({ on: space.machine ?? null, cwd }); } catch {}
  return true;
}

export async function createBranch(space, cwd, branch) {
  try {
    const r = await exec("git", ["checkout", "-b", branch], { cwd, on: space.machine, timeout: 60000 });
    if (r.code !== 0) {
      notify({ title: "New branch failed", body: firstLine([r.stderr, r.stdout].join("\n")) || `Exit ${r.code}`, level: "error", timeout: 6000 });
      return false;
    }
    notify({ title: "Created branch", body: branch, level: "success", timeout: 2500 });
  } catch (e) {
    try { notify({ title: "New branch failed", body: String(e.message ?? e), level: "error", timeout: 6000 }); } catch {}
    return false;
  }
  try { bumpGitRefresh({ on: space.machine ?? null, cwd }); } catch {}
  return true;
}
