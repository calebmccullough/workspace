import { expect, it } from "vite-plus/test";
import { captureWebPage, openWebPageArchive } from "./workspaceWebPage";
import { webPageFilename, workspaceWebPageIdentity } from "./workspaceWebPageIdentity";

it("saves the full page with local styling and images and retains its origin without active content", async () => {
  const url = "https://publisher.example.org/story";
  const fetches: string[] = [];
  const body =
    '<title>Night crossings</title><link rel="stylesheet" href="/app.css"><form><main><h1>Night ferry</h1><img src="/boat.png" onload="unused()"><a href="/next">Next</a></main></form><iframe src="/other"></iframe><script src="/script"></script>';
  const result = await captureWebPage(url, async (req) => {
    fetches.push(req.url);
    switch (req.url) {
      case url:
        return { url: req.url, body, mime: "text/html" };
      case "https://publisher.example.org/app.css":
        return {
          url: req.url,
          mime: "text/css",
          body: "main{color:navy;background-image:url(boat.png)}",
        };
      case "https://publisher.example.org/boat.png":
        return { url: req.url, mime: "image/png", body: "iVBORw0KGgo=" };
      default:
        throw Error("unexpected request");
    }
  });
  expect(fetches.sort()).toEqual(
    [url, "https://publisher.example.org/boat.png", "https://publisher.example.org/app.css"].sort(),
  );
  expect(result.title).toBe("Night crossings");
  expect(result.html).toContain("main{color:navy");
  expect(result.html).toContain('src="data:image/png;base64,');
  expect(result.html).not.toMatch(/<script|<iframe|onload=|href="\/next"|<form/);
  const reopened = openWebPageArchive(
    result.html + '<meta http-equiv="refresh" content="0"><script>unused()</script>',
  );
  expect(reopened.url).toBe(url);
  expect(reopened.html).toContain("Night ferry");
  expect(reopened.html).toContain("img-src data:");
  expect(reopened.html).not.toMatch(/http-equiv="refresh"|<script/);
  const file = webPageFilename(result.title, url, 2);
  expect(workspaceWebPageIdentity("sources/" + file)).toEqual({
    title: "Night crossings",
    domain: "publisher.example.org",
  });
});

it("retains readable page contents when an optional resource is unavailable", async () => {
  const url = "https://publisher.example.org/story";
  const result = await captureWebPage(url, async (input) => {
    if (input.kind !== "document") throw Error("denied");
    return { url, mime: "text/html", body: "<article>Saved text<img src='/lost.jpg'></article>" };
  });
  expect(result.html).toContain("Saved text");
  expect(result.omitted).toBe(1);
});
