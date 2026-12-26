import { ratingBin } from "@melolist/api/stats";
import type { StatusId } from "../../lib/library-status";
import type { ListenerState } from "../albums/[mbid]/album-data";

export type RecordInfo = {
    title: string;
    artist: string;
    artistMbid: string | null;
    mbid: string | null;
    cover: string | null;
};
export type Item = RecordInfo & {
    favorite?: boolean;
    wanted?: boolean;
    heard?: boolean;
    archived?: boolean;
    copies?: Record<string, number>;
    copyEditions?: Record<string, string[]>;
    reviewed?: boolean;
    plays?: number;
    id: string;
    type: string;
    released: string | null;
    status: StatusId;
    rating: number | null;
    owned: boolean;
    added: string;
    updated: string;
    listened: string | null;
};
export function hasReviewOrDiaryEntry(source: ListenerState | Item | null) {
    if (!source) return false;
    if ("reviews" in source)
        return !!(
            source.reviews.length ||
            source.history?.length ||
            source.libraryItem?.listenedAt
        );
    return !!(source.reviewed || source.listened || source.plays);
}

export function diaryLink(album?: string | null) {
    return (
        "/library?view=diary" +
        (album ? "&album=" + encodeURIComponent(album) : "")
    );
}

export type Listen = RecordInfo & {
    id: string;
    note: string | null;
    at: string;
};
export type Filters = {
    status: StatusId | "all";
    query: string;
    owned: boolean;
    rating: string;
    type: string;
    decade: string;
};
export const initial: Filters = {
    status: "all",
    query: "",
    owned: false,
    rating: "",
    type: "",
    decade: "",
};
export const sorts = {
    updated: "Recently updated",
    added: "Recently added",
    listened: "Last listened",
    highest: "Highest rated",
    lowest: "Lowest rated",
    newest: "Newest releases",
    oldest: "Oldest releases",
    artist: "Artist A–Z",
    title: "Title A–Z",
};
export type Sort = keyof typeof sorts;
export function decade(item: Item) {
    return item.released ? item.released.slice(0, 3) + "0s" : "";
}
export function formatType(value: string) {
    return value === "ep"
        ? "EP"
        : value.charAt(0).toUpperCase() + value.slice(1);
}
export function art(item: RecordInfo) {
    return (
        item.cover?.replace(
            /^(https:\/\/coverartarchive\.org\/release-group\/[a-f0-9-]+\/front)$/i,
            "$1-500",
        ) ?? null
    );
}
function fold(s: string) {
    return s
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/[\p{P}\s]+/gu, "");
}
function byDate(a: string | null, b: string | null, asc = false) {
    if (!a || !b) return Number(!a) - Number(!b);
    return asc ? a.localeCompare(b) : b.localeCompare(a);
}
function compare(a: Item, b: Item, sort: Sort) {
    switch (sort) {
        case "added":
        case "updated":
        case "listened":
            return byDate(a[sort], b[sort]);
        case "newest":
        case "oldest":
            return byDate(a.released, b.released, sort === "oldest");
        case "highest":
            return (b.rating ?? -1) - (a.rating ?? -1);
        case "lowest":
            return (a.rating ?? 11) - (b.rating ?? 11);
        case "artist":
            return (
                a.artist.localeCompare(b.artist) ||
                byDate(a.released, b.released, true)
            );
        case "title":
            return a.title.localeCompare(b.title);
    }
}
export function collection(items: Item[], filters: Filters, sort: Sort) {
    const bin = /^[0-9]$/.test(filters.rating) ? Number(filters.rating) : null;
    const words = filters.query.trim().split(/\s+/).map(fold).filter(Boolean);
    return items
        .filter((i) => {
            if (filters.status !== "all" && filters.status !== i.status)
                return false;
            if (filters.owned && !i.owned) return false;
            if (filters.type && filters.type !== i.type) return false;
            if (filters.decade && filters.decade !== decade(i)) return false;
            if (filters.rating === "unrated" && i.rating !== null) return false;
            if (filters.rating === "rated" && i.rating === null) return false;
            if (filters.rating === "high" && (i.rating ?? -1) < 8) return false;
            if (
                bin !== null &&
                (i.rating === null || ratingBin(i.rating) !== bin)
            )
                return false;
            if (!words.length) return true;
            const text =
                fold(i.artist) +
                " " +
                fold(i.title) +
                " " +
                (i.released?.slice(0, 4) ?? "");
            return words.every((w) => text.includes(w));
        })
        .sort(
            (a, b) =>
                compare(a, b, sort) ||
                a.title.localeCompare(b.title) ||
                a.id.localeCompare(b.id),
        );
}
export function stats(items: Item[]) {
    const artists = new Set<string>();
    const types = new Set<string>(),
        decades = new Set<string>();
    const counts: Record<string, number> = { all: items.length };
    let rated = 0,
        sum = 0;
    for (const i of items) {
        artists.add(i.artistMbid || fold(i.artist));
        types.add(i.type);
        if (i.released) decades.add(decade(i));
        counts[i.status] = (counts[i.status] ?? 0) + 1;
        if (i.rating !== null) {
            sum += i.rating;
            rated++;
        }
    }
    return {
        artists: artists.size,
        counts,
        types: [...types].sort(),
        decades: [...decades].sort().reverse(),
        average: rated ? (sum / rated).toFixed(1) : null,
    };
}

export function ratingInterval(i: number) {
    return i === 9 ? "9–10" : i + "–" + i + ".9";
}
export { ratingBins } from "@melolist/api/stats";

export function copyCounts(items: Pick<Item, "copies">[]) {
    let physical = 0,
        digital = 0,
        other = 0;
    for (const { copies = {} } of items) {
        physical +=
            (copies.vinyl ?? 0) + (copies.cd ?? 0) + (copies.cassette ?? 0);
        digital += copies.digital ?? 0;
        other += copies.other ?? 0;
    }
    return { releases: items.length, physical, digital, other };
}
