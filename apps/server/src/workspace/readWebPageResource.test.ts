import * as NodeEvents from "node:events";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- the HTTPS fixture supplies the Node readable returned by https.get.
import * as NodeStream from "node:stream";
import * as NodeZlib from "node:zlib";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "@effect/vitest";
import { vi } from "vite-plus/test";
import { publicPageUrl, readWebPageResource } from "./readWebPageResource.ts";
describe("public page source URLs", () => {
  it("accepts ordinary public websites and rejects private targets before connecting", () => {
    expect(publicPageUrl("https://www.example.com/story").hostname).toBe("www.example.com");
    for (const url of [
      "file:///report.html",
      "http://127.0.0.1/",
      "http://localhost/",
      "https://[::1]/",
      "http://10.2.0.8/",
      "http://intranet/",
      "https://example.com:8443/",
      "https://user:secret@example.com/",
    ]) {
      expect(() => publicPageUrl(url)).toThrow();
    }
  });
});

const request = vi.hoisted(() => vi.fn());
vi.mock("node:https", () => ({ get: request }));
function reply(status: number, headers: Record<string, string>, data: Buffer) {
  request.mockImplementationOnce((_url, _options, receive) => {
    const body = Object.assign(NodeStream.Readable.from([data]), { statusCode: status, headers });
    receive(body);
    return new NodeEvents.EventEmitter();
  });
}
it.effect("records decoded text and checks each redirect before requesting another resource", () =>
  Effect.gen(function* () {
    const target = "https://publisher.example.org/";
    reply(
      200,
      { "content-type": "text/html; charset=utf-8", "content-encoding": "gzip" },
      NodeZlib.gzipSync("<h1>Headline</h1>"),
    );
    expect(yield* readWebPageResource({ kind: "document", url: target })).toEqual({
      url: target,
      mime: "text/html",
      body: "<h1>Headline</h1>",
    });
    reply(302, { location: "http://localhost/other" }, Buffer.alloc(0));
    const issue = yield* Effect.flip(readWebPageResource({ kind: "document", url: target }));
    expect(issue.message).toMatch(/public/);
    expect(request).toHaveBeenCalledTimes(2);
  }),
);
