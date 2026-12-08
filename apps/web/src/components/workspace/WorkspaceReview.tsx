import { useEffect, useRef, useState } from "react";
import { executeAtomQuery, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { useProjects } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { projectEnvironment } from "../../state/projects";
import type { Project } from "../../types";
import {
  acceptsIntakeFile,
  makeReviewItem,
  MAX_INTAKE_BYTES,
  reviewItems,
  saveReviewItem,
  suggestedProjectId,
  type ReviewItem,
} from "./workspaceIntake";
import styles from "./workspaceReview.module.css";
import { T, Var, useGT } from "gt-react";
import * as Schema from "effect/Schema";
import { useLocalStorage } from "../../hooks/useLocalStorage";

const reportError = (error: unknown) =>
  error instanceof Error ? error.message : "Could not read the review inbox.";
const queryOptions = { label: "Read project inbox", refresh: true, reportFailure: false };

async function checkInbox(project: Project) {
  const base = { environmentId: project.environmentId, input: { cwd: project.workspaceRoot } };
  const root = await executeAtomQuery(
    appAtomRegistry,
    projectEnvironment.listEntries({ ...base, input: { ...base.input, directoryPath: "" } }),
    queryOptions,
  );
  if (root._tag !== "Success") throw new Error(`Could not open ${project.title}.`);
  if (!root.value.entries.some((file) => file.path === "inbox" && file.kind === "directory"))
    return;
  const listing = await executeAtomQuery(
    appAtomRegistry,
    projectEnvironment.listEntries({
      ...base,
      input: { ...base.input, directoryPath: "inbox" },
    }),
    queryOptions,
  );
  if (listing._tag !== "Success") throw new Error(`Could not read the inbox in ${project.title}.`);
  const failures: string[] = [];
  for (const file of listing.value.entries) {
    if (file.kind !== "file" || !/^inbox\/[^/]+$/.test(file.path) || !acceptsIntakeFile(file.path))
      continue;
    const result = await executeAtomQuery(
      appAtomRegistry,
      projectEnvironment.readFile({
        ...base,
        input: { ...base.input, relativePath: file.path },
      }),
      queryOptions,
    );
    if (
      result._tag !== "Success" ||
      result.value.readOnly ||
      result.value.truncated ||
      result.value.byteLength > MAX_INTAKE_BYTES
    ) {
      failures.push(file.path);
      continue;
    }
    try {
      const item = await makeReviewItem(
        project.environmentId,
        file.path.slice(6),
        result.value.contents,
        project.workspaceRoot + "/" + file.path,
        project.id,
      );
      await saveReviewItem(item, true);
    } catch {
      failures.push(file.path);
    }
  }
  if (failures.length) throw new Error("Could not import " + failures.join(", ") + ".");
  if (listing.value.truncated)
    throw new Error(
      "The inbox exceeds the directory listing limit. Move older entries out of inbox to see the rest.",
    );
}

async function accept(item: ReviewItem, project: Project, task: boolean) {
  const name = item.filename.replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(-90);
  const path = task
    ? `docs/Follow-ups/${item.id.slice(0, 12)}.md`
    : `sources/${item.id.slice(0, 12)}-${name}`;
  const contents = task
    ? `# Follow-up\n\n- [ ] ${item.task}\n\nSource: ${item.sourceUrl ?? item.origin}\n\n${item.excerpt}\n`
    : item.contents;
  const target = {
    environmentId: project.environmentId,
    input: { cwd: project.workspaceRoot, relativePath: path },
  };
  const result = await runAtomCommand(
    appAtomRegistry,
    projectEnvironment.createFile,
    { ...target, input: { ...target.input, contents } },
    { label: "Save reviewed material", reportFailure: false },
  );
  if (result._tag !== "Success") {
    // A retry after a successful file write may still owe the local review decision.
    const read = await executeAtomQuery(
      appAtomRegistry,
      projectEnvironment.readFile(target),
      queryOptions,
    );
    if (read._tag !== "Success" || read.value.truncated || read.value.contents !== contents)
      throw new Error("Could not create the project file. Check the folder and try again.");
  }
  await saveReviewItem({
    ...item,
    status: "added",
    acceptedPath: path,
    suggestedProject: project.id,
  });
}

function ReviewRow({
  item,
  projects,
  onChange,
}: {
  item: ReviewItem;
  projects: ReadonlyArray<Project>;
  onChange: () => Promise<void>;
}) {
  const gt = useGT();
  const [destination, setDestination] = useState<string | undefined>();
  const projectId = destination ?? suggestedProjectId(item, projects);
  const project = projects.find((p) => p.id === projectId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function perform(action: () => Promise<void>) {
    setSaving(true);
    setError("");
    try {
      await action();
      await onChange();
    } catch (cause) {
      setError(reportError(cause));
    }
    setSaving(false);
  }
  return (
    <li>
      <strong>{item.title}</strong>
      <div className={styles.meta}>{item.origin}</div>
      <details>
        <summary>
          <T>Source excerpt</T>
        </summary>
        <blockquote>{item.excerpt}</blockquote>
        {item.sourceUrl && (
          <a href={item.sourceUrl} target="_blank" rel="noreferrer">
            <T>Open original</T>
          </a>
        )}
      </details>
      {item.task && (
        <p>
          <T>
            Suggested task · <Var>{item.task}</Var>
          </T>
        </p>
      )}
      {item.status === "pending" ? (
        <fieldset disabled={saving}>
          <select
            aria-label={gt`Destination project`}
            value={project?.id ?? ""}
            onChange={(ev) => setDestination(ev.target.value)}
          >
            <option value="">
              <T>Choose project</T>
            </option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!project}
            onClick={() => project && void perform(() => accept(item, project, false))}
          >
            <T>Add to Context</T>
          </button>
          {item.task && (
            <button
              type="button"
              disabled={!project}
              onClick={() => project && void perform(() => accept(item, project, true))}
            >
              <T>Add task</T>
            </button>
          )}
          <button
            type="button"
            onClick={() => void perform(() => saveReviewItem({ ...item, status: "dismissed" }))}
          >
            <T>Dismiss</T>
          </button>
        </fieldset>
      ) : item.status === "added" ? (
        <p>
          <T>
            Added to <Var>{project?.title ?? gt`project`}</Var> · <Var>{item.acceptedPath}</Var>
          </T>
        </p>
      ) : (
        <button
          type="button"
          disabled={saving}
          onClick={() => void perform(() => saveReviewItem({ ...item, status: "pending" }))}
        >
          <T>Return to review</T>
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </li>
  );
}

export function WorkspaceReview({ projectId }: { projectId?: string } = {}) {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  const allProjects = useProjects();
  const projects = allProjects.filter(
    (p) => !p.isScratch && !p.archivedAt && p.environmentId === environmentId,
  );
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const startThread = useNewThreadHandler();
  const [sourceScope, setSourceScope] = useState("");
  const watchKey = "workspace.inbox.project." + environmentId;
  const [watch, setWatch] = useLocalStorage(watchKey, "", Schema.String);
  const watched = projects.find((p) => p.id === watch);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the visible list in sync with its IndexedDB and optional project inbox on focus.
  useEffect(() => {
    let active = true;
    let checking = false;
    async function sync() {
      if (!environmentId || checking) return;
      checking = true;
      try {
        if (watched) await checkInbox(watched);
      } catch (cause) {
        if (active) setError(reportError(cause));
      }
      try {
        const rows = await reviewItems(environmentId);
        if (active) setItems(rows);
      } catch (cause) {
        if (active) setError(reportError(cause));
      }
      checking = false;
    }
    void sync();
    window.addEventListener("focus", sync);
    const timer = watched
      ? window.setInterval(() => {
          if (!document.hidden) void sync();
        }, 60_000)
      : undefined;
    return () => {
      active = false;
      window.removeEventListener("focus", sync);
      clearInterval(timer);
    };
  }, [environmentId, watched]);
  const inScope = items.filter(
    (item) =>
      item.environmentId === environmentId &&
      (!projectId || suggestedProjectId(item, projects) === projectId),
  );
  const count = inScope.filter((item) => item.status === "pending").length;
  const showing = inScope.filter(
    (item) =>
      (history ? item.status !== "pending" : item.status === "pending") &&
      [item.title, item.contents, item.origin].some((text) =>
        text.toLowerCase().includes(search.toLowerCase()),
      ),
  );
  async function reload() {
    if (environmentId) setItems(await reviewItems(environmentId));
  }
  async function importFiles(files: File[]) {
    if (!environmentId) return;
    setBusy(true);
    const failures: string[] = [];
    for (const file of files) {
      if (file.size > MAX_INTAKE_BYTES) {
        failures.push(file.name + ": File exceeds 512 KB");
        continue;
      }
      try {
        await saveReviewItem(
          await makeReviewItem(environmentId, file.name, await file.text(), file.name, projectId),
          true,
        );
      } catch (cause) {
        failures.push(file.name + ": " + reportError(cause));
      }
    }
    try {
      await reload();
    } catch (cause) {
      failures.push(reportError(cause));
    }
    setError(failures.join(" · "));
    setBusy(false);
  }
  if (!environmentId) return null;
  return (
    <section className={styles.review} aria-label={gt`Project suggestions`}>
      <button
        className={styles.heading}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {count ? gt`For review · ${{ count }}` : gt`Review inbox`}{" "}
        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className={styles.body}>
          <fieldset disabled={busy}>
            <button type="button" onClick={() => input.current?.click()}>
              {busy ? gt`Importing…` : gt`Import material`}
            </button>
            <input
              ref={input}
              hidden
              type="file"
              multiple
              accept=".txt,.md,.json,.eml,.ics,.srt,.vtt"
              onChange={(ev) => {
                const files = Array.from(ev.target.files ?? []);
                ev.target.value = "";
                void importFiles(files);
              }}
            />
            <button type="button" aria-pressed={history} onClick={() => setHistory(!history)}>
              {history ? gt`Show pending` : gt`Show reviewed`}
            </button>
          </fieldset>
          <details>
            <summary>
              <T>Sources &amp; settings</T>
            </summary>
            <p>
              <T>
                Import email, calendar, Slack exports or meeting transcripts. Choose a project to
                check its inbox folder while Home is open.
              </T>
            </p>
            <label>
              <T>Watch inbox</T>{" "}
              <select
                value={watched?.id ?? ""}
                onChange={(ev) => {
                  const id = ev.target.value;
                  setWatch(id);
                  setError("");
                }}
              >
                <option value="">
                  <T>Off</T>
                </option>
                {projects.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
            {watched && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!sourceScope.trim()) return;
                  const prompt = [
                    "Review the following source scope for this project, using only my already configured connectors or local files:",
                    sourceScope.trim(),
                    "Identify material that answers a project question or records a concrete commitment. For each distinct item write one new inbox/<descriptive-name>.workspace.json file with title, excerpt, sourceUrl (when available), and optional task. Use a short exact excerpt. Put only proposed items in inbox/. Preserve existing files. If nothing qualifies or you lack access, say so. Do not contact anyone or open new connections.",
                  ].join("\n\n");
                  void startThread(scopeProjectRef(watched.environmentId, watched.id), {
                    envMode: "local",
                    prompt,
                  }).catch((cause: unknown) => setError(reportError(cause)));
                }}
              >
                <label>
                  <T>Sources to check</T>{" "}
                  <input
                    value={sourceScope}
                    onChange={(event) => setSourceScope(event.target.value)}
                    placeholder={gt`A mailbox thread, Slack channel, or meeting`}
                  />
                </label>
                <button type="submit" disabled={!sourceScope.trim()}>
                  <T>Prepare agent check</T>
                </button>
              </form>
            )}
          </details>
          {!!inScope.length && (
            <input
              aria-label={gt`Search review material`}
              placeholder={gt`Search review material`}
              value={search}
              onChange={(ev) => setSearch(ev.target.value)}
            />
          )}
          {error && <p role="alert">{error}</p>}
          {showing.length ? (
            <ul>
              {showing.map((item) => (
                <ReviewRow key={item.id} item={item} projects={projects} onChange={reload} />
              ))}
            </ul>
          ) : (
            <p className={styles.meta}>
              {search
                ? gt`No matches.`
                : history
                  ? gt`No reviewed items.`
                  : gt`No material waiting for review.`}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
