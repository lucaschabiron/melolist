"use client";
import { useReportWebVitals } from "next/web-vitals";
import { useEffect } from "react";
import { metrics, pageGroup, type Sample } from "./lib/vitals";

let batch: Sample | undefined;
let timer: number | undefined;
function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (!batch) return;
    const body = JSON.stringify(batch);
    batch = undefined;
    void fetch("/api/vitals", {
        method: "POST",
        body,
        credentials: "omit",
        referrerPolicy: "no-referrer",
        keepalive: true,
        mode: "same-origin",
        headers: { "Content-Type": "application/json" },
    }).catch(() => {});
}
function measure({ name, value }: { name: string; value: number }) {
    if (
        !metrics.includes(name) ||
        navigator.doNotTrack === "1" ||
        (navigator as Navigator & { globalPrivacyControl?: boolean })
            .globalPrivacyControl
    )
        return;
    // Attribute document metrics to the original navigation even after a
    // client-side route change. Never include a URL or the Web Vitals ID.
    const entry = performance.getEntriesByType("navigation")[0];
    if (!entry) return;
    const page = pageGroup(new URL(entry.name).pathname);
    if (!page) return;
    const speed = (
        navigator as Navigator & { connection?: { effectiveType?: string } }
    ).connection?.effectiveType;
    batch ??= {
        page,
        screen: innerWidth < 768 ? "small" : "large",
        connection: speed === "4g" ? "fast" : speed ? "slow" : "unknown",
        values: {},
    };
    batch.values[name] =
        name === "CLS" ? Math.round(value * 1000) / 1000 : Math.round(value);
    if (document.visibilityState === "hidden") queueMicrotask(flush);
    else timer ??= window.setTimeout(flush, 2500);
}
export function Vitals() {
    useReportWebVitals(measure);
    useEffect(() => {
        const hide = () => {
            if (document.visibilityState === "hidden") queueMicrotask(flush);
        };
        document.addEventListener("visibilitychange", hide);
        window.addEventListener("pagehide", flush);
        return () => {
            document.removeEventListener("visibilitychange", hide);
            window.removeEventListener("pagehide", flush);
        };
    }, []);
    return null;
}
