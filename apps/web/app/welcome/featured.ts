// Small, local Cover Art Archive previews. The public page never reads a member's activity.
export const records = [
    {
        slug: "in-rainbows",
        title: "In Rainbows",
        artist: "Radiohead",
        year: 2007,
    },
    {
        slug: "blonde",
        title: "Blonde",
        artist: "Frank Ocean",
        year: 2016,
    },
    {
        slug: "currents",
        title: "Currents",
        artist: "Tame Impala",
        year: 2015,
    },
    {
        slug: "the-new-abnormal",
        title: "The New Abnormal",
        artist: "The Strokes",
        year: 2020,
    },
    {
        slug: "in-utero",
        title: "In Utero",
        artist: "Nirvana",
        year: 1993,
    },
    {
        slug: "discovery",
        title: "Discovery",
        artist: "Daft Punk",
        year: 2001,
    },
    {
        slug: "the-slow-rush",
        title: "The Slow Rush",
        artist: "Tame Impala",
        year: 2020,
    },
    {
        slug: "abbey-road",
        title: "Abbey Road",
        artist: "The Beatles",
        year: 1969,
    },
    {
        slug: "brat",
        title: "BRAT",
        artist: "Charli xcx",
        year: 2024,
    },
    {
        slug: "wish-you-were-here",
        title: "Wish You Were Here",
        artist: "Pink Floyd",
        year: 1975,
    },
    {
        slug: "velvet-underground",
        title: "The Velvet Underground & Nico",
        artist: "The Velvet Underground",
        year: 1967,
    },
];

export function featuredQuery(record: (typeof records)[number]) {
    return record.title + " " + record.artist;
}
export function featuredMatch<
    T extends { title: string; artist: string; date: string | null },
>(albums: T[], slug: string, query: string) {
    const record = records.find((r) => r.slug === slug);
    if (!record || query !== featuredQuery(record)) return;
    const matches = albums.filter(
        (a) =>
            a.title.toLowerCase() === record.title.toLowerCase() &&
            a.artist.toLowerCase() === record.artist.toLowerCase() &&
            a.date?.slice(0, 4) === String(record.year),
    );
    if (matches.length === 1) return matches[0];
}

export function featuredPath(
    record: (typeof records)[number],
    start?: "login" | "signup",
) {
    const query = new URLSearchParams({
        q: featuredQuery(record),
        type: "albums",
        featured: record.slug,
    });
    if (start) query.set("start", start);
    return "/discover?" + query;
}
