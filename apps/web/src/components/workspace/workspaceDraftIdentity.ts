import { projectFileBucket } from "@t3tools/contracts";

/** A Markdown file becomes a writing document when it belongs to the project's Drafts folder. */
export function isWorkspaceDraft(path: string): boolean {
  return projectFileBucket(path) === "docs" && /\.(?:md|markdown)$/i.test(path);
}

export function workspaceDocumentTitle(path: string): string {
  const filename = path.slice(path.lastIndexOf("/") + 1);
  return isWorkspaceDraft(path) ? filename.replace(/\.(?:md|markdown)$/i, "") : filename;
}
