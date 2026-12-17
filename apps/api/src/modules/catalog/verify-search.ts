import { rankedSearch } from "./ranked-search";

// Use only fixed public catalog examples. Never record user searches.
export async function verifySearch() {
    for (const q of [
        "ra",
        "radiohead",
        "radiohaed",
        "bjork",
        "bjrok",
        "beatles",
        "acdc",
        "ok computer",
        "ok compuer",
        "radiohead ok computer",
        "abbey road beatles",
        "richard d james",
        "bowie, david",
        "東京事変",
        "!!!",
        "taylor swift",
        "taylor swift 1989",
        "the beatles",
        "daft punk",
        "kanye west",
        "the",
        "nirvana",
        "queen",
        "radi",
        "daftpuk",
        "radiohead",
        "radiohaed",
    ]) {
        const start = performance.now();
        const results = await rankedSearch(q);
        const artist = results.artists[0];
        const album = results.releaseGroups[0];
        console.log(
            "[search]",
            JSON.stringify({
                q,
                ms: Math.round(performance.now() - start),
                first: results.releasesFirst ? "release" : "artist",
                artist: artist?.name,
                alias: artist?.matchedAlias,
                album: album?.title,
                by: album?.artistCredit,
            }),
        );
    }
}
