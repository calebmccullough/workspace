// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  projectFileBucket,
  type ProjectEntry,
  type ProjectListEntriesResult,
} from "@t3tools/contracts";
import { isNetworkPath } from "@t3tools/shared/path";
import { isWorkspaceScaffoldEntry } from "../project/workspaceScaffold.ts";

const ENTRY_LIMIT = 4000;
const PREFIX_BYTES = 4096;
const titleCache = new Map<string, { modified: number; size: number; title?: string }>();

async function markdownTitle(filename: string) {
  const stat = await NodeFSP.lstat(filename);
  if (!stat.isFile()) return;
  const cached = titleCache.get(filename);
  if (cached?.modified === stat.mtimeMs && cached.size === stat.size) return cached.title;
  const handle = await NodeFSP.open(
    filename,
    NodeFS.constants.O_RDONLY |
      (NodeFS.constants.O_NOFOLLOW ?? 0) |
      (NodeFS.constants.O_NONBLOCK ?? 0),
  );
  try {
    if (!(await handle.stat()).isFile()) return;
    const bytes = Buffer.alloc(Math.min(PREFIX_BYTES, stat.size));
    const { bytesRead } = await handle.read(bytes);
    const prefix = bytes.toString("utf8", 0, bytesRead).replace(/^\uFEFF/u, "");
    const title = prefix
      .match(/^#[ \t]+([^\r\n]+)(?:\r?$)/mu)?.[1]
      ?.replace(/\s+#+\s*$/u, "")
      .trim()
      .slice(0, 240);
    if (titleCache.size >= ENTRY_LIMIT) titleCache.delete(titleCache.keys().next().value!);
    titleCache.set(filename, {
      modified: stat.mtimeMs,
      size: stat.size,
      ...(title ? { title } : {}),
    });
    return title;
  } finally {
    await handle.close();
  }
}

/** One bounded walk for groups and type counts. Symlinked folders require an explicit user open. */
export async function listWorkspaceContext(cwd: string): Promise<ProjectListEntriesResult> {
  const root = await NodeFSP.realpath(cwd);
  const directories = [""];
  const entries: ProjectEntry[] = [];
  let truncated = false;
  let inspected = 0;
  for (let index = 0; index < directories.length; index++) {
    const parent = directories[index]!;
    const full = NodePath.join(root, parent);
    // Never descend through a folder replaced with a symlink after it was enumerated.
    if ((await NodeFSP.realpath(full).catch(() => null)) !== full) continue;
    const directory = await NodeFSP.opendir(full).catch((error: unknown) => {
      if (!parent) throw error;
      truncated = true;
      return null;
    });
    if (!directory) continue;
    for await (const child of directory) {
      if (++inspected > ENTRY_LIMIT) return { entries, truncated: true };
      const path = parent ? parent + "/" + child.name : child.name;
      if (path !== "sources" && projectFileBucket(path) !== "sources") continue;
      if (await isWorkspaceScaffoldEntry(root, path).catch(() => false)) continue;
      if (child.isDirectory()) {
        directories.push(path);
        if (path !== "sources") entries.push({ path, kind: "directory" });
      } else if (child.isFile()) {
        if (path === "sources") continue;
        const title = /\.(md|markdown)$/i.test(path)
          ? await markdownTitle(NodePath.join(root, path)).catch(() => undefined)
          : undefined;
        entries.push({ path, kind: "file", ...(title ? { displayTitle: title } : {}) });
      } else if (child.isSymbolicLink()) {
        const target = await NodeFSP.realpath(NodePath.join(full, child.name)).catch(() => null);
        if (!target || isNetworkPath(target) || target.split(NodePath.sep).includes(".git"))
          continue;
        const kind = await NodeFSP.stat(target).catch(() => null);
        if (kind?.isFile() && path !== "sources") entries.push({ path, kind: "file" });
        if (kind?.isDirectory() && target !== full && !full.startsWith(target + NodePath.sep))
          entries.push({ path, kind: "directory", browseOnly: true });
      }
    }
  }
  return { entries, truncated };
}
