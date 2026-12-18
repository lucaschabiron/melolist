export const STATUSES = [
    { id: "backlog", label: "Backlog" },
    { id: "listening", label: "Listening" },
    { id: "listened", label: "Listened" },
    { id: "loved", label: "Loved" },
    { id: "shelved", label: "Shelved" },
] as const;
export type StatusId = (typeof STATUSES)[number]["id"];

export type AlbumTrack = {
    id: string;
    recordingId?: string;
    recordingMbid: string | null;
    number: string | null;
    position: number;
    title: string;
    lengthMs: number | null;
};
export type Medium = {
    id: string;
    position: number;
    format: string | null;
    title: string | null;
    tracks: AlbumTrack[];
};
export type Edition = {
    id?: string | null;
    musicbrainzId: string | null;
    title: string;
    status: string | null;
    country: string | null;
    releaseDate: string | null;
    formats: string[];
    trackCount: number;
};
export type Album = {
    id?: string | null;
    musicbrainzId: string | null;
    title: string;
    primaryArtistCredit: string;
    releaseType: string;
    secondaryTypes: string[] | null;
    firstReleaseDate: string | null;
    coverArtUrl: string | null;
};
export type AlbumData = {
    releaseGroup: Album;
    artist: {
        name: string;
        id?: string;
        musicbrainzId: string | null;
        imageUrl: string | null;
    } | null;
    selectedRelease: Edition | null;
    tracksStatus: "ready" | "seeding" | "failed" | "pending";
    media: Medium[];
    editions: Edition[];
};
export type Review = {
    isMain?: boolean;
    id: string;
    rating: number;
    body: string;
    tags: string[];
    createdAt: string;
};
export type Copies = Record<string, number>;
export type Flags = {
    heard: boolean;
    wanted: boolean;
    favorite: boolean;
    archived: boolean;
    copies: Copies;
    copyEditions?: Record<string, string[]>;
    owned: boolean;
    rating: number | null;
};
export type ListenerState = {
    reviews: Review[];
    history: { id: string; at: string; note: string | null }[];
    ratingChanges: {
        at: string;
        previous: number | null;
        rating: number | null;
    }[];

    libraryItem:
        | (Flags & {
              status: StatusId;
              rating: number | null;
              owned: boolean;
              listenedAt: string | null;
          })
        | null;
    mainReview: Review | null;
};
export type ReviewDraft = Pick<Review, "body" | "tags" | "rating"> & {
    requestId?: string;
    listenedAt?: string;
};
export type Community = {
    scores: { average: number | null; count: number };
    items: (Review & { handle: string; image: string | null })[];
    hasMore: boolean;
};
export type LibraryUpdate = Partial<Flags> & {
    logId?: string;
    rating?: number | null;
    status?: StatusId;
    owned?: boolean;
    listenedAt?: string;
    revisited?: boolean;
};

export function duration(ms: number | null) {
    if (ms === null) return "—";
    const seconds = Math.round(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function metrics(media: Medium[]) {
    const tracks = media.flatMap((m) => m.tracks);
    const total = tracks.reduce((sum, t) => sum + (t.lengthMs ?? 0), 0);
    const min = Math.round(total / 60000);
    const time =
        min >= 60
            ? [`${Math.floor(min / 60)} hr`, min % 60 ? `${min % 60} min` : ""]
                  .filter(Boolean)
                  .join(" ")
            : min === 0
              ? duration(total)
              : `${min} min`;
    return {
        count: tracks.length,
        runtime:
            total && tracks.every((t) => t.lengthMs !== null) ? time : null,
    };
}

export function parseRating(input: string) {
    const value = input.trim().replace(",", ".");
    return /^(?:\d(?:\.\d)?|10(?:\.0)?)$/.test(value) ? Number(value) : null;
}
export function dateLabel(iso: string) {
    return new Date(iso).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
    });
}
const regions = new Intl.DisplayNames("en", {
    type: "region",
    fallback: "none",
});
function countryName(code: string | null) {
    if (!code) return null;
    if (code === "XW") return "Worldwide";
    if (code === "XE") return "Europe";
    return /^[A-Z]{2}$/.test(code) ? (regions.of(code) ?? code) : code;
}

export function editionDetails(e: Edition) {
    return (
        [
            e.formats?.join(" + "),
            countryName(e.country),
            e.releaseDate?.slice(0, 4),
            e.status && e.status !== "official" ? e.status : null,
        ]
            .filter(Boolean)
            .join(" · ") || e.title
    );
}
export function coverOptions(album: Album) {
    if (!album.musicbrainzId) {
        const src = album.coverArtUrl ?? "";
        return { preview: src, backup: src, full: src };
    }
    const archive = `https://coverartarchive.org/release-group/${album.musicbrainzId}/front`;
    const cached = album.coverArtUrl;
    const preview = archive + "-500";
    return {
        preview: cached && cached !== archive ? cached : preview,
        backup: preview,
        full: archive,
    };
}
export function releaseLabel(album: Album) {
    const primary = album.releaseType === "ep" ? "EP" : album.releaseType;
    const types =
        album.secondaryTypes?.filter(
            (s) => s.toLowerCase() !== primary.toLowerCase(),
        ) ?? [];
    return [primary, ...types].join(" · ");
}
