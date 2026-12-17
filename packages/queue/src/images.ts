import { createHash } from "node:crypto";
import { Queue } from "bullmq";
import { getQueueRedis } from "./redis";

export const IMAGE_QUEUE = "catalog-images";
export type ImageJob = { kind: "covers" | "artists"; mbid: string };
let queue: Queue<ImageJob> | undefined;

export function enqueueImage(
    kind: ImageJob["kind"],
    mbid: string,
    source?: string,
) {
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
    const variant =
        source && (kind === "artists" || source.endsWith(".webp"))
            ? "_" +
              createHash("sha256").update(source).digest("hex").slice(0, 16)
            : "";
    return queue.add(
        kind,
        { kind, mbid: id },
        { jobId: `v2_${kind}_${id}${variant}` },
    );
}
