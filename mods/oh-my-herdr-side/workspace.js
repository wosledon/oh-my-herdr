// VS Code workspace detection and .code-workspace (JSONC) parsing.
import * as fs from "fs/promises";
import { exec, home, readTextFile } from "herdr";

export function isWindowsPath(p) {
  return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith("\\\\");
}

function isAbsolutePath(p) {
  return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith("/") || p.startsWith("\\\\");
}

function joinPath(base, name) {
  if (!name) return base;
  if (isAbsolutePath(name)) return name;
  const sep = isWindowsPath(base) ? "\\" : "/";
  if (base === "/" || base === "\\") return base + name;
  const trimmed = base.replace(/[\\/]+$/, "");
  return trimmed ? trimmed + sep + name : sep + name;
}

function dirName(p) {
  const s = p.replace(/[\\/]+$/, "");
  const cut = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"));
  if (cut < 0) return "";
  if (cut === 0) return s[0];
  if (cut === 2 && /^[A-Za-z]:$/.test(s.slice(0, 2))) return s.slice(0, 3);
  return s.slice(0, cut);
}

function baseName(p) {
  const s = p.replace(/[\\/]+$/, "");
  const cut = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"));
  return cut < 0 ? s : s.slice(cut + 1);
}

// Normalizes "." / ".." and slashes. `key` is what path matching uses
// (case-insensitive for Windows paths, case-sensitive elsewhere).
export function normalizePath(input) {
  const win = isWindowsPath(input);
  let s = String(input ?? "").replace(/\\/g, "/");
  let prefix = "";
  if (win) {
    const m = /^([A-Za-z]):\/(.*)$/.exec(s);
    if (m) {
      prefix = `${m[1].toUpperCase()}:`;
      s = "/" + m[2];
    } else if (s.startsWith("//")) {
      prefix = "//";
      s = s.slice(2);
    }
  }
  const abs = s.startsWith("/");
  const parts = [];
  for (const part of s.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length && parts[parts.length - 1] !== "..") parts.pop();
      else if (!abs) parts.push("..");
      continue;
    }
    parts.push(part);
  }
  let norm;
  if (win) norm = prefix === "//" ? `//${parts.join("/")}` : `${prefix}/${parts.join("/")}`;
  else norm = `${abs ? "/" : ""}${parts.join("/")}`;
  const path = win ? norm.replace(/\//g, "\\") : norm;
  return { path, norm, key: win ? norm.toLowerCase() : norm };
}

// Length of the folder prefix matched by cwd, or -1. Longest match wins.
export function matchFolder(cwd, folder) {
  if (!cwd || !folder) return -1;
  const a = normalizePath(cwd).key;
  const b = normalizePath(folder).key;
  if (!a || !b) return -1;
  if (a === b) return b.length;
  const prefix = b.endsWith("/") ? b : `${b}/`;
  return a.startsWith(prefix) ? b.length : -1;
}

function fileUriToPath(uri) {
  const m = /^file:\/\/(.*)$/i.exec(uri ?? "");
  if (!m) return null;
  let p = m[1];
  try { p = decodeURIComponent(p); } catch {}
  if (/^\/[A-Za-z]:(\/|$)/.test(p)) p = p.slice(1);
  else if (!p.startsWith("/")) p = `//${p}`;
  return p;
}

export function stripJsonc(text) {
  const source = String(text ?? "").replace(/^\uFEFF/, "");
  let out = "", i = 0, inString = false, escape = false;
  while (i < source.length) {
    const c = source[i], n = source[i + 1];
    if (inString) {
      out += c;
      if (escape) escape = false;
      else if (c === "\\") escape = true;
      else if (c === '"') inString = false;
      i++;
      continue;
    }
    if (c === '"') { inString = true; out += c; i++; continue; }
    if (c === "/" && n === "/") {
      i += 2;
      while (i < source.length && source[i] !== "\n" && source[i] !== "\r") i++;
      continue;
    }
    if (c === "/" && n === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  let clean = "";
  inString = false; escape = false;
  for (let j = 0; j < out.length; j++) {
    const c = out[j];
    if (inString) {
      clean += c;
      if (escape) escape = false;
      else if (c === "\\") escape = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; clean += c; continue; }
    if (c === ",") {
      let k = j + 1;
      while (k < out.length && /\s/.test(out[k])) k++;
      if (out[k] === "}" || out[k] === "]") continue;
    }
    clean += c;
  }
  return clean;
}

export function parseJsonc(text) {
  return JSON.parse(stripJsonc(text));
}

export function parseWorkspaceFolders(text, workspaceFilePath, machine = null) {
  let data;
  try { data = parseJsonc(text); } catch { return []; }
  const rawFolders = Array.isArray(data?.folders) ? data.folders : [];
  const base = dirName(workspaceFilePath);
  const folders = [];
  const keys = new Set();
  const names = new Set();
  for (const raw of rawFolders) {
    let value = null, name = "";
    if (typeof raw === "string") value = raw;
    else if (raw && typeof raw === "object") {
      if (typeof raw.name === "string") name = raw.name.trim();
      if (typeof raw.uri === "string") value = fileUriToPath(raw.uri);
      else if (typeof raw.path === "string") value = raw.path;
    }
    if (!value) continue;
    if (value === "~" || value.startsWith("~/") || value.startsWith("~\\")) {
      if (!machine) value = joinPath(home(), value.slice(2));
    } else if (!isAbsolutePath(value)) {
      value = joinPath(base, value);
    }
    const norm = normalizePath(value);
    if (!norm.key || keys.has(norm.key)) continue;
    keys.add(norm.key);
    let label = name || baseName(norm.path) || norm.path;
    if (names.has(label)) {
      let n = 2;
      while (names.has(`${label} (${n})`)) n++;
      label = `${label} (${n})`;
    }
    names.add(label);
    folders.push({ key: norm.key, name: label, path: norm.path });
  }
  return folders;
}

async function listDirExec(root, machine) {
  try {
    const r = await exec("sh", ["-c", 'ls -1A -- "$1"', "sh", root], { on: machine, timeout: 8000 });
    if (r.code === 0) return r.stdout.split(/\r?\n/).filter(Boolean);
  } catch {}
  try {
    const escaped = root.replace(/'/g, "''");
    const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
      `Get-ChildItem -Force -Name -LiteralPath '${escaped}'`], { on: machine, timeout: 8000 });
    if (r.code === 0) return r.stdout.split(/\r?\n/).filter(Boolean);
  } catch {}
  return null;
}

async function listDir(root, machine) {
  if (!machine) {
    try {
      const entries = await fs.readdir(root, { withFileTypes: true });
      return entries.map(e => e.name);
    } catch {}
  }
  return listDirExec(root, machine);
}

export async function detectWorkspace(root, machine = null) {
  const at = Date.now();
  if (!root) return { kind: null, file: null, filePath: null, folders: [], at };
  const entries = await listDir(root, machine);
  if (!entries) return { kind: null, file: null, filePath: null, folders: [], at };
  const workspaceFiles = entries.filter(n => /\.code-workspace$/i.test(n));
  if (workspaceFiles.length) {
    const rootName = baseName(root).toLowerCase();
    workspaceFiles.sort((a, b) => {
      const am = a.slice(0, -15).toLowerCase() === rootName ? 0 : 1;
      const bm = b.slice(0, -15).toLowerCase() === rootName ? 0 : 1;
      return am - bm || a.localeCompare(b);
    });
    const file = workspaceFiles[0];
    const filePath = joinPath(root, file);
    let text = null;
    try { text = await readTextFile(filePath, { on: machine }); } catch {}
    if (text != null) {
      const folders = parseWorkspaceFolders(text, filePath, machine);
      return { kind: "multi", file, filePath, folders, at };
    }
  }
  if (entries.some(n => n === ".vscode")) return { kind: "single", file: null, filePath: null, folders: [], at };
  return { kind: null, file: null, filePath: null, folders: [], at };
}
