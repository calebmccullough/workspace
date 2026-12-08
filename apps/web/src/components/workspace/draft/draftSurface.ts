import DOMPurify from "dompurify";
import { ensureLocalApi } from "~/localApi";
import { MarkdownPage } from "./markdownPage.mjs";
import { attachEditorHistory } from "./editorHistory.mjs";

export type DraftFormat = "bold" | "italic" | "heading" | "list" | "quote";

const formatSelectors = {
  heading: "h1,h2,h3,h4,h5,h6",
  list: "ul,ol",
  quote: "blockquote",
};

type SurfaceEvents = {
  change: (markdown: string) => void;
  selection: () => void;
  link: (href: string) => void;
};

export function draftWebAddress(value: string): string | null {
  try {
    const address = new URL(value);
    return ["http:", "https:"].includes(address.protocol) ? address.href : null;
  } catch {
    return null;
  }
}

function cleanPaste(html: string) {
  const fragment = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      "p",
      "br",
      "div",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "b",
      "strong",
      "em",
      "i",
      "s",
      "del",
      "u",
      "ul",
      "ol",
      "li",
      "blockquote",
      "a",
      "hr",
      "code",
      "pre",
      "table",
      "tbody",
      "thead",
      "tr",
      "td",
      "th",
      "sub",
      "sup",
      "span",
    ],
    ALLOWED_ATTR: ["href", "title", "start", "style"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
  for (const styled of fragment.querySelectorAll<HTMLElement>("[style]")) {
    // Google Docs represents bold and italic as spans, sometimes within a normal-weight <b>.
    const weight = styled.style.fontWeight;
    const italic = styled.style.fontStyle === "italic";
    styled.removeAttribute("style");
    if (styled.tagName === "B" && (weight === "normal" || weight === "400")) {
      styled.replaceWith(...styled.childNodes);
      continue;
    }
    if (styled.tagName !== "SPAN") continue;
    for (const tag of [
      weight === "bold" || Number(weight) >= 600 ? "strong" : null,
      italic ? "em" : null,
    ]) {
      if (!tag) continue;
      const mark = document.createElement(tag);
      mark.append(...styled.childNodes);
      styled.append(mark);
    }
  }
  for (const anchor of fragment.querySelectorAll("a")) {
    if (!draftWebAddress(anchor.getAttribute("href") ?? "")) anchor.removeAttribute("href");
  }
  const template = document.createElement("template");
  template.content.append(fragment);
  return template.innerHTML;
}

/** The DOM belongs to the editor so that React redraws never replace the caret, selection or undo history. */
export function createDraftSurface(host: HTMLElement, events: SurfaceEvents) {
  const element = document.createElement("div");
  element.className = "workspace-draft-prose";
  element.dataset.workspaceDraftEditor = "";
  element.spellcheck = true;
  element.setAttribute("role", "textbox");
  element.setAttribute("aria-multiline", "true");
  host.replaceChildren(element);

  const page = new MarkdownPage(element);
  let previous: string | null = null;
  let bom = "";
  let lineEnding = "\n";
  let range: Range | null = null;
  let link: HTMLAnchorElement | null = null;
  let linkRange: Range | null = null;
  const remember = () => {
    const selection = window.getSelection();
    if (
      selection?.rangeCount &&
      element.contains(selection.anchorNode) &&
      element.contains(selection.focusNode)
    ) {
      range = selection.getRangeAt(0).cloneRange();
      return true;
    }
    return false;
  };
  function focus() {
    if (document.activeElement === element && remember()) return;
    element.focus({ preventScroll: true });
    if (range && element.contains(range.commonAncestorContainer)) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }
  function at(selector: string) {
    const node = range?.startContainer;
    const nearest = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>(
      selector,
    );
    return nearest && element.contains(nearest) ? nearest : null;
  }
  function paintBlank() {
    element.toggleAttribute(
      "data-empty",
      !element.textContent && !element.querySelector("li,hr,table,pre,blockquote"),
    );
  }
  const history = attachEditorHistory(element, () => {
    paintBlank();
    remember();
    const markdown = bom + page.text().replaceAll("\n", lineEnding);
    if (markdown !== previous) {
      previous = markdown;
      events.change(markdown);
    }
    events.selection();
  });
  function openLink() {
    if (!element.isContentEditable) return;
    focus();
    remember();
    linkRange = range?.cloneRange() ?? null;
    link = at("a") as HTMLAnchorElement | null;
    events.link(link?.getAttribute("data-href") ?? link?.getAttribute("href") ?? "");
  }
  const selectionChanged = () => {
    if (remember()) events.selection();
  };
  document.addEventListener("selectionchange", selectionChanged);
  element.addEventListener("focus", () =>
    document.execCommand("defaultParagraphSeparator", false, "p"),
  );
  element.addEventListener("blur", () =>
    document.execCommand("defaultParagraphSeparator", false, "div"),
  );
  element.addEventListener("keydown", (event) => {
    if (event.isComposing || !element.isContentEditable) return;
    if (
      (event.metaKey || event.ctrlKey) &&
      !event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === "k"
    ) {
      event.preventDefault();
      event.stopPropagation();
      openLink();
    }
  });
  element.addEventListener("paste", (event) => {
    event.preventDefault();
    if (!element.isContentEditable || !event.clipboardData) return;
    const clipboard = event.clipboardData;
    const html = clipboard.getData("text/html");
    history.transact(() =>
      document.execCommand(
        html ? "insertHTML" : "insertText",
        false,
        html ? cleanPaste(html) : clipboard.getData("text/plain"),
      ),
    );
  });
  element.addEventListener("drop", (event) => event.preventDefault());
  element.addEventListener("click", (event) => {
    const anchor = event.target instanceof Element ? event.target.closest("a") : null;
    if (!anchor) return;
    event.preventDefault();
    const url = draftWebAddress(anchor.getAttribute("href") ?? "");
    if (url && (event.metaKey || event.ctrlKey)) void ensureLocalApi().shell.openExternal(url);
  });
  return {
    element,
    openLink,
    focus,
    load(contents: string) {
      if (contents === previous) return;
      previous = contents;
      bom = contents.startsWith("\uFEFF") ? "\uFEFF" : "";
      const body = contents.slice(bom.length);
      lineEnding = body.includes("\r\n") && !/(?:^|[^\r])\n/u.test(body) ? "\r\n" : "\n";
      page.load(body.replaceAll(lineEnding, "\n"));
      history.reset();
      paintBlank();
      events.selection();
    },
    format(tool: DraftFormat | "undo" | "redo") {
      if (!element.isContentEditable) return;
      focus();
      if (tool === "undo" || tool === "redo") {
        history[tool]();
        return;
      }
      history.transact(() => {
        if (tool === "bold" || tool === "italic") document.execCommand(tool);
        if (tool === "list") document.execCommand("insertUnorderedList");
        if (tool === "heading" || tool === "quote")
          document.execCommand(
            "formatBlock",
            false,
            at(formatSelectors[tool]) ? "p" : tool === "heading" ? "h2" : "blockquote",
          );
      });
    },
    applyLink(url: string) {
      if (!element.isContentEditable) return;
      if (!linkRange || !element.contains(linkRange.commonAncestorContainer)) return;
      element.focus({ preventScroll: true });
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(linkRange);
      linkRange = null;
      history.transact(() => {
        if (link && element.contains(link)) {
          if (!url) link.replaceWith(...link.childNodes);
          else {
            link.setAttribute("href", url);
            link.removeAttribute("data-href");
          }
        } else if (url && !window.getSelection()?.isCollapsed)
          document.execCommand("createLink", false, url);
        else if (url) {
          const anchor = document.createElement("a");
          anchor.href = url;
          anchor.textContent = url;
          document.execCommand("insertHTML", false, anchor.outerHTML);
        }
      });
      link = null;
    },
    state() {
      const here = document.activeElement === element;
      return {
        bold: here && document.queryCommandState("bold"),
        italic: here && document.queryCommandState("italic"),
        heading: Boolean(at(formatSelectors.heading)),
        quote: Boolean(at(formatSelectors.quote)),
        list: Boolean(at(formatSelectors.list)),
        link: Boolean(at("a")),
        undo: history.canUndo,
        redo: history.canRedo,
      };
    },
    destroy() {
      document.removeEventListener("selectionchange", selectionChanged);
      element.remove();
    },
  };
}
