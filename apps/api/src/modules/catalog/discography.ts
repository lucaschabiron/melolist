export type DiscographyRow = {
    id?: string | null;
    musicbrainzId?: string | null;
    title: string;
    releaseType: string;
    secondaryTypes: string[] | null;
    firstReleaseDate: string | null;
    editions?: number;
    bootlegOnly?: boolean;
    promotionOnly?: boolean;
    duplicateKey?: string | null;
    secondaryCredit?: boolean;
};

function isAlbum(row: DiscographyRow) {
    if (row.bootlegOnly || row.promotionOnly || row.secondaryCredit)
        return false;
    return (
        (row.releaseType === "album" && !row.secondaryTypes?.length) ||
        (row.releaseType === "soundtrack" &&
            (row.secondaryTypes ?? []).every((type) => type === "Soundtrack"))
    );
}

function originalAlbums<T extends DiscographyRow>(rows: T[]) {
    // Only collapse groups verified by the importer. Choose the same card
    // before/after caching and for every viewer, regardless of library state.
    const representatives = new Map<string, T>();
    const candidates: T[] = [];
    for (const row of rows) {
        if (!isAlbum(row)) continue;
        if (!row.duplicateKey || !row.firstReleaseDate || !row.musicbrainzId) {
            candidates.push(row);
            continue;
        }
        const key = JSON.stringify([
            row.duplicateKey,
            row.firstReleaseDate,
            row.title.trim().toLowerCase(),
        ]);
        const current = representatives.get(key);
        if (
            !current ||
            (row.editions ?? 0) > (current.editions ?? 0) ||
            ((row.editions ?? 0) === (current.editions ?? 0) &&
                row.musicbrainzId < current.musicbrainzId!)
        )
            representatives.set(key, row);
    }
    candidates.push(...representatives.values());
    const dated = candidates.filter((r) => r.firstReleaseDate);
    const available = dated.length ? dated : candidates;
    // Collapse a qualified version only if its unqualified title is also
    // present from the same artist, no later than the version.
    const originals = new Map<string, string>();
    for (const r of available) {
        const name = r.title.toLowerCase().trim();
        const date = r.firstReleaseDate ?? "";
        if (!originals.has(name) || date < originals.get(name)!)
            originals.set(name, date);
    }
    return available.filter((r) => {
        const title = r.title.toLowerCase().trim();
        const base = title.replace(
            /\s+(?:\([^()]+\)|\[[^\]]+\]|[-–—]\s+.+)$/u,
            "",
        );
        // Preserve distinct subtitles and sequels, even when a shorter title exists.
        if (
            !/\b(?:edition|remaster(?:ed)?|deluxe|expanded|anniversary)\b/u.test(
                title.slice(base.length),
            )
        )
            return true;
        const originalDate = originals.get(base);
        return (
            originalDate === undefined ||
            originalDate > (r.firstReleaseDate ?? "")
        );
    });
}

// Edition counts reflect distribution, not quality. Only narrow an artist's
// catalogue when there is both a substantial reissued catalogue and a long
// tail of one-off releases. The upper quartile resists a single huge hit.
function mainAlbums<T extends DiscographyRow>(rows: T[]) {
    const albums = originalAlbums(rows);
    const counts = albums
        .flatMap((r) => (r.editions && r.editions > 1 ? [r.editions] : []))
        .sort((a, b) => a - b);
    const reference = counts[Math.floor(counts.length * 0.75)] ?? 0;
    const oneOffs = albums.filter(
        (r) => r.editions != null && r.editions <= 1,
    ).length;
    const crowded =
        counts.length >= 5 &&
        reference >= 8 &&
        oneOffs >= Math.max(3, albums.length / 4);
    const hasStudio = albums.some((r) => r.releaseType === "album");
    const recent = new Date().getUTCFullYear() - 1;

    // A lower-distribution release is more likely to be an alternative
    // edition in a crowded release window. Keep it when it stands alone.
    const halfYear = 182 * 86400000;
    const strongDates = !crowded
        ? []
        : albums
              .flatMap((r) =>
                  r.firstReleaseDate && (r.editions ?? 0) >= reference / 2
                      ? [Date.parse(r.firstReleaseDate)]
                      : [],
              )
              .sort((a, b) => a - b);
    function crowdedWindow(date: number) {
        let start = 0,
            end = strongDates.length;
        while (start < end) {
            const mid = Math.floor((start + end) / 2);
            if (strongDates[mid]! < date - halfYear) start = mid + 1;
            else end = mid;
        }
        // At least two widely distributed albums within six months either side.
        return (strongDates[start + 1] ?? Infinity) <= date + halfYear;
    }
    const main = new Set(
        albums.filter((r) => {
            const count = r.editions;
            const studio = r.releaseType === "album";
            if (!crowded)
                return (
                    studio ||
                    !hasStudio ||
                    (count ?? 0) >= Math.max(2, reference / 2)
                );
            // The on-demand cache may lack edition statistics. New albums also
            // haven't had time to accumulate reissues.
            if (
                count == null ||
                (studio && Number(r.firstReleaseDate?.slice(0, 4)) >= recent)
            )
                return true;
            if (count >= reference / 2) return true;
            if (!r.firstReleaseDate || count < reference / 4) return false;
            const date = Date.parse(r.firstReleaseDate);
            return !crowdedWindow(date);
        }),
    );
    return main;
}

export function discography<T extends DiscographyRow>(
    rows: T[],
    canonical: boolean,
) {
    const main = mainAlbums(rows);
    const annotated = rows.map((r) => {
        const {
            bootlegOnly,
            promotionOnly,
            duplicateKey,
            secondaryCredit,
            ...metadata
        } = r;
        return { ...metadata, isMainAlbum: main.has(r) };
    });
    return (
        canonical ? annotated.filter((r) => r.isMainAlbum) : annotated
    ).sort(
        (a, b) =>
            (a.firstReleaseDate ?? "9999-12-31").localeCompare(
                b.firstReleaseDate ?? "9999-12-31",
            ) ||
            a.title.localeCompare(b.title) ||
            (a.id ?? a.musicbrainzId ?? "").localeCompare(
                b.id ?? b.musicbrainzId ?? "",
            ),
    );
}
