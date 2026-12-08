// @effect-diagnostics nodeBuiltinImport:off - recognizes the small files created in project folders.
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

const ICON_BACKGROUNDS = [
  "#dc2626",
  "#ea580c",
  "#d97706",
  "#16a34a",
  "#059669",
  "#0d9488",
  "#0891b2",
  "#0284c7",
  "#2563eb",
  "#4f46e5",
  "#7c3aed",
  "#9333ea",
  "#c026d3",
  "#db2777",
  "#e11d48",
] as const;

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// ProjectFaviconResolver finds assets/icon.svg on every clone.
export function namedProjectIconSvg(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const initials =
    words
      .slice(0, 2)
      .map((word) => Array.from(word)[0] ?? "")
      .join("")
      .toUpperCase() ||
    Array.from(name.trim())[0] ||
    "?";
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  const background = ICON_BACKGROUNDS[hash % ICON_BACKGROUNDS.length];
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">`,
    `  <rect width="64" height="64" rx="14" fill="${background}"/>`,
    `  <text x="32" y="32" dy="0.35em" text-anchor="middle" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="${initials.length > 1 ? 26 : 32}" font-weight="600" fill="#ffffff">${escapeXml(initials)}</text>`,
    `</svg>`,
    "",
  ].join("\n");
}

const originalFolderGuide = [
  "Workspace displays documents you are writing in `docs/`, reference material in `sources/`, and agent-created files in `artifacts/`.",
  "Place proposed sources and follow-ups in `inbox/` for review.",
].join("\n\n");

export const workspaceFolderGuide =
  "Files and folders in the project root appear in Context. " + originalFolderGuide;
const folderGuides = [workspaceFolderGuide, originalFolderGuide];

export function namedProjectReadme(name: string, guide = workspaceFolderGuide): string {
  return [
    `<img src="assets/icon.svg" width="64" height="64" alt="">`,
    "",
    `# ${name}`,
    "",
    guide,
    "",
  ].join("\n");
}

// Only inspect the small regular files that match the app's scaffold names. An edited
// guide, a custom project icon, and the other contents of assets/ are user material.
async function readScaffoldCandidate(file: string): Promise<string | undefined> {
  const handle = await NodeFSP.open(
    file,
    NodeFS.constants.O_RDONLY |
      (NodeFS.constants.O_NOFOLLOW ?? 0) |
      (NodeFS.constants.O_NONBLOCK ?? 0),
  ).catch(() => undefined);
  if (!handle) return undefined;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 4096) return undefined;
    const bytes = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    return bytesRead === stat.size ? bytes.toString("utf8", 0, bytesRead) : undefined;
  } finally {
    await handle.close();
  }
}

export async function isWorkspaceScaffoldEntry(
  root: string,
  relativePath: string,
): Promise<boolean> {
  if (
    relativePath !== "README.md" &&
    relativePath !== "assets" &&
    relativePath !== "assets/icon.svg"
  )
    return false;
  const readme = await readScaffoldCandidate(NodePath.join(root, "README.md"));
  if (relativePath === "README.md" && folderGuides.some((guide) => readme === guide + "\n"))
    return true;
  const name = readme?.match(/^# (.+)$/m)?.[1];
  if (!name || !folderGuides.some((guide) => readme === namedProjectReadme(name, guide)))
    return false;
  if (relativePath === "README.md") return true;
  const assets = NodePath.join(root, "assets");
  if (!(await NodeFSP.lstat(assets).catch(() => undefined))?.isDirectory()) return false;
  if (relativePath === "assets") {
    const dir = await NodeFSP.opendir(assets);
    for await (const entry of dir) {
      if (!entry.name.startsWith(".") && entry.name !== "icon.svg") return false;
    }
  }
  return (
    (await readScaffoldCandidate(NodePath.join(assets, "icon.svg"))) === namedProjectIconSvg(name)
  );
}
