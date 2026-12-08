import { describe, expect, it } from "vite-plus/test";
import { makeReviewItem, suggestedProjectId } from "./workspaceIntake";

describe("project inbox", () => {
  it("remembers a decision across rescans while treating revised source content as new", async () => {
    const item = await makeReviewItem(
      "local",
      "minutes.txt",
      "Budget review\nAction item: Send Friday's table",
      "minutes.txt",
    );
    const again = await makeReviewItem("local", "minutes.txt", item.contents, item.origin);
    const updated = await makeReviewItem(
      "local",
      "minutes.txt",
      item.contents + " (updated)",
      item.origin,
    );
    expect(again.id).toBe(item.id);
    expect(updated.id).not.toBe(item.id);
    expect(item.task).toBe("Send Friday's table");
    expect(suggestedProjectId(item, [{ id: "one", title: "Budget review" }])).toBe("one");
    expect(
      suggestedProjectId(item, [
        { id: "one", title: "Budget review" },
        { id: "two", title: "Budget" },
      ]),
    ).toBe("");
  });
  it("reads structured connector suggestions, keeping original text and safe source links", async () => {
    const input = JSON.stringify({
      title: "A reply",
      excerpt: "I'll send it",
      task: "Track the reply",
      sourceUrl: "https://example.org/mail/1",
    });
    const item = await makeReviewItem(
      "local",
      "reply.workspace.json",
      input,
      "project/inbox/reply.workspace.json",
      "id",
    );
    expect(item.contents).toBe(input);
    expect(item.sourceUrl).toBe("https://example.org/mail/1");
    expect(item.suggestedProject).toBe("id");
    const unsafe = await makeReviewItem(
      "local",
      "x.workspace.json",
      JSON.stringify({ excerpt: "Text", sourceUrl: "javascript:alert(1)" }),
      "x",
    );
    expect(unsafe.sourceUrl).toBeUndefined();
    await expect(makeReviewItem("local", "x.workspace.json", "{}", "x")).rejects.toThrow("excerpt");
  });
});
