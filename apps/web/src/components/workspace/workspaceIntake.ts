/** The user's chosen files and project inboxes stay local to this installation. */
export type ReviewItem = {
  id: string;
  environmentId: string;
  filename: string;
  title: string;
  contents: string;
  excerpt: string;
  origin: string;
  sourceUrl?: string;
  task?: string;
  suggestedProject?: string;
  acceptedPath?: string;
  status: "pending" | "added" | "dismissed";
  firstSeen: number;
};

export const MAX_INTAKE_BYTES = 512 * 1024;
export const acceptsIntakeFile = (name: string) => /\.(?:txt|md|srt|vtt|eml|ics|json)$/i.test(name);

function firstTextLine(text: string): string {
  return (
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? ""
  );
}

function httpLink(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") return url.href;
  } catch {
    /* A connector can also supply an offline source. */
  }
  return undefined;
}

export async function makeReviewItem(
  environmentId: string,
  filename: string,
  contents: string,
  origin: string,
  suggestedProject?: string,
): Promise<ReviewItem> {
  if (
    !acceptsIntakeFile(filename) ||
    !contents.trim() ||
    contents.includes("\0") ||
    new TextEncoder().encode(contents).length > MAX_INTAKE_BYTES
  ) {
    throw new Error("Choose a nonempty text source up to 512 KB.");
  }
  let excerpt = contents.trim();
  let title = filename;
  let task: string | undefined;
  let sourceUrl: string | undefined;
  if (/\.workspace\.json$/i.test(filename)) {
    const record: unknown = JSON.parse(contents);
    if (
      !record ||
      typeof record !== "object" ||
      !("excerpt" in record) ||
      typeof record.excerpt !== "string" ||
      !record.excerpt.trim()
    ) {
      throw new Error("A Workspace suggestion needs a source excerpt.");
    }
    excerpt = record.excerpt.trim();
    if ("title" in record && typeof record.title === "string") title = record.title.trim() || title;
    if ("task" in record && typeof record.task === "string") task = record.task.trim() || undefined;
    if ("sourceUrl" in record) sourceUrl = httpLink(record.sourceUrl);
  } else if (/\.eml$/i.test(filename)) {
    const [headers, ...body] = contents.split(/\r?\n\r?\n/);
    title = headers?.match(/^Subject:\s*(.+)$/im)?.[1]?.trim() || title;
    excerpt = body.join("\n\n").trim() || contents.trim();
  } else if (/\.ics$/i.test(filename)) {
    title = contents.match(/^SUMMARY(?:;[^:\r\n]+)?:([^\r\n]+)/im)?.[1]?.trim() || title;
  } else if (/\.md$/i.test(filename)) {
    title = contents.match(/^#\s+(.+)$/m)?.[1]?.trim() || title;
  }
  if (!task) {
    const actionLine = excerpt.match(
      /^(?:[-*]\s*)?(?:action item|todo|follow[- ]?up|task)\s*:\s*(.+)$/im,
    )?.[1];
    task = actionLine ? firstTextLine(actionLine).slice(0, 450) : undefined;
  }
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify([environmentId, origin, filename, contents])),
  );
  const id = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
  return {
    id,
    environmentId,
    filename,
    title: title.slice(0, 200),
    contents,
    excerpt: excerpt.slice(0, 2400),
    origin,
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(task ? { task: task.slice(0, 450) } : {}),
    ...(suggestedProject ? { suggestedProject } : {}),
    status: "pending",
    firstSeen: Date.now(),
  };
}

let opening: Promise<IDBDatabase> | undefined;
function database(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("workspace-review", 1);
    request.onupgradeneeded = () => {
      request.result
        .createObjectStore("items", { keyPath: "id" })
        .createIndex("environment", "environmentId");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = undefined;
      reject(request.error);
    };
  });
  return opening;
}

export async function reviewItems(environmentId: string): Promise<ReviewItem[]> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db
      .transaction("items")
      .objectStore("items")
      .index("environment")
      .getAll(environmentId);
    request.onsuccess = () =>
      resolve((request.result as ReviewItem[]).sort((a, b) => b.firstSeen - a.firstSeen));
    request.onerror = () => reject(request.error);
  });
}

export async function saveReviewItem(item: ReviewItem, onlyIfNew = false): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("items", "readwrite");
    const store = tx.objectStore("items");
    if (onlyIfNew) {
      const existing = store.getKey(item.id);
      existing.onsuccess = () => {
        if (!existing.result) store.add(item);
      };
    } else {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("Could not save review item."));
  });
}

export function suggestedProjectId(
  item: ReviewItem,
  projects: ReadonlyArray<{ id: string; title: string }>,
): string {
  if (projects.some((p) => p.id === item.suggestedProject)) return item.suggestedProject!;
  const haystack = (item.title + "\n" + item.excerpt).toLowerCase();
  const matching = projects.filter(
    (p) => p.title.trim().length >= 4 && haystack.includes(p.title.trim().toLowerCase()),
  );
  return matching.length === 1 ? matching[0]!.id : "";
}
