import { Queue } from "bullmq";
import { getQueueRedis } from "./redis";

export const PORTRAITS = "artist-portraits";
export type PortraitJob = { mbid: string };
let queue: Queue<PortraitJob> | undefined;
export function queuePortrait(mbid: string, interactive = false) {
    queue ??= new Queue<PortraitJob>(PORTRAITS, {
        connection: getQueueRedis(),
    });
    const day = Math.floor(Date.now() / 86400000);
    return queue.add(
        "portrait",
        { mbid },
        {
            jobId: `portrait_${day}_${mbid}`,
            priority: interactive ? 1 : 10,
            attempts: 2,
            backoff: { type: "exponential", delay: 90000 },
            removeOnComplete: { age: 2 * 86400, count: 10000 },
            removeOnFail: { age: 86400, count: 2000 },
        },
    );
}
