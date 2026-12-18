import {
    absolute,
    readPublic,
    chartPaths,
    guides,
    url,
    type Filters,
} from "./public-music";
import { directoryPath, kinds } from "./directory";
const escape = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
function xml(paths: string[], index = false) {
    const [root, node] = index
        ? ["sitemapindex", "sitemap"]
        : ["urlset", "url"];
    return new Response(
        '<?xml version="1.0" encoding="UTF-8"?>\n<' +
            root +
            ' xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
            paths
                .map(
                    (path) =>
                        "<" +
                        node +
                        "><loc>" +
                        escape(absolute(path)) +
                        "</loc></" +
                        node +
                        ">",
                )
                .join("\n") +
            "</" +
            root +
            ">",
        {
            headers: {
                "Content-Type": "application/xml; charset=utf-8",
                "Cache-Control": "no-store",
            },
        },
    );
}
const summary = async () =>
    (await readPublic("map/index")) as Filters & {
        counts: { kind: string; pages: number; directoryPages: number }[];
    };
export async function indexMap() {
    const { counts } = await summary();
    return xml(
        [
            "/sitemaps/pages.xml",
            ...counts.flatMap(({ kind, pages }) =>
                Array.from(
                    { length: pages },
                    (_, i) => "/sitemaps/" + kind + "-" + (i + 1) + ".xml",
                ),
            ),
        ],
        true,
    );
}
export async function segment(file: string) {
    if (file === "pages.xml") {
        const info = await summary();
        const community = info.counts.some(
            (c) => ["list", "review"].includes(c.kind) && c.pages > 0,
        );
        return xml([
            "/",
            "/discover",
            "/new-releases",
            "/charts",
            ...(community ? ["/community"] : []),
            "/guides",
            ...guides.map((g) => "/guides/" + g.slug),
            ...chartPaths(info),
            ...kinds.flatMap((kind) =>
                Array.from(
                    {
                        length:
                            info.counts.find((c) => c.kind === kind)
                                ?.directoryPages ?? 0,
                    },
                    (_, i) => directoryPath(kind, i + 1),
                ),
            ),
        ]);
    }
    const m =
        /^(artist|album|track|listener|list|review)-([1-9]\d{0,4})\.xml$/.exec(
            file,
        );
    if (m) {
        const { items } = (await readPublic(
            "map/" + m[1] + "?page=" + m[2],
        )) as { items: { id: string; label: string }[] };
        if (items.length)
            return xml(items.map((r) => url(m[1]!, r.id, r.label)));
    }
    return new Response(null, { status: 404 });
}
