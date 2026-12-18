import type { MbArtist } from "./types";

type Claim = { rank?: string; mainsnak?: { datavalue?: { value?: string } } };
type Entity = {
    claims?: {
        P18?: Claim[];
        P434?: Claim[];
        P2722?: Claim[];
        P31?: { mainsnak?: { datavalue?: { value?: { id?: string } } } }[];
    };
    sitelinks?: Record<string, { title: string }>;
};
type Intro = {
    pageimage?: string;
    title: string;
    extract?: string;
    pageprops?: { disambiguation?: string; wikibase_item?: string };
};
type Info = {
    width: number;
    height: number;
    mime: string;
    thumburl?: string;
    extmetadata?: {
        Artist?: { value: string };
        LicenseShortName?: { value: string };
    };
};
type Pages<T> = { query?: { pages?: Record<string, T> } };
type Candidate = { file: string; priority: number };

// Prefer reviewed portraits over grainy event photos, montages and logos.
const selections: Record<string, string> = {
    "a74b1b7f-71a5-4011-9441-d0b5e4122711":
        "RadioheadMadrid081125-163 (54919148531).jpg",
    "87c5dedd-371d-4a53-9f7f-80522fb7f3cb":
        "Bjork Orkestral Paris (cropped).png",
    "f181961b-20f7-459e-89de-920ef03c7ed0": "The Strokes by Roger Woolman.jpg",
    "ada7a83c-e3e1-40f1-93f9-3e73dbc9298a":
        "Arctic Monkeys - Orange Stage - Roskilde Festival 2014.jpg",
    "83d91898-7763-47d7-b03b-b92132375c47": "Pink Floyd, 1971 (HQ).jpg",
    "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d":
        "The Beatles 1963 Dezo Hoffman Capitol Records press photo 2.jpg",
    "056e4f3e-d505-4dad-8ec1-d04f521cbb56": "Daft Punk in 2013 2- centered.jpg",
    "0383dadf-2a4e-4d10-a46a-e9e041da8eb3":
        "Queen A Night At The Opera (1975 Elektra publicity photo 02).jpg",
};

async function wiki<T>(
    host: string,
    params: Record<string, string>,
): Promise<T | null> {
    const url = new URL(`https://${host}/w/api.php`);
    url.search = new URLSearchParams({ ...params, format: "json" }).toString();
    try {
        const res = await fetch(url, {
            headers: {
                "User-Agent":
                    process.env.MUSICBRAINZ_USER_AGENT ??
                    "MeloList/0.1 (https://melolist.com)",
                Accept: "application/json",
            },
            signal: AbortSignal.timeout(4500),
        });
        if (res.ok) return (await res.json()) as T;
    } catch {
        /* Optional data should never block a catalog profile. */
    }
    return null;
}

function clean(s = "") {
    return s
        .replace(/<[^>]*>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 160);
}

export function photoScore(file: string, w: number, h: number, group: boolean) {
    if (
        !/\.(?:jpe?g|png|webp)$/i.test(file) ||
        /(?:^|[\s_.,-])(logo|signature|wordmark|cover|poster|monument|statue|flag|autograph|collage|montage|composite|symbol|advert|banner|album|gravestone|mural|plaque|billboard|drawing|caricature|seal|tomb)(?:[\s_.,-]|$)/i.test(
            file,
        )
    )
        return -Infinity;
    const ratio = w / h;
    if (
        Math.min(w, h) < 250 ||
        Math.max(w, h) < 480 ||
        ratio < 0.44 ||
        ratio > 2.65
    )
        return -Infinity;
    const fit = Math.abs(Math.log(ratio / (group ? 1.65 : 0.91)));
    return (
        Math.min(20, Math.min(w, h) / 42) -
        25 * fit +
        (group && w < h ? -25 : 0)
    );
}

async function choosePhoto(candidates: Candidate[], group: boolean) {
    const files = new Map<string, number>();
    for (const { file, priority } of candidates) {
        const key = file.replaceAll("_", " ").trim();
        if (
            key &&
            !key.includes("|") &&
            Number.isFinite(photoScore(key, 800, 800, group))
        )
            files.set(key, Math.max(priority, files.get(key) ?? 0));
    }
    if (!files.size) return null;
    const names = [...files.keys()].slice(0, 6);
    const data = await wiki<Pages<{ title: string; imageinfo?: Info[] }>>(
        "commons.wikimedia.org",
        {
            action: "query",
            titles: names.map((f) => "File:" + f).join("|"),
            prop: "imageinfo",
            iiprop: "size|extmetadata|mime|url",
            iiurlwidth: "1280",
            iiextmetadatafilter: "Artist|LicenseShortName",
        },
    );
    let best = null,
        high = -Infinity;
    for (const page of Object.values(data?.query?.pages ?? {})) {
        const info = page.imageinfo?.[0];
        if (!info || !/^image\/(?:jpeg|png|webp)$/.test(info.mime)) continue;
        const file = page.title.slice(5);
        const score =
            (files.get(file) ?? 0) +
            photoScore(file, info.width, info.height, group);
        if (!Number.isFinite(score) || score <= high || !files.has(file))
            continue;
        high = score;
        const src = info.thumburl?.split("?")[0];
        best = {
            file,
            author: clean(info.extmetadata?.Artist?.value),
            license: clean(info.extmetadata?.LicenseShortName?.value),
            url:
                src &&
                /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\//.test(
                    src,
                )
                    ? src
                    : commonsPath(file),
        };
    }
    return best;
}
function commonsPath(file: string) {
    return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=1280`;
}

export function artistConnections(mb: MbArtist) {
    const members = new Map<
        string,
        { mbid: string; name: string; former: boolean }
    >();
    for (const rel of mb.relations ?? []) {
        const a = rel.artist;
        if (
            rel.type !== "member of band" ||
            !a ||
            a.id === mb.id ||
            !/^[0-9a-f-]{36}$/i.test(a.id)
        )
            continue;
        if (!members.has(a.id) || !rel.ended)
            members.set(a.id, {
                mbid: a.id,
                name: a.name,
                former: !!rel.ended,
            });
    }
    return [...members.values()]
        .sort(
            (a, b) =>
                Number(a.former) - Number(b.former) ||
                a.name.localeCompare(b.name),
        )
        .slice(0, 40);
}

// Exact external-ID search only. Never infer an artist from a name match.
async function linkedEntity(mbid: string) {
    if (!/^[a-f0-9-]{36}$/i.test(mbid)) return;
    const search = await wiki<{ query?: { search?: { title: string }[] } }>(
        "www.wikidata.org",
        {
            action: "query",
            list: "search",
            srsearch: "haswbstatement:P434=" + mbid,
            srnamespace: "0",
            srlimit: "2",
            srprop: "",
        },
    );
    const results = search?.query?.search;
    if (results?.length === 1 && /^Q\d+$/.test(results[0]!.title))
        return results[0]!.title;
}

const languages = [
    "fr",
    "de",
    "es",
    "it",
    "pt",
    "ja",
    "ko",
    "nl",
    "pl",
    "sv",
    "ru",
    "zh",
    "ar",
];

// These are sitelinks of the exact item, never a search by stage name.
async function translatedPhotos(entity: Entity | undefined, qid: string) {
    const pages = languages
        .flatMap((lang) => {
            const title = entity?.sitelinks?.[lang + "wiki"]?.title;
            return title && !title.includes("|") ? [{ title, lang }] : [];
        })
        .slice(0, 3);
    return (
        await Promise.all(
            pages.map(async ({ lang, title }) => {
                const data = await wiki<Pages<Intro>>(lang + ".wikipedia.org", {
                    action: "query",
                    titles: title,
                    prop: "pageimages|pageprops",
                    pilicense: "free",
                    piprop: "name",
                    redirects: "1",
                    ppprop: "disambiguation|wikibase_item",
                });
                const page = Object.values(data?.query?.pages ?? {})[0];
                return page?.pageimage &&
                    page.pageprops?.wikibase_item === qid &&
                    page.pageprops?.disambiguation === undefined
                    ? [{ file: page.pageimage, priority: 12 }]
                    : [];
            }),
        )
    ).flat();
}

async function depictsPhotos(qid: string) {
    // Commons structured data P180 identifies the actual subject, unlike
    // text search which also returns venues, records and namesakes.
    const data = await wiki<{ query?: { search?: { title: string }[] } }>(
        "commons.wikimedia.org",
        {
            action: "query",
            list: "search",
            srnamespace: "6",
            srsearch: "haswbstatement:P180=" + qid,
            srlimit: "12",
            srprop: "",
        },
    );
    return (data?.query?.search ?? []).flatMap(({ title }) =>
        title.startsWith("File:")
            ? [{ file: title.slice(5), priority: 0 }]
            : [],
    );
}

// Display provider-hosted portraits only for an unambiguous linked profile.
// Never turn an arbitrary external URL into an image download for R2.
async function deezerPortrait(ids: Set<string>, name: string) {
    if (ids.size !== 1) return null;
    const id = [...ids][0]!;
    if (!/^[1-9]\d{0,14}$/.test(id)) return null;
    try {
        const res = await fetch("https://api.deezer.com/artist/" + id, {
            redirect: "error",
            signal: AbortSignal.timeout(3500),
            headers: { Accept: "application/json" },
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
            id: number;
            name: string;
            picture_big?: string;
            picture_xl?: string;
            type: string;
        };
        const fold = (s: string) => s.normalize("NFKC").trim().toLowerCase();
        if (
            data.type !== "artist" ||
            String(data.id) !== id ||
            !data.name ||
            fold(data.name) !== fold(name)
        )
            return null;
        const url = data.picture_big || data.picture_xl;
        if (
            !url ||
            !/^https:\/\/(?:cdn-images|e-cdns-images)\.dzcdn\.net\/images\/artist\/(?!0{32}\/)[a-f0-9]{32}\/(?:500x500|1000x1000)-[\w-]+\.jpg$/i.test(
                url,
            )
        )
            return null;
        return { file: "", author: "Deezer", license: "", deezerId: id, url };
    } catch {
        return null;
    }
}

export async function artistProfile(mb: MbArtist, partial = false) {
    let type = mb.type ?? null;
    let qid: string | undefined, title: string | undefined;
    const photos: Candidate[] = [];
    let entity: Entity | undefined;
    const deezer = new Set<string>();
    const preferred = selections[mb.id];
    if (preferred) photos.push({ file: preferred, priority: 100 });
    for (const rel of mb.relations ?? []) {
        const url = rel.url?.resource;
        if (!url || rel.ended) continue;
        const artistId = url.match(
            /^https?:\/\/(?:www\.)?deezer\.com\/(?:[a-z]{2}\/)?artist\/([1-9]\d{0,14})\/?$/i,
        )?.[1];
        if (artistId) deezer.add(artistId);
        if (rel.type === "wikidata")
            qid ??= url.match(
                /^https?:\/\/(?:www\.)?wikidata\.org\/wiki\/(Q\d+)$/,
            )?.[1];
        if (
            rel.type === "wikipedia" &&
            url.startsWith("https://en.wikipedia.org/wiki/")
        ) {
            try {
                title = decodeURIComponent(new URL(url).pathname.slice(6));
            } catch {
                /* Ignore malformed links. */
            }
        }
        if (
            rel.type === "image" &&
            url.startsWith("https://commons.wikimedia.org/wiki/File:")
        ) {
            try {
                photos.push({
                    file: decodeURIComponent(new URL(url).pathname.slice(11)),
                    priority: 15,
                });
            } catch {
                /* Ignore malformed links. */
            }
        }
    }
    if (!qid && !title) qid = await linkedEntity(mb.id);
    if (qid) {
        entity = (
            await wiki<{ entities?: Record<string, Entity> }>(
                "www.wikidata.org",
                {
                    action: "wbgetentities",
                    ids: qid,
                    props: "claims|sitelinks",
                    sitefilter: [
                        "enwiki",
                        ...languages.map((l) => l + "wiki"),
                    ].join("|"),
                },
            )
        )?.entities?.[qid];
        const ids = entity?.claims?.P434?.filter((c) => c.rank !== "deprecated")
            .map((c) => c.mainsnak?.datavalue?.value)
            .filter(Boolean);
        if (!partial && ids?.length && !ids.includes(mb.id)) entity = undefined;
        if (partial) {
            if (
                !entity?.claims?.P434?.some(
                    (c) =>
                        c.rank !== "deprecated" &&
                        c.mainsnak?.datavalue?.value === mb.id,
                )
            )
                throw new Error("Unverified Wikidata artist");
            const instances =
                entity.claims.P31?.map(
                    (c) => c.mainsnak?.datavalue?.value?.id,
                ) ?? [];
            if (instances.includes("Q5")) type = "Person";
            else if (
                instances.some((id) => id === "Q215380" || id === "Q5741069")
            )
                type = "Group";
        }
        if (!entity && ids?.length) qid = undefined;
        for (const c of entity?.claims?.P2722 ?? []) {
            const id = c.mainsnak?.datavalue?.value;
            if (c.rank !== "deprecated" && typeof id === "string")
                deezer.add(id);
        }
        title = entity?.sitelinks?.enwiki?.title ?? title;
        for (const claim of entity?.claims?.P18 ?? []) {
            const file = claim.mainsnak?.datavalue?.value;
            if (typeof file === "string" && claim.rank !== "deprecated")
                photos.push({
                    file,
                    priority: claim.rank === "preferred" ? 14 : 5,
                });
        }
    }
    let article = null,
        bio = null;
    if (title && !title.includes("|")) {
        const intro = await wiki<Pages<Intro>>("en.wikipedia.org", {
            action: "query",
            titles: title,
            prop: "pageimages|extracts|pageprops",
            exintro: "1",
            explaintext: "1",
            pilicense: "free",
            piprop: "name",
            redirects: "1",
            ppprop: "disambiguation|wikibase_item",
        });
        const page = Object.values(intro?.query?.pages ?? {})[0];
        if (
            page?.title &&
            page.pageprops?.disambiguation === undefined &&
            (!qid ||
                !page.pageprops?.wikibase_item ||
                qid === page.pageprops.wikibase_item)
        ) {
            article = `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replaceAll(" ", "_"))}`;
            bio = page.extract?.trim().split(/\n+/)[0]?.slice(0, 1800) ?? null;
            if (page.pageimage)
                photos.push({
                    file: page.pageimage,
                    priority: type === "Person" ? 24 : 12,
                });
        }
    }
    const group = type === "Group";
    let photo = await choosePhoto(photos, group);
    if (!photo && qid) {
        photo = await choosePhoto(await translatedPhotos(entity, qid), group);
        if (!photo) photo = await choosePhoto(await depictsPhotos(qid), group);
    }
    const selected = photo ?? (await deezerPortrait(deezer, mb.name));
    const profile = {
        type,
        partial,
        article,
        photo: selected
            ? {
                  ...("deezerId" in selected &&
                  typeof selected.deezerId === "string"
                      ? { deezerId: selected.deezerId }
                      : {}),
                  file: selected.file,
                  author: selected.author,
                  license: selected.license,
              }
            : null,
        genres: (mb.genres ?? [])
            .filter((g) => g.count > 0)
            .sort((a, b) => b.count - a.count)
            .slice(0, 4)
            .map((g) => g.name),
        connections: artistConnections(mb),
    };
    return { imageUrl: selected?.url ?? null, profile, bio };
}
