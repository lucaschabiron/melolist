import { validSample } from "../../lib/vitals";
import { VitalsSummary } from "./aggregate";

const summary = new VitalsSummary();
let lastMinute = 0,
    received = 0;
function report() {
    for (const row of summary.drain(Date.now()))
        console.info("[web-vitals]", JSON.stringify(row));
}
setInterval(report, 60000).unref();

export async function POST(request: Request) {
    const origin = request.headers.get("origin");
    if (
        origin !== "https://melolist.com" &&
        !(
            origin &&
            /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin) &&
            new URL(origin).host === request.headers.get("host")
        )
    )
        return new Response(null, { status: 403 });
    if (request.headers.get("content-type") !== "application/json")
        return new Response(null, { status: 415 });
    const bytes = Number(request.headers.get("content-length"));
    if (!(bytes > 0 && bytes <= 512))
        return new Response(null, { status: 413 });
    const minute = Math.floor(Date.now() / 60000);
    if (minute !== lastMinute) {
        lastMinute = minute;
        received = 0;
    }
    if (++received > 3000) return new Response(null, { status: 429 });
    const sample: unknown = await request.json().catch(() => null);
    if (!validSample(sample)) return new Response(null, { status: 400 });
    summary.add(sample, Date.now());
    return new Response(null, { status: 204 });
}
