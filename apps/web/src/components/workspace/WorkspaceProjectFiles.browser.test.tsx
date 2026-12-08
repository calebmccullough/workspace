import { WorkspaceFileBucket } from "./WorkspaceFileTree";
import { contextListing } from "./workspaceContextModel";
import type { ComponentProps } from "react";
import { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { WorkspaceProjectFiles } from "./WorkspaceProjectFiles";
import { useWorkspacePanel, emptyWorkspaceTabs } from "./workspaceOrganization";
import { isWorkspaceDraft } from "./workspaceDraftIdentity";
import "~/index.css";

vi.mock(import("./WorkspaceFileStage"), () => ({
  default: ({ path, headerAction }) =>
    isWorkspaceDraft(path) ? (
      <textarea aria-label="Draft body" />
    ) : (
      <article>
        {headerAction}
        {path}
      </article>
    ),
}));

vi.mock(import("~/components/files/projectFilesQueryState"), async (original) => ({
  ...(await original()),
  useProjectEntriesQuery: (_environmentId, _cwd, directory, _revision, _resolve, options) => ({
    data: {
      entries:
        directory === ""
          ? [
              { kind: "file", path: "Article.md" },
              { kind: "file", path: "Ledger.csv" },
              ...(options?.workspaceContext
                ? [
                    {
                      kind: "file" as const,
                      path: "sources/Press/Port survey — example.org.webpage.html",
                    },
                    {
                      kind: "file" as const,
                      path: "archive/year/records.md",
                      displayTitle: "Harbor report",
                    },
                  ]
                : []),
            ]
          : [],
      truncated: false,
    },
    error: null,
    isPending: false,
    refresh: () => {},
  }),
}));

const folder = "/test/writing";
function ProjectView({
  width = 900,
  browser,
}: {
  width?: number;
  browser?: ComponentProps<typeof WorkspaceProjectFiles>["browser"];
}) {
  const tabs = useWorkspacePanel((s) => s.tabs[folder] ?? emptyWorkspaceTabs);
  const select = useWorkspacePanel((state) => state.select);
  const close = useWorkspacePanel((state) => state.closeTab);
  const toggleSplit = useWorkspacePanel((state) => state.toggleSplit);
  return (
    <div style={{ width, height: 600 }}>
      <WorkspaceProjectFiles
        cwd={folder}
        environmentId={EnvironmentId.make("local-test")}
        browser={browser}
        writing={tabs.split || isWorkspaceDraft(tabs.selectedPath ?? "")}
        tabs={tabs}
        onSelectPath={(path) => select(folder, path)}
        onClosePath={(path) => close(folder, path)}
        onToggleSplit={() => toggleSplit(folder)}
      />
    </div>
  );
}

it("keeps the draft mounted when opening, changing and closing a reference beside it", async () => {
  useWorkspacePanel.setState({ tabs: {} });
  useWorkspacePanel.getState().select(folder, "docs/Article.md");
  await using screen = await render(<ProjectView />);
  const editor = screen.getByRole("textbox", { name: "Draft body" });
  await editor.fill("My draft");
  const original = editor.element();
  const nav = screen.getByRole("navigation", { name: "Project folders" });
  await expect.element(nav).toBeVisible();
  const grip = nav.getByRole("separator", { name: "Resize project folders" }).element();
  const beforeWidth = nav.element().getBoundingClientRect().width;
  grip.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  await expect.poll(() => nav.element().getBoundingClientRect().width).toBe(beforeWidth + 16);
  grip.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  await expect.element(screen.getByRole("tab", { name: "Article", exact: true })).toBeVisible();
  await screen.getByRole("button", { name: "Split view" }).click();
  const choose = screen.getByRole("region", { name: "Choose source" });
  await choose.getByRole("button", { name: "Article.md" }).click();
  const first = screen.getByRole("tabpanel", { name: "Article.md", exact: true });
  const draft = screen.getByRole("tabpanel", { name: "Article", exact: true });
  await expect.element(first).toBeVisible();
  const left = draft.element().getBoundingClientRect();
  const right = first.element().getBoundingClientRect();
  expect(right.left).toBeGreaterThanOrEqual(left.right - 1);
  expect(right.top).toBe(left.top);
  await first.getByRole("button", { name: "Choose source" }).click();
  await choose.getByRole("button", { name: "Ledger.csv" }).click();
  const second = screen.getByRole("tabpanel", { name: "Ledger.csv" });
  await expect.element(second).toBeVisible();
  await screen.rerender(<ProjectView width={500} />);
  await expect.element(nav).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Toggle project folders" }).click();
  await expect.element(nav).toBeVisible();
  await nav.getByRole("button", { name: "Close" }).click();
  await expect.element(nav).not.toBeInTheDocument();
  expect(second.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    draft.element().getBoundingClientRect().bottom - 1,
  );
  await screen.getByRole("button", { name: "Split view" }).click();
  await expect.element(draft).toBeVisible();
  expect(editor.element()).toBe(original);
  await expect.element(editor).toHaveValue("My draft");
  await screen.getByRole("button", { name: "Split view" }).click();
  await expect.element(second).toBeVisible();
});

it("keeps the same draft and saved page when the browser occupies the source pane", async () => {
  useWorkspacePanel.setState({ tabs: {} });
  const panel = useWorkspacePanel.getState();
  panel.select(folder, "docs/Article.md");
  const source = "sources/Port survey — example.org.webpage.html";
  panel.select(folder, source);
  panel.toggleSplit(folder);
  const browser = { open: false, setButton: vi.fn(), setPanel: vi.fn(), close: vi.fn() };
  await using screen = await render(<ProjectView browser={browser} />);
  const editor = screen.getByRole("textbox", { name: "Draft body" }).element();
  const page = screen.getByRole("tabpanel", { name: "Port survey" });
  const original = page.element();
  await screen.rerender(<ProjectView browser={{ ...browser, open: true }} />);
  const live = screen.getByRole("region", { name: "Browser" });
  await expect.element(live).toBeVisible();
  expect(live.element().getBoundingClientRect().x).toBeGreaterThan(
    editor.getBoundingClientRect().x,
  );
  expect(original.hasAttribute("hidden")).toBe(true);
  await screen.getByRole("tab", { name: "Port survey" }).click();
  expect(browser.close).toHaveBeenCalledOnce();
  await screen.rerender(<ProjectView browser={browser} />);
  await expect.element(page).toBeVisible();
  expect(page.element()).toBe(original);
  expect(screen.getByRole("textbox", { name: "Draft body" }).element()).toBe(editor);
});

it("counts nested Context sources and groups them by topic, file type or title", () => {
  const entries = [
    { path: "archive/year/report.md", kind: "file", displayTitle: "Harbor report" },
    { path: "sources/poll.csv", kind: "file" },
    { path: "sources/Port survey — example.org.webpage.html", kind: "file" },
    { path: "sources/port.png", kind: "file" },
  ] as const;
  const assignments = {
    "archive/year/report.md": "Coverage",
    "sources/Port survey — example.org.webpage.html": "Coverage",
  };
  const all = contextListing(entries, assignments, "folder", null);
  expect(all.total).toBe(4);
  expect(all.counts.web).toBe(1);
  expect(all.root.folders.find((f) => f.title === "Coverage")?.items.map((i) => i.title)).toEqual([
    "Harbor report",
    "Port survey",
  ]);
  const filtered = contextListing(entries, assignments, "type", "web");
  expect(filtered.root.folders[0]?.items[0]?.domain).toBe("example.org");
  expect(filtered.root.count).toBe(1);
  expect(filtered.counts.document).toBe(1);
  expect(contextListing(entries, {}, "folder", null).root.folders[0]?.folders[0]?.id).toBe(
    "archive/year",
  );
  expect(contextListing(entries, assignments, "title", null).root.folders).toEqual([]);
});

it("renders context as source cards, filters across folders and keeps each source openable", async () => {
  const open = vi.fn();
  await using screen = await render(
    <WorkspaceFileBucket
      environmentId={EnvironmentId.make("local-test")}
      cwd={folder}
      revision="1"
      selected={null}
      revealDirectory={null}
      onSelect={open}
      bucket="sources"
      label="Context"
      root={[]}
      rootTruncated={false}
      canWrite={false}
      busy={false}
    />,
  );
  await expect.element(screen.getByText("Harbor report", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("example.org", { exact: true })).toBeVisible();
  const webpages = screen.getByRole("button", { name: "Web pages", exact: true });
  await webpages.click();
  await expect.element(screen.getByText("Harbor report", { exact: true })).not.toBeInTheDocument();
  await screen
    .getByRole("button", {
      name: "sources/Press/Port survey — example.org.webpage.html",
      exact: true,
    })
    .click();
  expect(open).toHaveBeenCalledWith("sources/Press/Port survey — example.org.webpage.html");
  await webpages.click();
  await screen.getByRole("button", { name: "Sort", exact: true }).click();
  await screen.getByRole("menuitemradio", { name: "By title", exact: true }).click();
  await expect.element(screen.getByText("Harbor report", { exact: true })).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "archive/year", exact: true }))
    .not.toBeInTheDocument();
});
