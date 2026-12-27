import type { RowPosition } from "../app/_ui/list-position";

type DiaryReturn = { point: RowPosition; count: number };

export function diaryReturn(state: unknown): DiaryReturn | null {
    const saved = (state as { diaryReturn?: DiaryReturn } | null)?.diaryReturn;
    if (
        !saved?.point?.id ||
        !Number.isSafeInteger(saved.count) ||
        saved.count < 1
    )
        return null;
    return saved;
}

export function openAlbumDiary(
    navigation: Pick<History, "state" | "replaceState" | "pushState">,
    href: string,
    point: RowPosition,
    count: number,
) {
    // Both Back and the album's return link revisit this exact history entry.
    navigation.replaceState(
        { ...navigation.state, diaryReturn: { point, count } },
        "",
    );
    navigation.pushState({ fromDiary: true }, "", href);
}
