export type ActivityKind =
    | "rated"
    | "reviewed"
    | "revisited"
    | "loved"
    | "listened"
    | "owned"
    | "unowned"
    | "status_changed";

export type ActivityEntry = {
    kind: ActivityKind;
    target: string;
    image: string | null;
    artist: string;
    albumMbid?: string | null;
    artistMbid?: string | null;
    rating?: number;
    date: string;
    snippet?: string;
};
