import { useAtomValue } from "@effect/atom-react";
import { projectFileBucket, type EnvironmentId } from "@t3tools/contracts";
import { filePreviewKind } from "@t3tools/shared/filePreview";
import DOMPurify from "dompurify";
import { T, useGT, useMessages } from "gt-react";
import { Download, ExternalLink, Feather, FolderInput, FolderOpen } from "lucide-react";
import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import { useAssetUrlState } from "~/assets/assetUrls";
import { clientHostEnvironmentAtom } from "~/state/clientHostEnvironment";
import {
  ComposerPromptEditorTiptap,
  type ComposerPromptEditorHandle,
} from "~/components/ComposerPromptEditorTiptap";
import type { ComposerDraftContextRecords } from "~/components/composerContextPresentation";
import { AttachmentFilePreview } from "~/components/files/AttachmentFilePreview";
import ReadOnlySourcePreview from "~/components/files/ReadOnlySourcePreview";
import { useFileLineReveal } from "~/components/files/useFileLineReveal";
import { changeFileSaveSession, useFileSaveSession } from "~/components/files/fileSaveSessions";
import {
  setProjectFileQueryData,
  useProjectFileQuery,
} from "~/components/files/projectFilesQueryState";
import { useFileDownload } from "~/components/files/useFileDownload";
import { useFileContextMenu } from "~/fileContextMenu";
import { FileSurfaceLoading } from "~/components/files/fileSurfaceChrome";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { useStableCallback } from "~/hooks/useStableCallback";
import { isWorkspaceDraft, workspaceDocumentTitle } from "./workspaceDraftIdentity";

const WorkspaceDraftEditor = lazy(() => import("./draft/WorkspaceDraftEditor"));

import { workspaceWebPageIdentity } from "./workspaceWebPageIdentity";
const WorkspaceSavedPage = lazy(() => import("./WorkspaceSavedPage"));

const LargeTextViewer = lazy(() => import("~/components/files/LargeTextViewer"));

const emptyContexts: ComposerDraftContextRecords = new Map();
const noSkills: [] = [];
const noPasteOverride = () => {};

interface FileProps {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly path: string;
  readonly revision: string;
  readonly canWrite: boolean;
  readonly activeDraft?: boolean;
  readonly revealLine?: number | null;
  readonly revealRequestId?: number;
}

function DraftEditor(props: FileProps & { contents: string; editable: boolean }) {
  const gt = useGT();
  const target = { environmentId: props.environmentId, cwd: props.cwd, relativePath: props.path };
  const [pending, setPending] = useState(false);
  const [cursor, setCursor] = useState(0);
  const editor = useRef<ComposerPromptEditorHandle>(null);
  const updatePending = useStableCallback((_path: string, value: boolean) => setPending(value));
  useFileSaveSession(target, updatePending);
  const change = (text: string) => {
    if (!props.editable) return;
    setProjectFileQueryData(target.environmentId, target.cwd, target.relativePath, text);
    changeFileSaveSession(target, text);
  };
  if (isWorkspaceDraft(props.path)) {
    return (
      <Suspense fallback={<FileSurfaceLoading />}>
        <WorkspaceDraftEditor
          contents={props.contents}
          editable={props.editable}
          active={props.activeDraft}
          pending={pending}
          onChange={change}
        />
      </Suspense>
    );
  }
  return (
    <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[48rem] px-5 py-6 sm:px-8">
        {pending && (
          <p role="status" className="mb-2 text-xs text-muted-foreground">
            <T>Saving…</T>
          </p>
        )}
        <ComposerPromptEditorTiptap
          draftKey={props.path}
          editorRef={editor}
          value={props.contents}
          cursor={cursor}
          contextRecords={emptyContexts}
          skills={noSkills}
          richTextEnabled={false}
          literalText
          disabled={!props.editable}
          ariaLabel={gt`Draft text`}
          placeholder={gt`Start writing…`}
          className="m-0 min-h-56 max-h-none overflow-visible text-base leading-7"
          onPaste={noPasteOverride}
          onChange={(value, nextCursor, _expanded, _adjacent, _records, textChanged) => {
            setCursor(nextCursor);
            if (textChanged) change(value);
          }}
        />
      </div>
    </div>
  );
}

function TextDocument(props: FileProps & { html: boolean; showSource: boolean }) {
  const query = useProjectFileQuery(
    props.environmentId,
    props.cwd,
    props.path,
    true,
    useMessages(),
    props.revision,
  );
  if (query.error)
    return (
      <p role="alert" className="p-5 text-sm text-destructive">
        {query.error}
      </p>
    );
  if (!query.data)
    return (
      <p className="p-5 text-sm">
        <T>Loading…</T>
      </p>
    );
  if (query.data.truncated)
    return (
      <p className="p-5 text-sm">
        <T>This file exceeds the editor’s 1 MiB limit. Download it to open the full file.</T>
      </p>
    );
  if (!props.html)
    return (
      <DraftEditor
        {...props}
        contents={query.data.contents}
        editable={props.canWrite && !query.data.readOnly}
      />
    );
  if (props.showSource)
    return <pre className="min-h-0 flex-1 overflow-auto p-5 text-xs">{query.data.contents}</pre>;
  const interactive = props.path.startsWith("artifacts/") && !query.data.readOnly;
  const policy =
    "default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; frame-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; script-src " +
    (interactive ? "'unsafe-inline'" : "'none'");
  const srcDoc =
    '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '">' +
    (interactive
      ? query.data.contents
      : DOMPurify.sanitize(query.data.contents, {
          WHOLE_DOCUMENT: true,
          FORBID_TAGS: ["base", "link", "meta", "form", "iframe", "object", "embed"],
        }));
  return (
    <iframe
      title={props.path}
      className="min-h-0 w-full flex-1 border-0 bg-white"
      sandbox={interactive ? "allow-scripts" : ""}
      referrerPolicy="no-referrer"
      srcDoc={srcDoc}
    />
  );
}

function LargeSourceFile(props: FileProps & { byteLength: number }) {
  const asset = useAssetUrlState(
    props.environmentId,
    {
      _tag: "draft-workspace-file",
      cwd: props.cwd,
      path: props.path,
      disposition: "attachment",
    },
    props.revision,
  );
  const isLocal = useAtomValue(clientHostEnvironmentAtom(props.environmentId));
  if (asset._tag === "Failure")
    return (
      <p role="alert" className="p-5 text-sm text-destructive">
        <T>Could not load this file.</T>
      </p>
    );
  if (asset._tag !== "Success") return <FileSurfaceLoading />;
  return (
    <Suspense fallback={<FileSurfaceLoading />}>
      <LargeTextViewer
        name={props.path}
        src={asset.url}
        sizeBytes={props.byteLength}
        isLocalFile={isLocal}
        delimiter={null}
        revealLine={props.revealLine ?? null}
        revealRequestId={props.revealRequestId ?? 0}
      />
    </Suspense>
  );
}

function SourceFile(props: FileProps) {
  const lineReveal = useFileLineReveal(
    props.path,
    JSON.stringify([props.environmentId, props.cwd, props.path]),
    props.revealLine ?? null,
    props.revealRequestId ?? 0,
  );
  const query = useProjectFileQuery(
    props.environmentId,
    props.cwd,
    props.path,
    true,
    useMessages(),
    props.revision,
  );
  if (query.data?.truncated)
    return <LargeSourceFile {...props} byteLength={query.data.byteLength} />;
  if (query.data)
    return (
      <ReadOnlySourcePreview
        name={props.path}
        text={query.data.contents}
        onPostRender={lineReveal("codeView")}
      />
    );
  if (query.readError?.failure === "binary_file")
    return (
      <p className="m-auto p-5 text-sm text-muted-foreground">
        <T>No preview for this file</T>
      </p>
    );
  if (query.error)
    return (
      <p role="alert" className="p-5 text-sm text-destructive">
        {query.error}
      </p>
    );
  return <FileSurfaceLoading />;
}

type Bucket = "docs" | "sources" | "artifacts";
export default function WorkspaceFileStage(
  props: FileProps & {
    readonly headerAction?: ReactNode;
    readonly onMove: (destination: Bucket) => void;
    readonly moveLabels: Record<Bucket, string>;
  },
) {
  const gt = useGT();
  const [showSource, setSource] = useState(false);
  const [editingLineRequest, setEditingLineRequest] = useState<string | null>(null);
  const [previewActions, setPreviewActions] = useState<HTMLDivElement | null>(null);
  const download = useFileDownload(props.environmentId);
  const bucket = projectFileBucket(props.path);
  const fileMenu = useFileContextMenu(props.environmentId);
  const target = {
    environmentId: props.environmentId,
    workspaceRoot: props.cwd,
    filePath: props.path,
  };
  const webPage = workspaceWebPageIdentity(props.path);
  const html = !webPage && /\.html?$/i.test(props.path);
  const draft = bucket === "docs" && /\.(md|markdown|txt)$/i.test(props.path);
  const name = props.path.split("/").at(-1) || props.path;
  const title = webPage?.title ?? workspaceDocumentTitle(props.path);
  const kind = filePreviewKind({ name });
  // Plain text uses a file download grant; the preview decodes those bytes into a table or document.
  const fetchBytes = kind === "text" || kind === "markdown" || kind === "mermaid";
  const unknown = kind === "unsupported";
  const lineRequest =
    props.revealLine == null
      ? null
      : JSON.stringify([props.path, props.revealLine, props.revealRequestId]);
  const linkedSource =
    lineRequest !== null && (fetchBytes || html || unknown) && editingLineRequest !== lineRequest;
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-10 shrink-0 items-center gap-1.5 border-b px-3">
        {isWorkspaceDraft(props.path) && (
          <Feather aria-hidden="true" size={15} className="shrink-0 text-primary" />
        )}
        <h3 className="min-w-0 grow truncate text-sm font-medium">{title}</h3>
        {isWorkspaceDraft(props.path) && linkedSource && props.canWrite && (
          <Button
            size="xs"
            variant="outline"
            onClick={() => setEditingLineRequest(lineRequest)}
          >{gt`Edit`}</Button>
        )}
        {html && !linkedSource && (
          <Button
            size="xs"
            variant="ghost"
            aria-pressed={showSource}
            onClick={() => setSource(!showSource)}
          >
            {showSource ? gt`Preview` : gt`HTML source`}
          </Button>
        )}
        {props.headerAction}
        <div ref={setPreviewActions} className="contents" />
        {props.canWrite && (
          <Menu>
            <MenuTrigger
              render={<Button size="icon-xs" variant="ghost" aria-label={gt`Move file`} />}
            >
              <FolderInput />
            </MenuTrigger>
            <MenuPopup align="end">
              {(["docs", "sources", "artifacts"] as const)
                .filter((key) => key !== bucket)
                .map((key) => (
                  <MenuItem key={key} onClick={() => props.onMove(key)}>
                    {props.moveLabels[key]}
                  </MenuItem>
                ))}
            </MenuPopup>
          </Menu>
        )}
        {unknown && fileMenu.capabilities.canOpenDefault && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void fileMenu.activate("open", target)}
          >
            <ExternalLink />
            {gt({ context: "verb, opens a file" })`Open`}
          </Button>
        )}
        {fileMenu.capabilities.revealLabel && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={fileMenu.capabilities.revealLabel}
            title={fileMenu.capabilities.revealLabel}
            onClick={() => void fileMenu.activate("reveal-in-folder", target)}
          >
            <FolderOpen />
          </Button>
        )}
        {download && (draft || html || webPage || unknown || linkedSource) && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt`Download file`}
            onClick={() => download(props.cwd, props.path)}
          >
            <Download />
          </Button>
        )}
      </header>
      {webPage ? (
        <Suspense fallback={<FileSurfaceLoading />}>
          <WorkspaceSavedPage {...props} />
        </Suspense>
      ) : unknown || linkedSource ? (
        <SourceFile {...props} />
      ) : draft || html ? (
        <TextDocument {...props} html={html} showSource={showSource} />
      ) : (
        <AttachmentFilePreview
          key={props.revision}
          name={name}
          mimeType="application/octet-stream"
          sizeBytes={0}
          actionsTarget={previewActions}
          onDownload={download ? () => download(props.cwd, props.path) : undefined}
          asset={{
            environmentId: props.environmentId,
            resource: {
              _tag: "draft-workspace-file",
              cwd: props.cwd,
              path: props.path,
              ...(fetchBytes ? { disposition: "attachment" as const } : {}),
            },
          }}
        />
      )}
    </div>
  );
}
