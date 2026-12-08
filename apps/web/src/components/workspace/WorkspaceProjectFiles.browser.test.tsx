import { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { WorkspaceProjectFiles } from "./WorkspaceProjectFiles";
import { useWorkspacePanel, emptyWorkspaceTabs } from "./workspaceOrganization";
import { isWorkspaceDraft } from "./workspaceDraftIdentity";
import "~/index.css";

vi.mock(import("./WorkspaceFileStage"), () => ({
  default: ({ path }) =>
    isWorkspaceDraft(path) ? <textarea aria-label="Draft body" /> : <article>{path}</article>,
}));

vi.mock(import("~/components/files/projectFilesQueryState"), async (original) => ({
  ...(await original()),
  useProjectEntriesQuery: (_environmentId, _cwd, directory) => ({
    data: {
      entries:
        directory === ""
          ? [
              { kind: "file", path: "Article.md" },
              { kind: "file", path: "Ledger.csv" },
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
function ProjectView({ width = 900 }: { width?: number }) {
  const tabs = useWorkspacePanel((s) => s.tabs[folder] ?? emptyWorkspaceTabs);
  const select = useWorkspacePanel((state) => state.select);
  const close = useWorkspacePanel((state) => state.closeTab);
  const toggleSplit = useWorkspacePanel((state) => state.toggleSplit);
  return (
    <div style={{ width, height: 600 }}>
      <WorkspaceProjectFiles
        cwd={folder}
        environmentId={EnvironmentId.make("local-test")}
        projectName="Test workspace"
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
