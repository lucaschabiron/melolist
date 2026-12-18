import type { Sample } from "../../lib/vitals";
const interval = 15 * 60 * 1000;
const day = 24 * 60 * 60 * 1000;
// Bounded per-process groups. Never retain a list of individual visits.
export class VitalsSummary {
    private groups = new Map<string, { start: number; values: number[] }>();
    add(sample: Sample, now: number) {
        for (const [metric, value] of Object.entries(sample.values)) {
            const key = [
                sample.page,
                sample.screen,
                sample.connection,
                metric,
            ].join("/");
            let bucket = this.groups.get(key);
            if (!bucket || now - bucket.start >= day) {
                bucket = { start: now, values: [] };
                this.groups.set(key, bucket);
            }
            if (bucket.values.length < 512) bucket.values.push(value);
        }
    }
    drain(now: number) {
        const reports = [];
        for (const [key, { start, values }] of this.groups) {
            if (
                values.length >= 5 &&
                (now - start >= interval || values.length >= 512)
            ) {
                const [page, screen, connection, metric] = key.split("/");
                values.sort((a, b) => a - b);
                reports.push({
                    page,
                    screen,
                    connection,
                    metric,
                    count: values.length,
                    p75: values[Math.ceil(0.75 * values.length) - 1],
                });
                this.groups.delete(key);
            } else if (now - start >= day) this.groups.delete(key);
        }
        return reports;
    }
}
