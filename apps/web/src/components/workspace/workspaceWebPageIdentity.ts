const suffix = ".webpage.html";
// oxlint-disable-next-line t3code/no-em-dash-copy -- stable filename delimiter for the on-disk archive format.
const separator = " — ";

export function workspaceWebPageIdentity(path: string): { title: string; domain: string } | null {
  const name = path.split("/").at(-1) ?? "";
  if (!name.toLowerCase().endsWith(suffix)) return null;
  const stem = name.slice(0, -suffix.length).replace(/ \(\d+\)$/, "");
  const split = stem.lastIndexOf(separator);
  return {
    title: split === -1 ? stem : stem.slice(0, split),
    domain: split === -1 ? "" : stem.slice(split + separator.length),
  };
}

export function webPageFilename(title: string, url: string, copy: number) {
  const host = new URL(url).hostname;
  // Reserve room for the domain and a collision suffix within the filesystem's UTF-8 limit.
  const safe =
    (title || host)
      .normalize()
      .replace(/[<>:"/\\|?*\p{Cc}]/gu, " ")
      .replace(/\s+/gu, " ")
      .trim()
      .replace(/^[. ]+/, "") || host;
  let stem = "";
  for (const char of safe) {
    if (new TextEncoder().encode(stem + char).length > 120) break;
    stem += char;
  }
  return stem + separator + host.slice(-90) + (copy > 1 ? " (" + copy + ")" : "") + suffix;
}
