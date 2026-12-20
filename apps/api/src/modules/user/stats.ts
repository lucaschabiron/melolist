export function ratingBin(rating: number) {
    return Math.min(9, Math.floor(rating));
}

export function ratingBins(items: { rating: number | null }[]) {
    const bins: number[] = Array(10).fill(0);
    for (const { rating } of items) {
        if (rating === null) continue;
        const i = ratingBin(rating);
        bins[i] = (bins[i] ?? 0) + 1;
    }
    return bins;
}

type LibraryEntry = {
    artistId: string;
    artistName: string;
    firstReleaseDate: string | null;
    releaseType: string;
    rating: number | null;
};

export function libraryStats(items: LibraryEntry[]) {
    const artists = new Map<string, { label: string; count: number }>();
    const decades = new Map<string, number>();
    const types = new Map<string, number>();
    for (const item of items) {
        const artist = artists.get(item.artistId) ?? {
            label: item.artistName,
            count: 0,
        };
        artist.count++;
        artists.set(item.artistId, artist);
        const decade = item.firstReleaseDate
            ? item.firstReleaseDate.slice(0, 3) + "0s"
            : "Unknown";
        decades.set(decade, (decades.get(decade) ?? 0) + 1);
        types.set(item.releaseType, (types.get(item.releaseType) ?? 0) + 1);
    }
    const bars = (values: Map<string, number>) =>
        Array.from(values, ([label, count]) => ({ label, count }));
    const byCount = (
        a: { count: number; label: string },
        b: { count: number; label: string },
    ) => b.count - a.count || a.label.localeCompare(b.label);
    return {
        // The database stores tenths. Both charts use scores from 0 to 10.
        ratingDistribution: ratingBins(
            items.map(({ rating }) => ({
                rating: rating === null ? null : rating / 10,
            })),
        ),
        topArtists: Array.from(artists.values()).sort(byCount).slice(0, 10),
        byDecade: bars(decades).sort((a, b) => a.label.localeCompare(b.label)),
        byType: bars(types).sort(byCount),
    };
}
