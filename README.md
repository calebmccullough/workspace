# Workspace

Workspace is a standalone Electron app for projects that combine writing, reference material and AI conversations. This fork of [T3 Code](https://github.com/pingdotgg/t3code) uses its native threads, streaming, providers and project folders. The desktop app runs its own local server.

## Working in Workspace

Open Home to start a Quick Chat. Group projects into workspaces such as **Fact Checks** or **AI Projects**. Click a project to return to its Main chat. **Open Project & Files** puts Drafts, Context and Artifacts alongside that conversation. A Quick Chat can become a project and carry its thread and files with it.

The project page has a file navigator, tabbed reader and native chat. Open a file from chat or the navigator to read it there. A file or folder copied into the chat’s working folder appears in **Context**, alongside the contents of `sources/`. Promotion preserves paths, including nested folders. `docs/` holds **Drafts** and `artifacts/` holds **Artifacts**. Changes on disk appear while the navigator is open. **Open in Finder** opens that same folder. Journalism tools use the **Sources** label for Context.

Drafts open in a dedicated writing view with a formatting toolbar, a word count and an optional source beside the draft. The project shows the draft title and a feather icon. Its backing file stays readable Markdown under `docs/`. Use **⌘K** to insert or edit a link and **⌥⌘P** to search commands on macOS.

In **Context**, filter by file type or use **Sort** to browse by group, title or type. A row’s group menu lets you put a page and local files under the same topic while keeping their paths. **Add → Web page** saves a local copy of a public page with its available styles and images. Open the saved copy in the reader, or use **Open in browser** for the live site. **Browser** in the project tab bar opens the thread’s live T3 browser in the source pane. Click it again to return to the saved source. Project file tabs and the draft/source split are remembered on this device.

The reader displays Markdown, tables, office documents, code, text, PDFs, images and media. It can open a file in the host file manager or download the original. HTML artifacts can run locally in a sandbox.

## Review incoming material

Open **Review inbox** to import a text email export, calendar item, transcript, Slack JSON export or Markdown file. Inspect the excerpt, choose a project, and add the original to Context. If the source includes an explicit action item, **Add task** writes an editable checklist under `docs/Follow-ups/`. Pending and dismissed suggestions stay on this device.

For model-assisted checks, configure your chosen MCP connectors in **Settings → Tools**. In **Review inbox → Sources & settings**, choose a project inbox and describe the source to check. **Prepare agent check** opens a native thread draft for you to review and send. The selected agent uses its configured tools and writes proposed items in the project's `inbox/` folder. While Home or the project review surface is open, Workspace checks that folder on focus and about once a minute. Turning watching off stops those checks.

Any local tool can contribute a UTF-8 text file or a `*.workspace.json` record up to 512 KB. For example:

```json
{
  "title": "Revised turnout workbook",
  "excerpt": "I will send the revised workbook on Friday.",
  "sourceUrl": "https://example.org/correspondence/42",
  "task": "Follow up on the revised workbook Friday"
}
```

## Development

Use the Node and pnpm versions pinned in `package.json` and the upstream Vite+ toolchain. Install the locked dependencies with `vp i`. For a separate development profile, use `WORKSPACE_HOME="$HOME/.workspace-dev" vp run dev:desktop --home-dir "$HOME/.workspace-dev" --no-seed`. On Apple Silicon, `node scripts/build-desktop-artifact.ts --platform mac --target dir --arch arm64 --build-version 0.1.19 --output-dir release` builds the standalone app in `release/mac-arm64/Workspace.app`. See [development setup](docs/operations/00_development.md) for build prerequisites and focused checks. The packaged app uses `~/.workspace/` for local data.

The source retains the upstream [MIT license](LICENSE) and [third-party notices](third-party-licenses). Workspace is an independent fork.
