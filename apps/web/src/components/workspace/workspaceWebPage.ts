import type { WebPageResourceInput, WebPageResourceResult } from "@t3tools/contracts";
import { parse, serialize, type DefaultTreeAdapterTypes as Tree } from "parse5";

export type ReadWebResource = (input: WebPageResourceInput) => Promise<WebPageResourceResult>;
type Kind = WebPageResourceInput["kind"];
type Element = Tree.Element;
const blocked = new Set(
  "script iframe frame frameset object embed applet base meta template noscript portal fencedframe audio video track source input button select textarea foreignObject animate animateTransform set"
    .toLowerCase()
    .split(" "),
);
const sensitive =
  /^(?:on|data-)|^(?:src|srcset|href|action|formaction|target|ping|srcdoc|poster|background|manifest|attributionsrc|download|autofocus|contenteditable|autoplay|nonce|integrity)$/i;
const policy =
  "default-src 'none'; script-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; connect-src 'none'";
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const attr = (el: Element, name: string) => el.attrs.find((a) => a.name === name)?.value ?? "";
const content = (el: Element) => el.childNodes.map((n) => ("value" in n ? n.value : "")).join("");
const address = (s: string, base: string) => {
  if (!s) return null;
  try {
    const url = new URL(s, base);
    return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
};

interface Pending {
  el: Element;
  kind: "image" | "stylesheet" | "style" | "attribute";
  value: string;
}
function parsePassive(html: string, collect: boolean) {
  const doc = parse(html);
  const pending: Pending[] = [];
  let title = "",
    ogTitle = "",
    sourceUrl = "",
    baseUrl = "",
    savedAt = "";
  const parents: Tree.ParentNode[] = [doc];
  while (parents.length) {
    const parent = parents.pop()!;
    parent.childNodes = parent.childNodes.filter((child) => {
      if (!("tagName" in child)) return child.nodeName !== "#comment";
      const tag = child.tagName.toLowerCase();
      if (tag === "meta") {
        const key = (attr(child, "name") || attr(child, "property")).toLowerCase(),
          value = attr(child, "content");
        if (key === "og:title") ogTitle ||= value;
        if (key === "workspace-source-url") sourceUrl ||= value;
        if (key === "workspace-saved-at") savedAt ||= value;
      }
      if (tag === "base") baseUrl ||= attr(child, "href");
      if (blocked.has(tag)) return false;
      if (tag === "form") {
        child.tagName = "div";
        child.nodeName = "div";
      }
      if (tag === "title") title ||= content(child);
      const href = attr(child, "href");
      if (tag === "link") {
        if (
          !collect ||
          !attr(child, "rel").toLowerCase().split(/\s+/).includes("stylesheet") ||
          !href
        )
          return false;
        child.tagName = "style";
        child.nodeName = "style";
        pending.push({ el: child, kind: "stylesheet", value: href });
      }
      const inlineStyle = attr(child, "style");
      const srcset = attr(child, "data-srcset") || attr(child, "srcset");
      const responsive = srcset
        .split(",")
        .map((part) => part.trim().split(/\s+/)[0])
        .filter(Boolean)
        .at(-1);
      const src =
        attr(child, "data-src") || attr(child, "data-lazy-src") || responsive || attr(child, "src");
      child.attrs = child.attrs.filter((a) => !sensitive.test(a.name) && !a.namespace);
      if (tag === "img") {
        if (/^data:image\/(?:png|jpe?g|gif|webp|avif|svg\+xml)[;,]/i.test(src))
          child.attrs.push({ name: "src", value: src });
        else if (collect && src) pending.push({ el: child, kind: "image", value: src });
      }
      // Preserve local SVG references and same-document anchor links. Other links are inert in saved copies.
      if (href.startsWith("#") && ["use", "a", "lineargradient", "radialgradient"].includes(tag))
        child.attrs.push({ name: "href", value: href });
      if (collect && tag === "style")
        pending.push({ el: child, kind: "style", value: content(child) });
      if (collect && inlineStyle)
        pending.push({ el: child, kind: "attribute", value: inlineStyle });
      parents.push(child);
      return true;
    });
  }
  return {
    doc,
    pending,
    title: (ogTitle || title).replace(/\s+/gu, " ").trim(),
    baseUrl,
    sourceUrl,
    savedAt,
  };
}
function render(doc: Tree.Document, url: string, savedAt: string) {
  const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><meta name="workspace-source-url" content="${escape(url)}"><meta name="workspace-saved-at" content="${escape(savedAt)}">`;
  return serialize(doc).replace(/<head(?:\s[^>]*)?>/i, (match) => match + head);
}

/** A disk file may have been edited outside Workspace. Read it with the same passive document rules. */
export function openWebPageArchive(html: string) {
  const page = parsePassive(html, false);
  const url = address(page.sourceUrl, "about:blank");
  return {
    html: render(page.doc, url ?? "", page.savedAt),
    url,
    title: page.title,
    savedAt: page.savedAt,
  };
}

export async function captureWebPage(url: string, read: ReadWebResource) {
  const document = await read({ kind: "document", url });
  const page = parsePassive(document.body, true);
  const base = address(page.baseUrl, document.url) ?? document.url;
  const cache = new Map<string, Promise<WebPageResourceResult | null>>();
  let bytes = 0,
    omitted = 0;
  const ceiling = 8_000_000;
  const get = (kind: Kind, relative: string, from: string) => {
    const resolved = address(relative, from);
    if (!resolved) return Promise.resolve(null);
    const key = kind + " " + resolved;
    const old = cache.get(key);
    if (old) return old;
    if (cache.size >= 72 || bytes >= ceiling) {
      omitted++;
      return Promise.resolve(null);
    }
    const task = read({ kind, url: resolved })
      .then((result) => {
        if (bytes + result.body.length > ceiling) {
          omitted++;
          return null;
        }
        bytes += result.body.length;
        return result;
      })
      .catch(() => {
        omitted++;
        return null;
      });
    cache.set(key, task);
    return task;
  };
  let embeddedBytes = 0;
  const embedded = (result: WebPageResourceResult) => {
    const value = "data:" + result.mime + ";base64," + result.body;
    if (embeddedBytes + value.length > ceiling) {
      omitted++;
      return null;
    }
    embeddedBytes += value.length;
    return value;
  };
  const css = async (
    raw: string,
    from: string,
    parents: readonly string[] = [],
  ): Promise<string> => {
    const imported: string[] = [];
    const imports =
      /@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?([^;{}]*);|@import\s+url\(\s*([^)'"]+)\s*\)([^;{}]*);/gi;
    const value = raw.replace(imports, "");
    if (parents.length < 2) {
      for (const match of raw.matchAll(imports)) {
        const relative = (match[1] ?? match[3] ?? "").trim();
        const target = address(relative, from);
        if (!target || target === from || parents.includes(target)) continue;
        const sheet = await get("stylesheet", relative, from);
        if (!sheet) continue;
        const nested = await css(sheet.body, sheet.url, [...parents, from]);
        const media = (match[2] ?? match[4] ?? "").trim();
        imported.push(media ? "@media " + media + " {" + nested + "}" : nested);
        if (imported.join("").length > ceiling)
          throw new Error("This stylesheet exceeds the capture size limit.");
      }
    }
    const parts: string[] = [...imported];
    let offset = 0;
    for (const match of value.matchAll(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi)) {
      const relative = match[2]!.trim();
      if (relative.startsWith("#") || /^data:/i.test(relative)) continue;
      const kind = /\.(?:woff2?|ttf|otf)(?:[?#]|$)/i.test(relative) ? "font" : "image";
      const result = await get(kind, relative, from);
      const data = result && embedded(result);
      parts.push(value.slice(offset, match.index), data ? 'url("' + data + '")' : "none");
      offset = match.index + match[0].length;
    }
    parts.push(value.slice(offset));
    return parts.join("").replace(/<\/style/gi, "\\3c /style");
  };
  let index = 0;
  async function processNext() {
    while (index < page.pending.length) {
      const { el, kind, value } = page.pending[index++]!;
      if (kind === "image") {
        const image = await get("image", value, base);
        const data = image && embedded(image);
        if (data) el.attrs.push({ name: "src", value: data });
      } else if (kind === "attribute") {
        const style = el.attrs.find((a) => a.name === "style");
        if (style) style.value = await css(value, base);
      } else {
        const stylesheet = kind === "stylesheet" ? await get("stylesheet", value, base) : null;
        const text = await css(
          kind === "style" ? value : (stylesheet?.body ?? ""),
          stylesheet?.url ?? base,
        );
        el.childNodes = [{ nodeName: "#text", parentNode: el, value: text }];
      }
    }
  }
  // Capture styles first so publisher layout survives on long pages.
  page.pending.sort((a, b) => Number(b.kind === "stylesheet") - Number(a.kind === "stylesheet"));
  await Promise.all(Array.from({ length: 4 }, processNext));
  if (!page.title) page.title = new URL(document.url).hostname;
  const html = render(page.doc, url, new Date().toISOString());
  if (new TextEncoder().encode(html).length > 12_000_000)
    throw new Error("This webpage exceeds the capture size limit.");
  return { html, title: page.title, url, omitted };
}
