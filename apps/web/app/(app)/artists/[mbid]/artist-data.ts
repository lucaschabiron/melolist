export type Artist = {
    id?: string | null;
    musicbrainzId: string | null;
    name: string;
    country: string | null;
    disambiguation: string | null;
    foundedYear: number | null;
    dissolvedYear: number | null;
    imageUrl: string | null;
    profileSeedStatus?: string | null;
    bio: string | null;
    profile: {
        type: string | null;
        genres: string[];
        article: string | null;
        photo: {
            file: string;
            author: string;
            license: string;
            deezerId?: string;
        } | null;
        connections: { mbid: string; name: string; former: boolean }[];
    } | null;
};

export type Release = {
    id?: string | null;
    musicbrainzId: string | null;
    title: string;
    releaseType: string;
    secondaryTypes: string[] | null;
    firstReleaseDate: string | null;
    coverArtUrl: string | null;
    editions?: number;
    isMainAlbum?: boolean;
    credit?: string | null;
    libraryStatus?: string | null;
    myRating?: number | null;
};

export type Catalog = { artist?: Artist; releaseGroups?: Release[] };
export const categories = {
    album: "Main albums",
    ep: "EPs",
    single: "Singles",
    live: "Live",
    compilation: "Compilations",
    soundtrack: "Soundtracks",
    mixtape: "Mixtapes",
    other: "Other",
};
export function categoryOf(r: Release): keyof typeof categories {
    if (r.releaseType === "album" && r.secondaryTypes?.length) return "other";
    return Object.hasOwn(categories, r.releaseType)
        ? (r.releaseType as keyof typeof categories)
        : "other";
}
export function isMainAlbum(r: Release) {
    return r.isMainAlbum ?? categoryOf(r) === "album";
}
export function normalize(value: string) {
    return value
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/[\s\p{P}]/gu, "");
}
export function sortDiscography(items: Release[], order: string) {
    const missingLast = (a: Release, b: Release) =>
        Number(!a.firstReleaseDate) - Number(!b.firstReleaseDate);
    return [...items].sort((a, b) => {
        const alphabetical = a.title.localeCompare(b.title);
        if (order === "title") return alphabetical;
        const byDate =
            missingLast(a, b) ||
            (order === "oldest" ? 1 : -1) *
                (a.firstReleaseDate ?? "").localeCompare(
                    b.firstReleaseDate ?? "",
                );
        if (order === "rating")
            return (
                (b.myRating ?? -1) - (a.myRating ?? -1) ||
                byDate ||
                alphabetical
            );
        if (order === "editions")
            return (
                (b.editions ?? 0) - (a.editions ?? 0) || byDate || alphabetical
            );
        return byDate || alphabetical;
    });
}
export function cover(r: Release) {
    if (!r.musicbrainzId) return r.coverArtUrl ?? "";
    const url =
        r.coverArtUrl ||
        `https://coverartarchive.org/release-group/${r.musicbrainzId}/front`;
    return url.replace(
        /^(https:\/\/coverartarchive\.org\/release-group\/[a-f0-9-]+\/front)$/i,
        "$1-500",
    );
}
