import {
    absolute,
    albumURL,
    memberURL,
    url,
    type Data,
} from "../../lib/public-music";
import { directories, directoryPath } from "../../lib/directory";
export function graph(
    data: Data,
    path: string,
    title: string,
    description: string,
) {
    const { artist, album, profile, list, track, review, albums = [] } = data;
    const here = absolute(path);
    const dir = data.directory;
    const items = dir
        ? dir.entries.map((entry, i) => ({
              "@type": "ListItem",
              position: i + 1,
              name: entry.display,
              url: absolute(url(dir.kind, entry.id, entry.label)),
          }))
        : albums.map((item, i) => ({
              "@type": "ListItem",
              position: "rank" in item ? (item.rank ?? undefined) : i + 1,
              name: item.title,
              url: absolute(albumURL(item)),
          }));
    const crumbs = [
        ["MeloList", "/"],
        ["Discover", "/discover"],
    ];
    if (path === "/discover") crumbs.pop();
    if (dir && dir.page > 1)
        crumbs.push([directories[dir.kind], directoryPath(dir.kind)]);
    if (artist) crumbs.push(["Artists", directoryPath("artist")]);
    if (path.includes("/charts/")) crumbs.push(["Charts", "/charts"]);
    if (path.includes("/guides/")) crumbs.push(["Listening guides", "/guides"]);
    if (album)
        crumbs.push([
            album.artist,
            url("artist", album.artistId, album.artist),
        ]);
    if (track && albums[0]) crumbs.push([albums[0].title, albumURL(albums[0])]);
    if (review) crumbs.push([review.title, albumURL(review)]);
    if (list) crumbs.push(["@" + list.handle, memberURL(list.handle)]);
    crumbs.push([title, path]);
    const entity = artist
        ? {
              "@type": "MusicGroup",
              name: artist.name,
              image: artist.image,
              genre: artist.genres,
              album: albums.map((a) => ({
                  "@type": "MusicAlbum",
                  name: a.title,
                  url: absolute(albumURL(a)),
              })),
          }
        : album
          ? {
                "@type": "MusicAlbum",
                name: album.title,
                byArtist: {
                    "@type": "MusicGroup",
                    name: album.artist,
                    url: absolute(url("artist", album.artistId, album.artist)),
                },
                datePublished: album.date,
                genre: album.genres?.length ? album.genres : undefined,
                image: album.image,
                numTracks: data.tracks?.length || undefined,
                track: data.tracks?.map((t) => ({
                    "@type": "MusicRecording",
                    name: t.title,
                    duration: t.ms
                        ? "PT" + Math.round(t.ms / 1000) + "S"
                        : undefined,
                    url: absolute(url("track", t.id, t.title)),
                })),
            }
          : track
            ? {
                  "@type": "MusicRecording",
                  name: track.title,
                  duration: track.ms
                      ? "PT" + Math.round(track.ms / 1000) + "S"
                      : undefined,
                  byArtist: { "@type": "MusicGroup", name: albums[0]?.artist },
                  inAlbum: albums.map((a) => ({
                      "@type": "MusicAlbum",
                      name: a.title,
                      url: absolute(albumURL(a)),
                  })),
              }
            : profile
              ? {
                    "@type": "ProfilePage",
                    mainEntity: {
                        "@type": "Person",
                        name: "@" + profile.handle,
                    },
                }
              : review
                ? {
                      "@type": "Review",
                      author: {
                          "@type": "Person",
                          name: "@" + review.handle,
                          url: absolute(memberURL(review.handle)),
                      },
                      itemReviewed: {
                          "@type": "MusicAlbum",
                          name: review.title,
                          url: absolute(albumURL(review)),
                      },
                      reviewBody: review.body,
                      datePublished: review.posted,
                      reviewRating: {
                          "@type": "Rating",
                          ratingValue: review.rating,
                          bestRating: 10,
                          worstRating: 0,
                      },
                  }
                : path.startsWith("/guides/")
                  ? {
                        "@type": "Article",
                        headline: title,
                        author: { "@type": "Organization", name: "MeloList" },
                    }
                  : items.length
                    ? { "@type": "ItemList", itemListElement: items }
                    : { "@type": "CollectionPage" };
    return JSON.stringify(
        {
            "@context": "https://schema.org",
            "@graph": [
                { url: here, description, name: title, ...entity },
                {
                    "@type": "BreadcrumbList",
                    itemListElement: crumbs.map(([name, href], i) => ({
                        "@type": "ListItem",
                        name,
                        position: i + 1,
                        item: absolute(href!),
                    })),
                },
            ],
        },
        (_, v) => (v === null ? undefined : v),
    ).replace(/</g, "\\u003c");
}
