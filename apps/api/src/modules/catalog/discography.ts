// Primary and secondary MusicBrainz types don't always describe an artist's
// original album run. Reference the release groups, never individual editions.
// The Beatles' core catalogue includes four film albums and excludes regional
// reconfigurations. https://www.thebeatles.com/albums
const coreAlbums = new Map<string, Set<string>>([
    [
        "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d",
        new Set([
            "de208292-8db5-3aed-a14a-b37a84d8c521", // Please Please Me
            "a63dc65f-09f2-359b-a10e-648f00ecd96c", // With The Beatles
            "06281c4d-112d-33b0-a25b-df63b420eae7", // A Hard Day's Night
            "f50a3b6f-27f0-3832-bd3f-3568dc557d95", // Beatles for Sale
            "0d44e1cb-c6e0-3453-8b68-4d2082f05421", // Help!
            "dca03435-8adb-30a5-ba82-5a162267ff38", // Rubber Soul
            "72d15666-99a7-321e-b1f3-a3f8c09dff9f", // Revolver
            "9f7a4c28-8fa2-3113-929c-c47a9f7982c3", // Sgt. Pepper
            "6e514645-fbee-34ac-97e0-c2120a4a5644", // Magical Mystery Tour
            "055be730-dcad-31bf-b550-45ba9c202aa3", // The Beatles
            "8d5f4b07-7e2e-4ffa-ac90-e4772c4d8525", // Yellow Submarine
            "9162580e-5df4-32de-80cc-f45a8d8a9b1d", // Abbey Road
            "bff544a7-56e0-3ed6-9e0f-3b676cca9111", // Let It Be
        ]),
    ],
]);

export function curatedAlbums(artistId: string) {
    return coreAlbums.get(artistId.toLowerCase());
}

export type DiscographyRow = {
    musicbrainzId: string | null;
    title: string;
    releaseType: string;
    secondaryTypes: string[] | null;
    firstReleaseDate: string | null;
};

// Suppress separately catalogued repackagings only when the original exists.
// Don't require a minimum edition count, which would hide independent albums.
const editionSuffix =
    /(?:\s+|[:–—-]\s*|[[(])(?:(?:\d{4}|\d+(?:st|nd|rd|th) anniversary)\s+)?(?:remaster(?:ed)?|deluxe|expanded|special|anniversary|collector['’]s|super deluxe)(?: edition| version)?(?: \d{4})?[\])]?$/i;

export function discography<T extends DiscographyRow>(
    artistId: string,
    rows: T[],
    canonical: boolean,
) {
    const curated = curatedAlbums(artistId);
    const albums = rows.filter(
        (r) => r.releaseType === "album" && !r.secondaryTypes?.length,
    );
    const titles = new Set(albums.map((r) => r.title.trim().toLowerCase()));
    const main = curated
        ? new Set(
              rows.filter(
                  (r) => r.musicbrainzId && curated.has(r.musicbrainzId),
              ),
          )
        : new Set(
              albums.filter((r) => {
                  const title = r.title.trim().toLowerCase();
                  const base = title.replace(editionSuffix, "").trim();
                  if (base && base !== title && titles.has(base)) return false;
                  return !/(?:^|[:–—(]\s*)(?:bootleg|outtakes|unreleased demos|demo sessions|live (?:at|from|in))\b|\b(?:demos|outtakes|bootleg)\)?$/i.test(
                      title,
                  );
              }),
          );
    // Retain undated records in the full catalogue and support artists whose
    // releases have no known dates yet.
    const dated = [...main].some((r) => r.firstReleaseDate);
    const annotated = rows.map((r) => ({
        ...r,
        isMainAlbum: main.has(r) && (!dated || !!r.firstReleaseDate),
    }));
    return (
        canonical ? annotated.filter((r) => r.isMainAlbum) : annotated
    ).sort(
        (a, b) =>
            (a.firstReleaseDate ?? "9999-12-31").localeCompare(
                b.firstReleaseDate ?? "9999-12-31",
            ) ||
            a.title.localeCompare(b.title) ||
            (a.musicbrainzId ?? "").localeCompare(b.musicbrainzId ?? ""),
    );
}
