import { preview } from "@melolist/db";
import { startCreditRefresh } from "./credit-roles";
import { startHealth } from "./catalog-health";
import { startTracklists } from "./tracklists";
import { startEnrichment, budgets, byteLimit } from "./enrich";
import { startPortraits } from "./portraits";
import { startImageBackfill } from "./image-backfill";
import { imageStore, processImage, verifyImages } from "./images";
import { Worker } from "bullmq";
import {
    IMAGE_QUEUE,
    type ImageJob,
    MUSICBRAINZ_QUEUE,
    getQueueRedis,
    type MusicbrainzJobData,
    type MusicbrainzJobName,
} from "@melolist/queue";
import { processFetchArtist } from "./processors/fetch-artist";
import { processFetchReleaseGroup } from "./processors/fetch-release-group";
import { processFetchReleases } from "./processors/fetch-releases";

const WORKER_CONCURRENCY = Math.max(
    Number.parseInt(process.env.WORKER_CONCURRENCY ?? "4", 10) || 1,
    1,
);

const worker = new Worker<
    MusicbrainzJobData[MusicbrainzJobName],
    unknown,
    MusicbrainzJobName
>(
    MUSICBRAINZ_QUEUE,
    async (job) => {
        switch (job.name) {
            case "fetch-artist":
                return processFetchArtist(
                    job as Parameters<typeof processFetchArtist>[0],
                );
            case "fetch-release-group":
                return processFetchReleaseGroup(
                    job as Parameters<typeof processFetchReleaseGroup>[0],
                );
            case "fetch-releases":
                return processFetchReleases(
                    job as Parameters<typeof processFetchReleases>[0],
                );
            default:
                throw new Error(`unknown job: ${job.name}`);
        }
    },
    {
        connection: getQueueRedis(),
        concurrency: WORKER_CONCURRENCY,
    },
);

worker.on("ready", () => {
    console.log(
        `[worker] ready, queue=${MUSICBRAINZ_QUEUE}, concurrency=${WORKER_CONCURRENCY}`,
    );
});

worker.on("completed", (job) => {
    console.log(`[worker] ${job.name} ${job.id} completed`);
});

worker.on("failed", (job, err) => {
    console.error(
        `[worker] ${job?.name} ${job?.id} failed (attempt ${job?.attemptsMade}):`,
        err.message,
    );
});

// Keep artwork downloads out of the rate-limited MusicBrainz queue.
function configuredImages() {
    try {
        return imageStore();
    } catch (error) {
        const diagnostic =
            error instanceof Error &&
            /^Invalid IMAGES_R2_[A-Z_]+$/.test(error.message)
                ? error.message
                : "invalid R2 settings";
        console.error("[images]", diagnostic);
        return null;
    }
}
// Keep interactive lookups but never run background imports or write to R2 in a PR.
const store = preview ? null : configuredImages();
if (preview)
    console.info("[preview] background imports and image writes disabled");
const images = store
    ? new Worker<ImageJob>(
          IMAGE_QUEUE,
          (job) => processImage(store, job.data),
          {
              connection: getQueueRedis(),
              concurrency: 4,
              limiter: { max: 2, duration: 1000 },
          },
      )
    : null;
const stopPortraits =
    store && process.env.CATALOG_LOCAL_ONLY !== "true"
        ? startPortraits(store)
        : null;
const { albums, backfill } = budgets(
    process.env.CATALOG_ENRICH_DAILY,
    process.env.CATALOG_IMPORT_DAILY,
);
const stopCredits =
    !preview && backfill && process.env.CATALOG_LOCAL_ONLY !== "true"
        ? startCreditRefresh(byteLimit)
        : null;
const stopTracklists =
    !preview && process.env.CATALOG_LOCAL_ONLY !== "true"
        ? startTracklists(backfill, byteLimit)
        : null;
const stopEnrichment =
    store && process.env.CATALOG_LOCAL_ONLY !== "true"
        ? startEnrichment(store, albums)
        : null;
const stopHealth =
    store && process.env.CATALOG_LOCAL_ONLY !== "true"
        ? startHealth(store.base, albums, backfill)
        : null;
const stopBackfill = store ? startImageBackfill(store.base) : null;
images?.on("ready", () => console.info("[images] R2 worker ready"));
images?.on("failed", (job, err) =>
    console.warn(
        "[images] job failed",
        job?.id,
        /^(R2 upload failed|Public image check failed|Image source returned|Unexpected image host)/.test(
            err.message,
        )
            ? err.message
            : err.name,
    ),
);
if (!preview && process.env.CHECK_R2_ON_START === "true") {
    if (!store) console.error("[images] missing configuration");
    else
        void verifyImages(store).catch((error) =>
            console.error(
                "[images] check failed",
                error.code ?? error.name,
                error.code ? "" : error.message,
            ),
        );
}

async function shutdown(signal: string) {
    console.log(`[worker] ${signal} received, closing...`);
    stopBackfill?.();
    stopHealth?.();
    stopCredits?.();
    stopEnrichment?.();
    stopTracklists?.();
    await Promise.all([worker.close(), images?.close(), stopPortraits?.()]);
    process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
