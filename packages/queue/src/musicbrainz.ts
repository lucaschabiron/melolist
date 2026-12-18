import { Queue } from "bullmq";
import { getQueueRedis } from "./redis";

export const MUSICBRAINZ_QUEUE = "musicbrainz";

export type MusicbrainzJobName =
    | "fetch-artist"
    | "fetch-release-group"
    | "fetch-releases";

export type MusicbrainzJobData = {
    "fetch-artist": { mbid: string };
    "fetch-release-group": { mbid: string };
    "fetch-releases": { releaseGroupMbid: string };
};

export type MusicbrainzJobReturn = {
    "fetch-artist": { artistId: string };
    "fetch-release-group": { releaseGroupId: string };
    "fetch-releases": { count: number };
};

let queue: Queue | null = null;

export function getMusicbrainzQueue(): Queue {
    if (queue) return queue;
    queue = new Queue(MUSICBRAINZ_QUEUE, {
        connection: getQueueRedis(),
        defaultJobOptions: {
            attempts: 3,
            backoff: { type: "exponential", delay: 2000 },
            removeOnComplete: { age: 3600, count: 500 },
            removeOnFail: { age: 24 * 3600 },
        },
    });
    return queue;
}

function jobId(name: MusicbrainzJobName, mbid: string): string {
    return `${name}_${mbid}`;
}

export async function enqueueFetchArtist(mbid: string) {
    return getMusicbrainzQueue().add(
        "fetch-artist" satisfies MusicbrainzJobName,
        { mbid } satisfies MusicbrainzJobData["fetch-artist"],
        { jobId: jobId("fetch-artist", mbid) },
    );
}

export async function enqueueRefreshArtist(mbid: string) {
    const refreshWindow = Math.floor(Date.now() / (60 * 60 * 1000));
    return getMusicbrainzQueue().add(
        "fetch-artist" satisfies MusicbrainzJobName,
        { mbid } satisfies MusicbrainzJobData["fetch-artist"],
        { jobId: `refresh-artist_${mbid}_${refreshWindow}` },
    );
}

export async function enqueueFetchReleaseGroup(mbid: string) {
    return getMusicbrainzQueue().add(
        "fetch-release-group" satisfies MusicbrainzJobName,
        { mbid } satisfies MusicbrainzJobData["fetch-release-group"],
        { jobId: jobId("fetch-release-group", mbid) },
    );
}

export async function enqueueFetchReleases(releaseGroupMbid: string) {
    const queue = getMusicbrainzQueue();
    const id = jobId("fetch-releases", releaseGroupMbid);
    const previous = await queue.getJob(id);
    if (previous) {
        const state = await previous.getState();
        // Keep a single job across page loads and retries. BullMQ retains
        // failed jobs, so adding the same ID alone never schedules a retry.
        if (state !== "failed" && state !== "completed") return previous;
        const cooldown = state === "failed" ? 60000 : 3600000;
        if (Date.now() - (previous.finishedOn ?? 0) < cooldown) return previous;
        // Atomic retry avoids removing a job another request already started.
        try {
            await previous.retry(state, {
                resetAttemptsMade: true,
                resetAttemptsStarted: true,
            });
            return previous;
        } catch (error) {
            const active = await queue.getJob(id);
            if (active) {
                if ((await active.getState()) === state) throw error;
                return active;
            }
        }
    }
    return queue.add(
        "fetch-releases" satisfies MusicbrainzJobName,
        { releaseGroupMbid } satisfies MusicbrainzJobData["fetch-releases"],
        {
            jobId: id,
            attempts: 4,
            backoff: { type: "exponential", delay: 4000 },
        },
    );
}

export type JobStatusResponse = {
    id: string;
    name: MusicbrainzJobName;
    status:
        | "queued"
        | "active"
        | "delayed"
        | "completed"
        | "failed"
        | "unknown";
    attemptsMade: number;
    error?: string;
};

export async function getJobStatus(
    id: string,
): Promise<JobStatusResponse | null> {
    const q = getMusicbrainzQueue();
    const job = await q.getJob(id);
    if (!job) return null;
    const state = await job.getState();

    const map: Record<string, JobStatusResponse["status"]> = {
        waiting: "queued",
        "waiting-children": "queued",
        prioritized: "queued",
        active: "active",
        delayed: "delayed",
        completed: "completed",
        failed: "failed",
    };

    return {
        id: job.id!,
        name: job.name as MusicbrainzJobName,
        status: map[state] ?? "unknown",
        attemptsMade: job.attemptsMade,
        error: job.failedReason,
    };
}
