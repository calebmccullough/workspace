import { EnvironmentId, type AssetResource } from "@t3tools/contracts";
import { useState, type ReactNode } from "react";
import { userEvent } from "vite-plus/test/browser";
import WorkspaceDraftEditor from "./draft/WorkspaceDraftEditor";
import { getSyntaxHighlighterPromise } from "~/lib/syntaxHighlighting";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import WorkspaceFileStage from "./WorkspaceFileStage";
import "~/index.css";

const { download, signedUrl, readProjectFile } = vi.hoisted(() => ({
  download: vi.fn(),
  readProjectFile:
    vi.fn<typeof import("~/components/files/projectFilesQueryState").useProjectFileQuery>(),
  signedUrl: vi.fn<(resource: AssetResource | null) => Promise<string | null>>(),
}));
const refreshers = new WeakMap<AssetResource, () => Promise<string | null>>();
vi.mock(import("~/assets/assetUrls"), async (original) => ({
  ...(await original()),
  useAssetUrlRefresh: (_environmentId, resource) => {
    if (!resource) return async () => null;
    let refresh = refreshers.get(resource);
    if (!refresh) refreshers.set(resource, (refresh = () => signedUrl(resource)));
    return refresh;
  },
}));
vi.mock(import("~/components/files/useFileDownload"), () => ({
  useFileDownload: () => download,
}));

vi.mock(import("~/components/files/projectFilesQueryState"), async (original) => ({
  ...(await original()),
  useProjectFileQuery: readProjectFile,
}));

// Keep the real source renderer while avoiding a cold highlighter worker pool in the test browser.
vi.mock(import("~/components/DiffWorkerPoolProvider"), () => ({
  DiffWorkerPoolProvider: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));

const cwd = "/work/promoted-chat";
function stage(path: string, revealLine: number | null = null, revealRequestId = 0) {
  return (
    <div style={{ height: 560, width: 760 }}>
      <WorkspaceFileStage
        environmentId={EnvironmentId.make("workspace-preview")}
        cwd={cwd}
        path={path}
        revision="1"
        revealLine={revealLine}
        revealRequestId={revealRequestId}
        canWrite
        onMove={() => undefined}
        moveLabels={{
          docs: "Move to Drafts",
          sources: "Move to Context",
          artifacts: "Move to Artifacts",
        }}
      />
    </div>
  );
}

it.each([
  ["index.csv", "date,headline\n2026-10-01,Archived headline", "Archived headline"],
  ["archive/day-one.md", "# Archived heading", "Archived heading"],
  ["sources/reference.tsv", "topic\tpages\nReference\t12", "Reference"],
])("reads and downloads the project file at %s", async (path, contents, expected) => {
  const blobUrl = URL.createObjectURL(new Blob([contents]));
  try {
    signedUrl.mockImplementation(async (resource) => {
      // File bytes for ordinary text are available with a download grant, not an inline media grant.
      expect(resource).toEqual({
        _tag: "draft-workspace-file",
        cwd,
        path,
        disposition: "attachment",
      });
      return blobUrl;
    });
    await using screen = await render(stage(path));
    await expect.element(screen.getByText(expected, { exact: true }).first()).toBeVisible();
    await screen.getByRole("button", { name: "Download file" }).click();
    expect(download).toHaveBeenLastCalledWith(cwd, path);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
});

it("opens both sheets of a legacy Excel file in the project reader", async () => {
  const url = new URL("../../../test/fixtures/spreadsheets/two-sheets.xls", import.meta.url).href;
  signedUrl.mockResolvedValue(url);
  await using screen = await render(stage("archive/two-sheets.xls"));
  await expect.element(screen.getByText("North", { exact: true })).toBeVisible();
  await screen.getByRole("button", { name: "Next sheet" }).click();
  await expect.element(screen.getByText("Second sheet", { exact: true })).toBeVisible();
});

it("reveals the requested Markdown line and restores the document when opened normally", async () => {
  await getSyntaxHighlighterPromise("markdown");
  const path = "archive/report.md";
  const contents = Array.from({ length: 150 }, (_, i) =>
    i === 0 ? "# Archive report" : `Line ${i + 1}`,
  ).join("\n");
  const blobUrl = URL.createObjectURL(new Blob([contents]));
  signedUrl.mockResolvedValue(blobUrl);
  readProjectFile.mockReturnValue({
    data: { contents, relativePath: path, byteLength: contents.length, truncated: false },
    readError: null,
    error: null,
    isNotFile: false,
    isFile: true,
    isPending: false,
    refresh: () => {},
  });
  try {
    await using screen = await render(stage(path, 84, 1));
    const highlighted = (line: number) =>
      document
        .querySelector("diffs-container")
        ?.shadowRoot?.querySelector(`[data-file-link-reveal][data-line="${line}"]`);
    await vi.waitFor(() => expect(highlighted(84)?.textContent).toContain("Line 84"));
    await screen.rerender(stage(path, 27, 2));
    await vi.waitFor(() => expect(highlighted(27)?.textContent).toContain("Line 27"));
    await screen.rerender(stage(path));
    await expect.element(screen.getByRole("heading", { name: "Archive report" })).toBeVisible();
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
});

it("links selected draft text with Command-K and round-trips untouched Markdown through undo", async () => {
  const original =
    "\uFEFF---\r\ntitle: Archive\r\n---\r\n\r\n\r\nArchive notes\r\n\r\n![Plate](plate.jpg)\r\n";
  const save = vi.fn<(value: string) => void>();
  function Draft() {
    const [contents, setContents] = useState(original);
    return (
      <WorkspaceDraftEditor
        contents={contents}
        editable
        pending={false}
        onChange={(value) => {
          save(value);
          setContents(value);
        }}
      />
    );
  }
  await using screen = await render(<Draft />);
  const editor = screen.getByRole("textbox", { name: "Draft text" }).element();
  const select = () => {
    editor.focus();
    const paragraph = [...editor.querySelectorAll("p")].find(
      (p) => p.textContent === "Archive notes",
    )!;
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  };
  select();
  await userEvent.keyboard("{Meta>}k{/Meta}");
  const url = screen.getByRole("textbox", { name: "URL" });
  await url.fill("https://example.com/archive");
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("link", { name: "Archive notes" })).toBeVisible();
  expect(save).toHaveBeenLastCalledWith(
    original.replace("Archive notes", "[Archive notes](https://example.com/archive)"),
  );
  await screen.getByRole("button", { name: "Undo" }).click();
  expect(save).toHaveBeenLastCalledWith(original);
  await screen.getByRole("button", { name: "Redo" }).click();
  await expect.element(screen.getByRole("link", { name: "Archive notes" })).toBeVisible();
});

it("writes heading, emphasis, list and quote changes as Markdown", async () => {
  const save = vi.fn<(value: string) => void>();
  await using screen = await render(
    <WorkspaceDraftEditor contents={"First line\n"} editable pending={false} onChange={save} />,
  );
  const editor = screen.getByRole("textbox", { name: "Draft text" }).element();
  for (const [tool, expected] of [
    ["Bold", "**First line**\n"],
    ["Italic", "*First line*\n"],
    ["Heading", "## First line\n"],
    ["List", "- First line\n"],
    ["Quote", "> First line\n"],
  ] as const) {
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor.querySelector("p")!);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    await screen.getByRole("button", { name: tool, exact: true }).click();
    expect(save).toHaveBeenLastCalledWith(expected);
    await screen.getByRole("button", { name: "Undo" }).click();
  }
});
