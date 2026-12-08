import type { ProjectEntry } from "@t3tools/contracts";
import { workspaceWebPageIdentity } from "./workspaceWebPageIdentity";

export const contextTypes = ["web", "data", "document", "image", "media", "other"] as const;
export type ContextType = (typeof contextTypes)[number];
export type ContextArrangement = "folder" | "type" | "title";

export type ContextItem = {
  path: string;
  title: string;
  type: ContextType;
  extension: string;
  domain?: string;
};

export interface ContextGroup {
  id: string;
  title: string;
  items: ContextItem[];
  folders: ContextGroup[];
  count: number;
  browseOnly?: boolean;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

function toItem(entry: ProjectEntry): ContextItem {
  const name = nameOf(entry.path);
  const page = workspaceWebPageIdentity(entry.path);
  if (page)
    return { path: entry.path, title: page.title, type: "web", domain: page.domain, extension: "" };
  const ext = name.match(/\.([a-z\d]{1,12})$/i)?.[1]?.toLowerCase() ?? "";
  const type = /^(csv|tsv|xlsx?|xlsm|ods|json|jsonl|numbers|parquet)$/.test(ext)
    ? "data"
    : /^(png|jpe?g|gif|svg|avif|webp|heic|tiff?|bmp|ico)$/.test(ext)
      ? "image"
      : /^(mp[34]|m4[av]|wav|webm|ogg|flac|mov|avi)$/.test(ext)
        ? "media"
        : /^(md|markdown|txt|pdf|docx?|pptx?|rtf|od[tp]|epub|html?|pages)$/.test(ext)
          ? "document"
          : "other";
  return {
    path: entry.path,
    title: entry.displayTitle ?? name,
    type,
    extension: ext.toUpperCase(),
  };
}

export function contextListing(
  entries: ReadonlyArray<ProjectEntry>,
  topics: Readonly<Record<string, string | null>>,
  arrangement: ContextArrangement,
  filter: ContextType | null,
) {
  const counts: Record<ContextType, number> = {
    web: 0,
    data: 0,
    document: 0,
    image: 0,
    media: 0,
    other: 0,
  };
  const root: ContextGroup = { id: "", title: "", items: [], folders: [], count: 0 };
  const groups = new Map<string, ContextGroup>([["", root]]);
  function group(id: string, title: string, parent: ContextGroup) {
    let found = groups.get(id);
    if (!found) {
      found = { id, title, items: [], folders: [], count: 0 };
      groups.set(id, found);
      parent.folders.push(found);
    }
    return found;
  }
  function folder(path: string): ContextGroup {
    if (!path || path === "sources") return root;
    return group(path, nameOf(path), folder(parentOf(path)));
  }
  const occupied = new Set(entries.map((entry) => parentOf(entry.path)));
  for (const entry of entries) {
    if (entry.kind === "directory") {
      if (
        arrangement === "folder" &&
        (entry.browseOnly || (!filter && !occupied.has(entry.path)))
      ) {
        const linked =
          entry.path === "sources" ? group("sources", "sources", root) : folder(entry.path);
        if (entry.browseOnly) linked.browseOnly = true;
      }
      continue;
    }
    const item = toItem(entry);
    counts[item.type]++;
    if (filter && item.type !== filter) continue;
    const topic = topics[item.path];
    const target =
      arrangement === "type"
        ? group("type:" + item.type, item.type, root)
        : arrangement === "title"
          ? root
          : topic
            ? group("topic:" + topic, topic, root)
            : folder(parentOf(entry.path));
    target.items.push(item);
  }
  function finalize(g: ContextGroup): number {
    g.items.sort((a, b) => collator.compare(a.title, b.title) || collator.compare(a.path, b.path));
    g.folders.sort((a, b) => collator.compare(a.title, b.title) || collator.compare(a.id, b.id));
    g.count = g.items.length + g.folders.reduce((sum, f) => sum + finalize(f), 0);
    return g.count;
  }
  finalize(root);
  return { root, counts, total: Object.values(counts).reduce((sum, n) => sum + n, 0) };
}

const accents = ["#9454a7", "#33758a", "#546b98", "#935a72", "#667a42", "#7156b4"] as const;
export function contextGroupColor(id: string) {
  if (!id) return "var(--muted-foreground)";
  const hash = Array.from(id).reduce((sum, c) => (Math.imul(31, sum) + c.charCodeAt(0)) | 0, 0);
  return accents[(hash >>> 0) % accents.length] ?? accents[0];
}
