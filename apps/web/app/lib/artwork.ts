// Only use derivatives when R2 has published the complete versioned set.
// A CAA URL or an older object can still be displayed on its own.
const variant = /\/(covers|artists)\/([a-f0-9-]{36})-[a-f0-9]{16}-full\.webp$/i;
export function responsiveArt(src: string, sizes: string) {
    const match = src.match(variant);
    if (!match) return {};
    const small = src.replace(/full\.webp$/, "160.webp");
    const medium = src.replace(/full\.webp$/, "320.webp");
    const width = match[1] === "artists" ? 1280 : 500;
    return { sizes, srcSet: `${small} 160w, ${medium} 320w, ${src} ${width}w` };
}
export function archivePreview(src?: string | null) {
    return src?.replace(
        /^(https:\/\/coverartarchive\.org\/release-group\/[a-f0-9-]{36}\/front)$/i,
        "$1-500",
    );
}
export function archiveFallback(src?: string | null) {
    if (
        src &&
        /^https:\/\/coverartarchive\.org\/release-group\/[0-9a-f-]{36}\/front(?:-500)?$/i.test(
            src,
        )
    )
        return src.replace(/\/front(?:-500)?$/, "/front-250");
    const id = src?.match(
        /\/covers\/([0-9a-f-]{36})(?:-[a-f0-9]{16}-full)?\.webp$/i,
    )?.[1];
    return id
        ? "https://coverartarchive.org/release-group/" + id + "/front-500"
        : null;
}
