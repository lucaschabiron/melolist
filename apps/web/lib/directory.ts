export const directories = {
    artist: "Artists",
    album: "Albums",
    track: "Tracks",
};
export type Kind = keyof typeof directories;
export const kinds = Object.keys(directories) as Kind[];
export type Directory = {
    kind: Kind;
    page: number;
    pages: number;
    total: number;
    entries: {
        id: string;
        label: string;
        display: string;
        detail: string | null;
        image: string | null;
        ms?: number | null;
        count?: number;
        average?: number | null;
    }[];
};

export function directoryPath(kind: Kind, page = 1) {
    return "/discover/" + kind + "s" + (page > 1 ? "/" + page : "");
}

export function parseDirectory(parts: string[]) {
    const kind = kinds.find((k) => k + "s" === parts[0]);
    const number = parts[1] ?? "1";
    if (!kind || parts.length > 2 || !/^[1-9]\d{0,4}$/.test(number)) return;
    return { kind, page: Number(number) };
}

export function pageNumbers(page: number, pages: number) {
    const start = Math.max(1, Math.min(pages - 4, page - 2));
    return Array.from({ length: Math.min(pages, 5) }, (_, i) => start + i);
}
