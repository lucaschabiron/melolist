import { Queue } from "bullmq";
import { getQueueRedis } from "./redis";

export const IMAGE_QUEUE = "catalog-images";
export type ImageJob = { kind: "covers" | "artists"; mbid: string };
let queue: Queue<ImageJob> | undefined;

export function enqueueImage(kind: ImageJob["kind"], mbid: string) {
    queue ??= new Queue<ImageJob>(IMAGE_QUEUE, {
        connection: getQueueRedis(),
        defaultJobOptions: {
            attempts: 3,
            backoff: { type: "exponential", delay: 10000 },
            removeOnComplete: { age: 86400, count: 5000 },
            removeOnFail: { age: 3600, count: 500 },
        },
    });
    const id = mbid.toLowerCase();
    return queue.add(kind, { kind, mbid: id }, { jobId: `${kind}_${id}` });
}
