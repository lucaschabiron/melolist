import { and, db, eq, musicList, musicListItem, sql } from "@melolist/db";

type Step = { mbid: string; transition: string };

export function orderList(userId: string, listId: string, steps: Step[]) {
    return db.transaction(async (tx) => {
        const [list] = await tx
            .select({ id: musicList.id })
            .from(musicList)
            .where(and(eq(musicList.userId, userId), eq(musicList.id, listId)))
            .for("update");
        if (!list) return "missing";
        const current = await tx
            .select({ id: musicListItem.releaseGroupId })
            .from(musicListItem)
            .where(eq(musicListItem.listId, listId))
            .for("update");
        const ids = new Set(steps.map((step) => step.mbid));
        if (ids.size !== steps.length || steps[0]?.transition.trim())
            return "invalid";
        if (
            current.length !== steps.length ||
            current.some((item) => !ids.has(item.id))
        )
            return "changed";

        // A transition introduces its destination. A list without an explicit
        // order retains its original newest-first order.
        const items = steps.map((step) => ({
            id: step.mbid,
            note: step.transition.trim() || null,
        }));
        await tx.execute(sql`UPDATE music_list_item i
            SET position = step.pos, transition = step.value->>'note'
            FROM jsonb_array_elements(${JSON.stringify(items)}::jsonb) WITH ORDINALITY AS step(value,pos)
            WHERE i.list_id=${listId} AND i.release_group_id=(step.value->>'id')::uuid`);
        return "saved";
    });
}

export async function removeFromList(listId: string, album: string) {
    // Drop both transitions that referenced the removed album. The remaining
    // positions can be sparse until the next edit.
    await db.execute(sql`WITH removed AS (
        DELETE FROM music_list_item WHERE list_id=${listId} AND release_group_id=${album}
        RETURNING position
    ) UPDATE music_list_item i SET transition=NULL FROM removed
      WHERE i.list_id=${listId} AND i.position=removed.position+1`);
}
