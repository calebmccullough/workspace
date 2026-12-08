// @effect-diagnostics nodeBuiltinImport:off - Resolve and pin public endpoints at socket creation.
import * as NodeDns from "node:dns";
import * as NodeHttp from "node:http";
import * as NodeHttps from "node:https";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodeZlib from "node:zlib";
import {
  ProjectWebPageError,
  type WebPageResourceInput,
  type WebPageResourceResult,
} from "@t3tools/contracts";
import { isPublicFaviconHost, normalizeHostname } from "@t3tools/shared/hostClassification";
import * as Effect from "effect/Effect";
import { isGloballyRoutable } from "../mcp/McpWebhookTransport.ts";

const publicAddress = (address: string) =>
  isGloballyRoutable(address) &&
  !Object.values(NodeOS.networkInterfaces()).some((entries) =>
    entries?.some((entry) => entry.address === address),
  );

export function publicPageUrl(value: string): URL {
  const url = new URL(value);
  const host = normalizeHostname(url.hostname);
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    !isPublicFaviconHost(host) ||
    (!NodeNet.isIP(host) && !host.includes(".")) ||
    (NodeNet.isIP(host) && !publicAddress(host))
  )
    throw new Error("Enter a public HTTP or HTTPS webpage address.");
  return url;
}

const lookup: NodeNet.LookupFunction = (host, options, callback) =>
  NodeDns.lookup(host, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "");
    if (!addresses.length || !addresses.every(({ address }) => publicAddress(address)))
      return callback(new Error("This address does not resolve to a public website."), "");
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0]!.address, addresses[0]!.family);
  });

const limits = {
  document: 2_500_000,
  stylesheet: 800_000,
  image: 2_000_000,
  font: 600_000,
} as const;
const formats = {
  document: /^(?:text\/html|application\/xhtml\+xml)$/,
  stylesheet: /^text\/css$/,
  image: /^image\/(?:png|jpe?g|gif|webp|avif|svg\+xml|x-icon|vnd\.microsoft\.icon)$/,
  font: /^(?:font\/(?:woff2?|ttf|otf)|application\/(?:font-woff|vnd\.ms-fontobject))$/,
};

async function readResource(
  input: WebPageResourceInput,
  signal: AbortSignal,
): Promise<WebPageResourceResult> {
  const stop = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
  let url = publicPageUrl(input.url);
  for (let redirects = 0; redirects <= 5; redirects++) {
    const transport = url.protocol === "https:" ? NodeHttps : NodeHttp;
    const res = await new Promise<NodeHttp.IncomingMessage>((resolve, reject) => {
      const req = transport.get(
        url,
        {
          lookup,
          agent: false,
          signal: stop,
          headers: {
            "user-agent": "Mozilla/5.0 (compatible; Workspace/1.0; saved page reader)",
            "accept-encoding": "gzip, br, deflate",
            accept: input.kind === "document" ? "text/html,application/xhtml+xml" : "*/*",
          },
        },
        resolve,
      );
      req.on("error", reject);
    });
    try {
      const status = res.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
        url = publicPageUrl(new URL(res.headers.location, url).href);
        continue;
      }
      if (status < 200 || status >= 300)
        throw new Error("The website returned HTTP " + status + ".");
      const contentType = res.headers["content-type"] ?? "";
      const mime = contentType.split(";")[0]!.trim().toLowerCase();
      if (!formats[input.kind].test(mime))
        throw new Error("The website did not return the requested file type.");
      const encoding = res.headers["content-encoding"];
      const decoder =
        encoding === "gzip"
          ? NodeZlib.createGunzip()
          : encoding === "br"
            ? NodeZlib.createBrotliDecompress()
            : encoding === "deflate"
              ? NodeZlib.createInflate()
              : null;
      if (encoding && encoding !== "identity" && !decoder)
        throw new Error("Unexpected content encoding.");
      const chunks: Buffer[] = [];
      let size = 0;
      const stream = decoder ? res.pipe(decoder) : res;
      const abort = () => stream.destroy(new Error("Page request cancelled."));
      stop.addEventListener("abort", abort, { once: true });
      res.once("error", abort);
      try {
        for await (const part of stream) {
          size += part.length;
          if (size > limits[input.kind])
            throw new Error("This webpage or resource exceeds the capture size limit.");
          chunks.push(Buffer.from(part));
        }
      } finally {
        stop.removeEventListener("abort", abort);
        res.removeListener("error", abort);
        decoder?.destroy();
      }
      const bytes = Buffer.concat(chunks);
      let body: string;
      if (input.kind === "document" || input.kind === "stylesheet") {
        const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1] ?? "utf-8";
        body = new TextDecoder(charset).decode(bytes);
      } else body = bytes.toString("base64");
      return { url: url.href, mime, body };
    } finally {
      res.destroy();
    }
  }
  throw new Error("The website redirected too many times.");
}

export const readWebPageResource = (input: WebPageResourceInput) =>
  Effect.tryPromise({
    try: (signal) => readResource(input, signal),
    catch: (error) =>
      new ProjectWebPageError({
        message: error instanceof Error ? error.message : "Could not read this webpage.",
      }),
  });
