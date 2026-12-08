// Adapted from Scoop workspace, static/editor-history.mjs.
const sameSelection = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const collapsed = (selection) => selection && sameSelection(selection.anchor, selection.focus);

// Each entry keeps both the rich text and the selection at the edit boundary.
// Spaces finish the preceding word; the next word starts a new undo step.
class WordHistory {
  constructor(limit = 200) {
    this.limit = limit;
    this.clear();
  }
  clear() {
    this.past = [];
    this.future = [];
    this.breakGroup();
  }
  breakGroup() {
    this.group = null;
  }
  record(before, after, inputType = "", data = null) {
    if (before.html === after.html) return;
    let kind = null,
      changed = data;
    if (
      inputType === "insertText" &&
      typeof data === "string" &&
      data &&
      !/[\r\n]/u.test(data) &&
      !/\s\S/u.test(data)
    )
      kind = "typing";
    if (
      ["deleteContentBackward", "deleteContentForward"].includes(inputType) &&
      collapsed(before.selection)
    ) {
      kind = inputType;
      let start = 0,
        end = 0;
      while (start < after.text.length && before.text[start] === after.text[start]) start++;
      while (
        end < after.text.length - start &&
        before.text[before.text.length - 1 - end] === after.text[after.text.length - 1 - end]
      )
        end++;
      changed = before.text.slice(start, before.text.length - end);
      if (!changed || /[\r\n]/u.test(changed)) kind = null;
    }
    const last = this.past.at(-1);
    const joins =
      kind &&
      this.group?.kind === kind &&
      last &&
      last.after.html === before.html &&
      sameSelection(last.after.selection, before.selection) &&
      !(this.group.endsInSpace && /\S/u.test(changed));
    if (joins) last.after = after;
    else {
      this.past.push({ before, after });
      if (this.past.length > this.limit) this.past.shift();
    }
    this.future = [];
    this.group = kind ? { kind, endsInSpace: /\s$/u.test(changed) } : null;
  }
  undo() {
    this.breakGroup();
    const entry = this.past.pop();
    if (!entry) return null;
    this.future.push(entry);
    return entry.before;
  }
  redo() {
    this.breakGroup();
    const entry = this.future.pop();
    if (!entry) return null;
    this.past.push(entry);
    return entry.after;
  }
}

function point(root, node, offset) {
  if (!node || !root.contains(node)) return null;
  const path = [];
  while (node !== root) {
    path.unshift(Array.prototype.indexOf.call(node.parentNode.childNodes, node));
    node = node.parentNode;
  }
  return { path, offset };
}
function capture(editor) {
  const selection = editor.ownerDocument.getSelection();
  const anchor = point(editor, selection.anchorNode, selection.anchorOffset);
  const focus = point(editor, selection.focusNode, selection.focusOffset);
  return {
    html: editor.innerHTML,
    text: editor.textContent,
    selection: anchor && focus ? { anchor, focus } : null,
  };
}
function restore(editor, snapshot) {
  editor.innerHTML = snapshot.html;
  editor.focus();
  const resolve = ({ path, offset }) => {
    let node = editor;
    for (const index of path) node = node.childNodes[index] || node;
    return [node, Math.min(offset, node.nodeType === 3 ? node.length : node.childNodes.length)];
  };
  const selection = editor.ownerDocument.getSelection();
  if (snapshot.selection) {
    selection.setBaseAndExtent(
      ...resolve(snapshot.selection.anchor),
      ...resolve(snapshot.selection.focus),
    );
  } else {
    const range = editor.ownerDocument.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }
}

export function attachEditorHistory(editor, onChange) {
  const history = new WordHistory();
  let current = capture(editor),
    beforeInput = null,
    transaction = false,
    composition = null;
  function apply(snapshot) {
    if (!snapshot) return;
    restore(editor, snapshot);
    current = capture(editor);
    beforeInput = null;
    onChange();
  }
  const api = {
    get canUndo() {
      return history.past.length > 0;
    },
    get canRedo() {
      return history.future.length > 0;
    },
    reset() {
      history.clear();
      current = capture(editor);
      beforeInput = null;
    },
    undo() {
      if (!composition) apply(history.undo());
    },
    redo() {
      if (!composition) apply(history.redo());
    },
    transact(operation) {
      const before = capture(editor);
      history.breakGroup();
      transaction = true;
      try {
        operation();
      } finally {
        transaction = false;
        beforeInput = null;
        current = capture(editor);
        history.record(before, current);
        onChange();
      }
    },
  };
  editor.addEventListener("beforeinput", (event) => {
    if (transaction || composition) return;
    if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
      if (event.cancelable) {
        event.preventDefault();
        api[event.inputType === "historyUndo" ? "undo" : "redo"]();
      }
      return;
    }
    beforeInput = capture(editor);
    if (event.inputType !== "insertText" && !event.inputType.startsWith("deleteContent"))
      history.breakGroup();
  });
  editor.addEventListener("input", (event) => {
    if (transaction || composition || event.isComposing) return;
    // Some browser edits (e.g. autocorrect) omit beforeinput. Retain their
    // previous content from the last recorded state rather than losing undo.
    if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
      restore(editor, current);
      api[event.inputType === "historyUndo" ? "undo" : "redo"]();
      return;
    }
    const after = capture(editor);
    history.record(beforeInput || current, after, event.inputType, event.data);
    current = after;
    beforeInput = null;
    onChange();
  });
  editor.addEventListener("compositionstart", () => {
    history.breakGroup();
    composition = capture(editor);
    beforeInput = null;
  });
  editor.addEventListener("compositionend", () => {
    if (!composition) return;
    current = capture(editor);
    history.record(composition, current);
    composition = null;
    onChange();
  });
  editor.addEventListener("keydown", (event) => {
    if (event.isComposing || composition) return;
    const key = event.key.toLowerCase();
    if ((event.metaKey || event.ctrlKey) && !event.altKey && (key === "z" || key === "y")) {
      event.preventDefault();
      api[key === "y" || event.shiftKey ? "redo" : "undo"]();
    } else if (/^(Arrow|Home$|End$|Page)/u.test(event.key)) history.breakGroup();
  });
  editor.addEventListener("pointerdown", () => history.breakGroup());
  editor.addEventListener("blur", () => history.breakGroup());
  return api;
}
