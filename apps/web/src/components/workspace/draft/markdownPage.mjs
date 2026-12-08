// Adapted from Scoop workspace, static/draft-markdown.mjs.
import { marked } from "marked";

// Preserve original Markdown for untouched blocks. Render unsupported syntax as literal source.
const escapeAll = (text) =>
  text
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
const escapeText = (text) =>
  text
    .replace(/&(?!(?:#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
const PAIRED = new Set(["strong", "b", "em", "i", "s", "u", "sub", "sup"]);
const source = (raw) =>
  `<span data-raw="${escapeAll(raw)}" contenteditable="false">${escapeAll(raw.trim())}</span>`;

function inlineHTML(tokens = []) {
  // Inline tags such as <u> are formatting only when they open and close among the same words.
  const paired = new Set(),
    open = [];
  tokens.forEach((token, index) => {
    const tag = token.type === "html" && /^<(\/?)([a-z]+)>$/iu.exec(token.raw);
    if (!tag || !PAIRED.has(tag[2].toLowerCase())) return;
    if (!tag[1]) open.push([tag[2].toLowerCase(), index]);
    else if (open.at(-1)?.[0] === tag[2].toLowerCase()) {
      paired.add(open.pop()[1]);
      paired.add(index);
    }
  });
  return tokens
    .map((token, index) => {
      switch (token.type) {
        case "text":
          return token.tokens
            ? inlineHTML(token.tokens)
            : escapeText(token.text.replace(/\n/gu, " "));
        case "escape":
          return escapeAll(token.text);
        case "strong":
          return `<strong>${inlineHTML(token.tokens)}</strong>`;
        case "em":
          return `<em>${inlineHTML(token.tokens)}</em>`;
        case "del":
          return `<s>${inlineHTML(token.tokens)}</s>`;
        case "codespan":
          return `<code>${escapeAll(token.text)}</code>`;
        case "br":
          return "<br>";
        case "link": {
          const web = /^https?:\/\//iu.test(token.href);
          return `<a ${web ? `href="${escapeAll(token.href)}" rel="noopener noreferrer" ` : ""}data-href="${escapeAll(token.href)}"${token.title ? ` title="${escapeAll(token.title)}"` : ""}>${inlineHTML(token.tokens)}</a>`;
        }
        case "html":
          return paired.has(index)
            ? token.raw.toLowerCase()
            : /^<br\s*\/?>$/iu.test(token.raw)
              ? "<br>"
              : source(token.raw);
        default:
          return source(token.raw);
      }
    })
    .join("");
}
function blockHTML(token) {
  switch (token.type) {
    case "space":
      return "";
    case "heading":
      return `<h${token.depth}>${inlineHTML(token.tokens) || "<br>"}</h${token.depth}>`;
    case "paragraph":
      return `<p>${inlineHTML(token.tokens)}</p>`;
    case "text":
      return inlineHTML(token.tokens || [token]);
    case "checkbox":
      return source(token.raw);
    case "blockquote":
      return `<blockquote>${token.tokens.map(blockHTML).join("") || "<p><br></p>"}</blockquote>`;
    case "list": {
      const tag = token.ordered ? "ol" : "ul";
      return `<${tag}${token.ordered && token.start !== 1 ? ` start="${Number(token.start)}"` : ""}>${token.items.map((item) => `<li>${item.tokens.map(blockHTML).join("") || "<br>"}</li>`).join("")}</${tag}>`;
    }
    case "code":
      return `<pre data-lang="${escapeAll(token.lang || "")}">${escapeAll(token.text)}\n</pre>`;
    case "table": {
      const row = (cells, tag) =>
        `<tr>${cells.map((cell) => `<${tag}>${inlineHTML(cell.tokens) || "<br>"}</${tag}>`).join("")}</tr>`;
      return `<table data-align="${token.align.map((align) => align || "").join(",")}"><tbody>${row(token.header, "th")}${token.rows.map((cells) => row(cells, "td")).join("")}</tbody></table>`;
    }
    case "hr":
      return "<hr>";
    default:
      return `<pre data-raw="">${escapeAll(token.raw.replace(/\n+$/u, ""))}\n</pre>`;
  }
}
/** The draft's blocks in order: {raw, gap, html}. `head` and every raw + gap join to exactly `text`. `refs` are its link labels. */
function readBlocks(text) {
  const front = /^---\n(?=[\w-]+:)[\s\S]*?\n---(?:\n|$)/u.exec(text)?.[0] || "",
    blocks = [];
  let head = "";
  const refs = new Set();
  let at = 0;
  // The reader drops some blanks at the end of a block (after an empty bullet, say). They belong to the gap.
  const blanks = (until) => {
    const gap = /^\s*/u.exec(text.slice(at))[0];
    if (until !== null && text.startsWith(until, at)) return "";
    at += gap.length;
    return gap;
  };
  const extend = (gap) => {
    if (blocks.length) blocks.at(-1).gap += gap;
    else head += gap;
  };
  for (const token of [
    ...(front ? [{ type: "front", raw: front }] : []),
    ...marked.lexer(text.slice(front.length)),
  ]) {
    const raw = token.raw.trimEnd(),
      end = token.raw.slice(raw.length);
    extend(blanks(token.type === "space" ? token.raw : raw));
    if (!text.startsWith(raw, at))
      return {
        head: "",
        refs,
        blocks: [{ raw: text, gap: "", html: blockHTML({ type: "whole", raw: text }) }],
      };
    at += raw.length;
    let gap = end;
    if (text.startsWith(end, at)) at += end.length;
    else gap = blanks(null);
    if (token.type === "def") refs.add(token.tag);
    if (token.type === "space") extend(gap);
    else blocks.push({ raw, gap, html: blockHTML(token) });
  }
  extend(blanks(null));
  if (at !== text.length)
    return {
      head: "",
      refs,
      blocks: [{ raw: text, gap: "", html: blockHTML({ type: "whole", raw: text }) }],
    };
  return { head, refs, blocks };
}

const MARKS = {
  STRONG: "b",
  B: "b",
  EM: "i",
  I: "i",
  S: "s",
  STRIKE: "s",
  DEL: "s",
  U: "u",
  SUB: "sub",
  SUP: "sup",
  CODE: "code",
};
const ORDER = ["link", "b", "i", "s", "u", "sub", "sup"];
const BLOCK = /^(?:P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|TABLE|HR)$/u;
const plainText = (node) =>
  node.nodeType === 3
    ? node.data
    : node.tagName === "BR"
      ? "\n"
      : [...node.childNodes].map(plainText).join("");

function readRuns(nodes, marks = {}, runs = []) {
  for (const node of nodes) {
    if (node.nodeType === 3) {
      node.data.split("\n").forEach((text, index) => {
        if (index) runs.push({ br: true, marks: {} });
        if (text) runs.push({ text, marks });
      });
      continue;
    }
    if (node.nodeType !== 1) continue;
    if (node.tagName === "BR") runs.push({ br: true, marks: {} });
    else if (node.hasAttribute("data-raw"))
      runs.push({ raw: node.getAttribute("data-raw"), marks });
    else if (node.tagName === "A" && (node.hasAttribute("data-href") || node.hasAttribute("href")))
      readRuns(
        node.childNodes,
        {
          ...marks,
          link: JSON.stringify([
            node.getAttribute("data-href") ?? node.getAttribute("href"),
            node.getAttribute("title") || "",
          ]),
        },
        runs,
      );
    else
      readRuns(
        node.childNodes,
        MARKS[node.tagName] ? { ...marks, [MARKS[node.tagName]]: true } : marks,
        runs,
      );
  }
  return runs;
}
/** Join runs that look alike, and leave the spaces at the edges of formatting (and of the block) unformatted. */
function tidy(runs) {
  let cells = runs.flatMap((run) =>
    run.text === undefined
      ? [{ ...run, marks: { ...run.marks } }]
      : [...run.text].map((text) => ({ text, marks: { ...run.marks } })),
  );
  const blank = (cell) =>
    cell.br ||
    (cell.text !== undefined &&
      !cell.marks.code &&
      /\s/u.test(cell.text) &&
      cell.text !== "\u00a0");
  while (cells.length && blank(cells[0])) cells.shift();
  while (cells.length && blank(cells.at(-1))) cells.pop();
  cells = cells.filter(
    (cell, index) => !(blank(cell) && !cell.br && (cells[index - 1]?.br || cells[index + 1]?.br)),
  );
  for (const key of ORDER)
    for (let from = 0; from < cells.length;) {
      let to = from + 1;
      const value = cells[from].marks[key];
      while (to < cells.length && cells[to].marks[key] === value) to++;
      if (value) {
        for (let at = from; at < to && blank(cells[at]); at++) delete cells[at].marks[key];
        for (let at = to - 1; at >= from && blank(cells[at]); at--) delete cells[at].marks[key];
      }
      from = to;
    }
  const result = [],
    same = (a, b) => [...ORDER, "code"].every((key) => a[key] === b[key]);
  for (const cell of cells) {
    const last = result.at(-1);
    if (cell.text !== undefined && last?.text !== undefined && same(last.marks, cell.marks))
      last.text += cell.text;
    else result.push(cell);
  }
  return result;
}
function readTree(nodes) {
  const tree = [];
  let loose = [];
  const settle = () => {
    const runs = tidy(readRuns(loose));
    if (runs.length) tree.push({ type: "p", runs });
    loose = [];
  };
  for (const node of nodes) {
    if (node.nodeType !== 1 || !BLOCK.test(node.tagName)) {
      // Formatting wrapped around whole blocks (some pastes do this) is not a paragraph of its own.
      if (
        node.nodeType === 1 &&
        node.querySelector("p,div,h1,h2,h3,h4,h5,h6,ul,ol,blockquote,pre,table,hr")
      ) {
        settle();
        tree.push(...readTree(node.childNodes));
      } else loose.push(node);
      continue;
    }
    settle();
    const tag = node.tagName;
    if (/^H[1-6]$/u.test(tag)) {
      const runs = tidy(readRuns(node.childNodes));
      if (runs.length) tree.push({ type: "h", level: Number(tag[1]), runs });
    } else if (tag === "UL" || tag === "OL") {
      const items = [];
      for (const child of node.childNodes) {
        if (child.tagName === "LI") items.push(readTree(child.childNodes));
        else {
          const more = readTree([child]);
          if (more.length && items.length) items.at(-1).push(...more);
          else if (more.length) items.push(more);
        }
      }
      if (items.length)
        tree.push({
          type: "list",
          ordered: tag === "OL",
          start: tag === "OL" ? Number(node.getAttribute("start") || 1) : 1,
          items,
        });
    } else if (tag === "BLOCKQUOTE") {
      const inside = readTree(node.childNodes);
      if (inside.length) tree.push({ type: "quote", inside });
    } else if (tag === "PRE") {
      const text = plainText(node).replace(/\n$/u, "");
      if (node.hasAttribute("data-raw")) {
        if (text.trim()) tree.push({ type: "raw", text });
      } else tree.push({ type: "code", lang: node.getAttribute("data-lang") || "", text });
    } else if (tag === "TABLE")
      tree.push({
        type: "table",
        align: (node.getAttribute("data-align") || "").split(","),
        rows: [...node.querySelectorAll("tr")].map((row) =>
          [...row.children].map((cell) => tidy(readRuns(cell.childNodes))),
        ),
      });
    else if (tag === "HR") tree.push({ type: "hr" });
    else tree.push(...readTree(node.childNodes));
  }
  settle();
  return tree;
}

// Each level is tried in turn until reading the Markdown back gives what the editor shows.
const PLAIN = 0,
  TAGS = 1,
  STRICT = 2;
const WRAP = { b: ["**", "**"], i: ["*", "*"], s: ["~~", "~~"] },
  TAG = { b: "strong", i: "em", s: "s" };
function writeText(text, { level, refs, cell, link }) {
  let out =
    level === STRICT
      ? text.replace(/[\\`*_[\]<&~:!]/gu, (character) => `&#${character.charCodeAt(0)};`)
      : text
          .replace(/\\(?=[!-/:-@[-`{-~])|`/gu, "\\$&")
          .replace(/\*/gu, (star, at) =>
            /\s/u.test(text[at - 1] ?? " ") && /\s/u.test(text[at + 1] ?? " ") ? star : "\\*",
          )
          .replace(/_/gu, (mark, at) =>
            /[\p{L}\p{N}_]/u.test(text[at - 1] ?? " ") && /[\p{L}\p{N}_]/u.test(text[at + 1] ?? " ")
              ? mark
              : "\\_",
          )
          .replace(/<(?=[a-z/!?])/giu, "\\<")
          .replace(/&(?=#?\w+;)/gu, "\\&")
          .replace(/~~/gu, "\\~\\~")
          .replace(link ? /[[\]]/gu : /\[(?=[^\]]*\][([])/gu, "\\$&")
          .replace(/(?<!\\)\[([^\]]+)\]/gu, (all, label) =>
            refs.has(label.toLowerCase().replace(/\s+/gu, " ")) ? `\\${all}` : all,
          );
  if (cell) out = out.replace(/\|/gu, "\\|");
  return out;
}
function writeCode(text, cell) {
  const fence = "`".repeat(
      Math.max(0, ...[...text.matchAll(/`+/gu)].map(([ticks]) => ticks.length)) + 1,
    ),
    pad = /^`|`$|^ .* $/u.test(text) ? " " : "";
  return `${fence}${pad}${cell ? text.replace(/\|/gu, "\\|") : text}${pad}${fence}`;
}
function writeRuns(runs, options, keys = ORDER) {
  if (!keys.length)
    return runs
      .map((run) =>
        run.br
          ? options.oneLine
            ? "<br>"
            : "\\\n"
          : (run.raw ??
            (run.marks.code ? writeCode(run.text, options.cell) : writeText(run.text, options))),
      )
      .join("");
  const [key, ...rest] = keys;
  let out = "";
  for (let from = 0; from < runs.length;) {
    const value = runs[from].marks[key];
    let to = from + 1;
    while (to < runs.length && runs[to].marks[key] === value) to++;
    const group = runs.slice(from, to);
    from = to;
    if (!value) {
      out += writeRuns(group, options, rest);
      continue;
    }
    if (key === "link") {
      let [href, title] = JSON.parse(value);
      const words = group.map((run) => run.text ?? "").join("");
      if (
        words === href &&
        group.length === 1 &&
        !group[0].marks.code &&
        /^https?:\/\/[^\s<>]+$/u.test(href) &&
        !ORDER.slice(1).some((mark) => group[0].marks[mark]) &&
        !title
      ) {
        out +=
          /[\w/]$/u.test(href) &&
          !options.cell &&
          options.level === PLAIN &&
          /^(?:\s|$)/u.test(runs[to]?.text ?? "")
            ? href
            : `<${href}>`;
        continue;
      }
      // The same address, spelled so that none of it can be read as Markdown.
      if (options.level === STRICT)
        href = href.replace(
          /[[\]()<>*_~`!\\]/gu,
          (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
        );
      const target =
        /[\s()<>\\]/u.test(href) || !href
          ? `<${href.replace(/[<>\\]/gu, "\\$&").replace(/\n/gu, "%0A")}>`
          : href;
      out += `[${writeRuns(group, { ...options, link: true }, rest)}](${options.cell ? target.replace(/\|/gu, "%7C") : target}${title ? ` "${title.replace(/["\\]/gu, "\\$&")}"` : ""})`;
    } else {
      const [before, after] =
        WRAP[key] && options.level === PLAIN
          ? WRAP[key]
          : [`<${TAG[key] || key}>`, `</${TAG[key] || key}>`];
      out += before + writeRuns(group, options, rest) + after;
    }
  }
  return out;
}
/** Words that would start a heading, list, quote or rule are kept as words. */
const guardLines = (text) =>
  text
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s+/u, "")
        .replace(/^(?:#{1,6}(?=\s|$)|[-+*](?=\s|$)|>|={1,}\s*$|-{2,}\s*$|~{3})/u, "\\$&")
        .replace(/^(\d{1,9})([.)])(?=\s|$)/u, "$1\\$2"),
    )
    .join("\n");
const indent = (text, first, next) =>
  text
    .split("\n")
    .map((line, index) => (index ? (line ? next + line : "") : first + line))
    .join("\n");
function writeBlock(block, options) {
  switch (block.type) {
    case "p":
      return guardLines(writeRuns(block.runs, options));
    case "h":
      return `${"#".repeat(block.level)} ${writeRuns(block.runs, { ...options, oneLine: true }).replace(/(#+)$/u, "\\$1")}`;
    case "quote":
      return writeTree(block.inside, options)
        .split("\n")
        .map((line) => (line ? `> ${line}` : ">"))
        .join("\n");
    case "code": {
      const fence = "`".repeat(
        Math.max(3, ...[...block.text.matchAll(/`+/gu)].map(([ticks]) => ticks.length + 1)),
      );
      return `${fence}${block.lang}\n${block.text}${block.text ? "\n" : ""}${fence}`;
    }
    case "raw":
      return block.text;
    case "hr":
      return "---";
    case "table": {
      const width = Math.max(...block.rows.map((row) => row.length)),
        line = (cells) =>
          `| ${Array.from({ length: width }, (_, index) => cells[index] ?? "").join(" | ")} |`;
      const rows = block.rows.map((row) =>
        line(row.map((runs) => writeRuns(runs, { ...options, cell: true, oneLine: true }))),
      );
      return [
        rows[0],
        line(
          Array.from(
            { length: width },
            (_, index) =>
              ({ left: ":---", right: "---:", center: ":---:" })[block.align[index]] || "---",
          ),
        ),
        ...rows.slice(1),
      ].join("\n");
    }
    case "list": {
      const spaced = block.items.some(
        (item) => item.filter((part) => part.type !== "list").length > 1,
      );
      return block.items
        .map((item, index) => {
          const marker = block.ordered
            ? `${block.start + index}${options.other ? ")" : "."} `
            : options.other
              ? "* "
              : "- ";
          return indent(
            writeTree(item, { ...options, other: false }, spaced ? "\n\n" : "\n"),
            marker,
            " ".repeat(marker.length),
          ).trimEnd();
        })
        .join(spaced ? "\n\n" : "\n");
    }
  }
}
const listKind = (text) => /^[-+*] /u.exec(text)?.[0][0] || /^\d+([.)]) /u.exec(text)?.[1] || "";
/** Two lists in a row need different markers, or they would become one. */
const usesOther = (block, before) =>
  block.type === "list" && listKind(before) === (block.ordered ? "." : "-");
function writeTree(tree, options, gap = "\n\n") {
  let out = "",
    last = "";
  tree.forEach((block, index) => {
    const text = writeBlock(block, { ...options, other: index > 0 && usesOther(block, last) });
    out +=
      (index ? (block.type === "list" && tree[index - 1].type !== "list" ? gap : "\n\n") : "") +
      text;
    last = text;
  });
  return out;
}

/** What a tree means, for comparing: an address shown as itself is a link either way. */
const meaning = (tree) =>
  JSON.stringify(tree, (key, value) => {
    if (key !== "runs" && !(Array.isArray(value) && value[0]?.marks)) return value;
    return tidy(
      value.map((run) => {
        const marks = { ...run.marks };
        if (marks.link) {
          const [href] = JSON.parse(marks.link);
          if (run.text && [href, href.replace(/^(?:mailto:|http:\/\/)/u, "")].includes(run.text))
            delete marks.link;
        }
        return { ...run, marks };
      }),
    ).map(({ text, raw, br, marks }) => [
      text ?? null,
      raw?.trim() ?? null,
      Boolean(br),
      [...ORDER, "code"].map((mark) => marks[mark] || 0),
    ]);
  });

/** One editor element showing one Markdown draft. */
export class MarkdownPage {
  constructor(element) {
    this.element = element;
    this.records = new Map();
    this.serial = 0;
    this.head = "";
    this.refs = new Set();
  }
  make(html) {
    const template = this.element.ownerDocument.createElement("template");
    template.innerHTML = html;
    return template.content;
  }
  /** Show `text`. Blocks that are already on the page stay in place, so a caret in them is not disturbed. */
  load(text) {
    const { head, refs, blocks } = readBlocks(text),
      shown = [...this.element.childNodes];
    this.head = head;
    this.refs = refs;
    const known = (node) => {
      const record = this.recordOf(node);
      return record ? record.raw : null;
    };
    const spare =
      shown.at(-1)?.nodeType === 1 &&
      !shown.at(-1).hasAttribute("data-md") &&
      !shown.at(-1).textContent
        ? shown.pop()
        : null;
    spare?.remove();
    let start = 0,
      end = 0;
    while (
      start < shown.length &&
      start < blocks.length &&
      known(shown[start]) === blocks[start].raw
    )
      start++;
    while (
      end < shown.length - start &&
      end < blocks.length - start &&
      known(shown[shown.length - 1 - end]) === blocks[blocks.length - 1 - end].raw
    )
      end++;
    const after = shown[shown.length - end] || null;
    for (const node of shown.slice(start, shown.length - end)) node.remove();
    for (const block of blocks.slice(start, blocks.length - end))
      this.element.insertBefore(this.make(block.html), after);
    [...this.element.children].forEach((node, index) => {
      const id = String(++this.serial);
      node.setAttribute("data-md", id);
      this.records.set(id, {
        raw: blocks[index].raw,
        gap: blocks[index].gap,
        next: index + 1 < blocks.length ? String(this.serial + 1) : null,
        html: node.outerHTML,
      });
    });
    // Somewhere to write on an empty page, and after a block that Enter does not leave.
    if (!blocks.length || /^(?:PRE|TABLE|HR)$/u.test(this.element.lastElementChild.tagName))
      this.element.append(this.make("<p><br></p>"));
  }
  /** The record of a block that is exactly as it was loaded. */
  recordOf(node) {
    const record = node.nodeType === 1 ? this.records.get(node.getAttribute("data-md")) : null;
    return record && record.html === node.outerHTML ? record : null;
  }
  write(tree, before) {
    let text = "";
    const wanted = meaning(tree);
    for (const level of [PLAIN, TAGS, STRICT]) {
      text = tree
        .map((block) =>
          writeBlock(block, { level, refs: this.refs, other: usesOther(block, before) }),
        )
        .join("\n\n");
      if (
        meaning(
          readTree(
            this.make(
              readBlocks(text)
                .blocks.map((block) => block.html)
                .join(""),
            ).childNodes,
          ),
        ) === wanted
      )
        break;
    }
    return text;
  }
  text() {
    const parts = [];
    let loose = [];
    const push = (nodes, id = null) => {
      for (const block of readTree(nodes)) parts.push({ block, id });
    };
    for (const node of this.element.childNodes) {
      if (node.nodeType !== 1 || !BLOCK.test(node.tagName)) {
        loose.push(node);
        continue;
      }
      if (loose.length) {
        push(loose);
        loose = [];
      }
      const record = this.recordOf(node);
      if (record) parts.push({ record, node, id: node.getAttribute("data-md") });
      else push([node], node.getAttribute("data-md"));
    }
    if (loose.length) push(loose);
    if (!parts.length) return "";
    let out = this.head,
      last = null,
      lastText = "";
    for (const part of parts) {
      const from = last && this.records.get(last.id),
        kept = Boolean(from && from.next === part.id && part.id !== null);
      let text = part.record?.raw;
      // A list that has come to follow another one is written again, with its own marker.
      if (
        part.record &&
        last &&
        !kept &&
        listKind(lastText) &&
        listKind(lastText) === listKind(text)
      )
        text = this.write(readTree([part.node]), lastText);
      text ??= this.write([part.block], lastText);
      if (last)
        out +=
          kept && (from.gap.split("\n").length > 2 || (last.record && part.record))
            ? from.gap
            : "\n\n";
      out += text;
      last = part;
      lastText = text;
    }
    const tail = [...this.records.values()].findLast((record) => record.next === null);
    return out + (tail ? tail.gap : "\n");
  }
}
