import { directories, directoryPath, type Directory } from "./directory";
import { cache } from "react";
import { apiBaseUrl } from "./config";

export const origin = "https://melolist.com";
export const absolute = (path: string) => origin + path;
export function slug(label: string) {
    return (
        label
            .normalize("NFKD")
            .replace(/\p{M}/gu, "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .slice(0, 83)
            .replace(/^-|-$/g, "") || "music"
    );
}
export const url = (section: string, id: string, name: string) =>
    section === "listener"
        ? "/listener/" + encodeURIComponent(id)
        : "/" + section + "/" + slug(name) + "~" + id;
export type Artist = {
    id: string;
    name: string;
    image?: string | null;
    country?: string;
    year?: number;
    detail?: string;
    bio?: string;
    genres?: string[];
    photo?: {
        author: string;
        license: string;
        file: string;
        deezerId?: string;
    };
    article?: string;
};
export type Album = {
    caption?: string | null;
    transition?: string | null;
    id: string;
    title: string;
    artist: string;
    artistId: string;
    image: string | null;
    date: string | null;
    kind: string;
    genres?: string[];
    rating?: number;
    votes?: number;
    rank?: number | null;
};
export type Review = Album & {
    handle: string;
    body: string;
    reviewId: string;
    posted: string;
    rating: number;
};
export type List = { id: string; name: string; handle: string; count: number };
export type Track = { id: string; title: string; ms: number | null };
export type Filters = {
    chartDecades?: number[];
    years?: number[];
    genres?: string[];
};
export type Data = Filters & {
    directory?: Directory;
    songs?: {
        id: string;
        title: string;
        artist: string;
        album: string;
        albumId?: string;
        image: string | null;
    }[];
    topResults?: { id: string; kind: "artist" | "album" | "song" }[];
    releasesFirst?: boolean;
    snapshotOnly?: boolean;
    artist?: Artist;
    album?: Album;
    track?: Track;
    list?: List;
    review?: Review;
    profile?: { handle: string; bio: string | null };
    other?: Album[];
    otherCount?: number;
    otherPage?: number;
    otherPages?: number;
    recent?: Album[];
    albums?: Album[];
    artists?: Artist[];
    reviews?: Review[];
    lists?: List[];
    tracks?: Track[];
    people?: { handle: string }[];
};
export const albumURL = (a: Album) =>
    url("album", a.id, a.artist + " " + a.title);
export const reviewURL = (r: Review) =>
    url("review", r.reviewId, r.title + " by " + r.handle);
export const memberURL = (handle: string) => url("listener", handle, "");
export const decades = (years: number[]) => [
    ...new Set(years.map((y) => Math.floor(y / 10) * 10)),
];
export const genreURL = (name: string) =>
    "/charts/genre/" + encodeURIComponent(name);
export function chartPaths({ years = [], genres = [], chartDecades }: Filters) {
    return [
        ...years.map((y) => "/charts/year/" + y),
        ...(chartDecades ?? decades(years)).map((y) => "/charts/decade/" + y),
        ...genres.map(genreURL),
    ];
}
export const guides = [
    {
        slug: "first-listen",
        title: "A listening diary in three sentences",
        intro: "A short note can bring a whole evening back. Try these three questions the next time you finish a record.",
        sections: [
            [
                "Where were you?",
                "Start with a detail that places the listen in time. A rainy bus ride, the hum of a kitchen fan, a friend taking over the speakers. It gives you something to return to when the track names fade.",
            ],
            [
                "What caught your ear?",
                "Pick a moment you could point out to someone else. A second voice comes in halfway through the chorus. The drums disappear for a bar. Write down the track or the timestamp so you can find it again.",
            ],
            [
                "What would you play again?",
                "Leave tomorrow’s listener a clue. Pick a song, a transition or a side of the record. When you revisit the album, write a second review and see which details survived.",
            ],
        ],
    },
    {
        slug: "album-or-edition",
        title: "One album, several editions",
        intro: "A deluxe reissue can make a familiar album feel twice as long. Here’s how to separate the record from the extras when you listen.",
        sections: [
            [
                "Find the original ending",
                "Look for the release year and compare the last track on the original sequence with the deluxe track list. Stop there on your first pass. The choice of closer often changes how the opening track sounds the next time around.",
            ],
            [
                "Compare one song",
                "When two editions use different masters, match their playback volume before switching. Listen for the length of the fade, how the bass sits under the vocal and what happens to the cymbals during a loud passage.",
            ],
            [
                "Keep a note about the version",
                "Use the album rating for the work as a whole. Put the format, year and anything distinctive about your edition in the review. Save physical copies separately in your collection.",
            ],
        ],
    },
    {
        slug: "follow-a-credit",
        title: "Build a listening trail from one album",
        intro: "Pick three albums. Give the next listener a sentence about what to listen for as one record leads to the next.",
        sections: [
            [
                "Go back one release",
                "Open the artist’s discography and pick the album immediately before your starting point. Listen for a sound you associate with the later record and notice where it first appears.",
            ],
            [
                "Follow a collaborator",
                "Choose a name from a song credit or a guest appearance. Search for an album they released under their own name and compare the role they take on each recording.",
            ],
            [
                "Connect your three records",
                "On each album, open More and choose Add to a list. Use the same private list for all three. In Library, open Lists and choose Order & notes. Put the albums in playing order and add one sentence between each pair. Try a cue like “Listen for the same offbeat guitar, this time behind the piano.”",
            ],
            [
                "Play it through",
                "Read each transition before starting the next record. Keep the trail private or choose Publish to share all three albums and both notes on the web.",
            ],
        ],
    },
];
export const readPublic = cache(async (path: string) => {
    const res = await fetch(new URL("catalog/public/" + path, apiBaseUrl), {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error("Public catalog unavailable");
    return res.json();
});
export const sections = [
    "discover",
    "community",
    "new-releases",
    "charts",
    "guides",
    "listener",
    "album",
    "artist",
    "track",
    "review",
    "list",
];
export const readPage = cache(
    async (section: string, key: string, page = 0): Promise<Data | null> => {
        if (!sections.includes(section)) return null;
        if (section === "guides")
            return !key || guides.some((g) => g.slug === key) ? {} : null;
        return readPublic(
            section +
                "?key=" +
                encodeURIComponent(key) +
                (page ? "&page=" + page : ""),
        );
    },
);

export const chartMethod =
    "Albums with at least five public listeners, ranked by average rating. Equal averages share a rank.";
const listNames = new Intl.ListFormat("en", { type: "conjunction" });
export function describe(section: string, key: string, data: Data) {
    const { album, artist, track, profile, review, list } = data;
    const guide = guides.find((g) => g.slug === key);
    const chart = key.startsWith("decade/")
        ? " of the " + key.slice(7) + "s"
        : key.startsWith("year/")
          ? " of " + key.slice(5)
          : key.startsWith("genre/")
            ? " in " + key.slice(6)
            : "";
    const text: Record<string, [string, string]> = {
        discover: [
            key ? "Results for “" + key + "”" : "Discover",
            "Search the catalogue, browse artists and find a record for your next listen.",
        ],
        community: [
            "Community",
            "Read album reviews and explore lists shared by MeloList listeners.",
        ],
        charts: data.albums?.[0]?.rank
            ? ["Top albums" + chart, chartMethod]
            : [
                  "Listener picks" + chart,
                  "An unranked selection. Rankings start when ten albums each have ratings from at least five public listeners.",
              ],
        "new-releases": [
            "New releases",
            "A daily selection of new albums, ranked by release date and artist reach on ListenBrainz.",
        ],
        guides: [
            guide?.title ?? "Listening guides",
            guide?.intro ??
                "Ideas for exploring records, keeping a listening diary and building a collection.",
        ],
    };
    let [title, description] = text[section] ?? ["", ""];
    let path =
        "/" +
        section +
        (key && section !== "discover"
            ? "/" + key.split("/").map(encodeURIComponent).join("/")
            : "");
    let picture: string | null | undefined;
    if (section === "charts" && data.albums?.[0]?.rank != null) {
        const picks = data.albums
            .slice(0, 2)
            .map((a) => a.title + " by " + a.artist);
        description =
            title +
            " according to MeloList listeners. " +
            (picks.length > 1
                ? "Leading the chart are "
                : "Leading the chart is ") +
            listNames.format(picks) +
            ".";
    }
    if (data.directory) {
        const { kind, page, entries } = data.directory;
        path = directoryPath(kind, page);
        title =
            directories[kind] + " A–Z" + (page > 1 ? " · Page " + page : "");
        description =
            "Browse " +
            kind +
            "s from " +
            entries[0]!.display +
            " to " +
            entries.at(-1)!.display +
            " in the MeloList catalogue.";
    } else if (artist) {
        title = artist.name;
        path = url("artist", artist.id, title);
        picture = artist.image;
        const works = data.albums?.slice(0, 3).map((a) => a.title);
        description =
            artist.bio ||
            (works?.length
                ? "Explore " +
                  artist.name +
                  "’s discography, including " +
                  listNames.format(works) +
                  "."
                : "Browse releases by " + artist.name + " on MeloList.");
    } else if (album) {
        title = album.title + " by " + album.artist;
        path = albumURL(album);
        picture = album.image;
        const songs = data.tracks ?? [];
        const date = album.date ? " (" + album.date.slice(0, 4) + ")" : "";
        let extra = "Explore " + album.artist + "’s discography on MeloList.";
        if (songs.length) {
            const names = listNames.format(
                songs.slice(0, 3).map((t) => t.title),
            );
            extra =
                songs.length === 1
                    ? "Featuring the track " + names + "."
                    : songs.length + " tracks, including " + names + ".";
        } else if (data.albums?.length) {
            extra =
                "Explore related releases including " +
                listNames.format(data.albums.slice(0, 2).map((a) => a.title)) +
                ".";
        }
        description = title + date + ". " + extra;
    } else if (track) {
        title = track.title + " by " + data.albums![0]!.artist;
        path = url("track", track.id, track.title);
        picture = data.albums![0]!.image;
        description =
            title +
            " appears on " +
            data
                .albums!.slice(0, 2)
                .map(
                    (a) =>
                        a.title +
                        (a.date ? " (" + a.date.slice(0, 4) + ")" : ""),
                )
                .join(" and ") +
            ". Explore the recording on MeloList.";
    } else if (profile) {
        title = "@" + profile.handle;
        path = memberURL(profile.handle);
        description =
            profile.bio ||
            "Pinned albums, reviews and public lists from " + title + ".";
    } else if (review) {
        title = review.title + " reviewed by @" + review.handle;
        description = review.body;
        picture = review.image;
        path = reviewURL(review);
    } else if (list) {
        title = list.name + " by @" + list.handle;
        path = url("list", list.id, list.name);
        description = "Explore " + list.count + " records in " + title + ".";
    }
    if (section === "charts" && key.startsWith("genre/"))
        path = genreURL(key.slice(6));
    const indexable =
        !data.snapshotOnly &&
        !(section === "discover" && key) &&
        !(
            artist &&
            !artist.bio &&
            !data.albums?.length &&
            !data.other?.length
        ) &&
        !(
            album &&
            !data.tracks?.length &&
            !data.reviews?.length &&
            !album.date &&
            !album.image
        ) &&
        !(
            profile &&
            !profile.bio &&
            !data.reviews?.length &&
            !data.albums?.length &&
            !data.lists?.length
        ) &&
        !(
            section === "charts" &&
            (!data.albums?.length || (!!key && data.albums.length < 5))
        ) &&
        !(
            section === "community" &&
            !data.lists?.length &&
            !data.reviews?.length
        );
    return {
        path,
        title,
        description: snippet(description),
        picture,
        indexable,
    };
}

function snippet(value: string) {
    const text = value.replace(/\s+/g, " ").trim();
    if (text.length <= 160) return text;
    const prefix = Array.from(text).slice(0, 156).join("");
    const sentence = prefix.lastIndexOf(". ");
    if (sentence >= 85) return prefix.slice(0, sentence + 1);
    const space = prefix.lastIndexOf(" ");
    return (
        (space >= 95 ? prefix.slice(0, space) : prefix).replace(/[,.:]+$/, "") +
        "…"
    );
}
