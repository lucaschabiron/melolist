"use client";

import { archiveFallback, archivePreview, responsiveArt } from "../lib/artwork";
import { type CSSProperties, useState } from "react";
const COVER_PALETTES: Array<[string, string, string]> = [
    ["#241106", "#5b3a1e", "#8a5a2e"],
    ["#0a1a2a", "#1e4a6b", "#3a6b8a"],
    ["#2a0a2a", "#5b1e5b", "#8a2e7a"],
    ["#14281a", "#2e5b3a", "#4a8a5b"],
    ["#2a140a", "#6b3a1e", "#a85a3e"],
    ["#14141a", "#2e2e4a", "#4a4a6b"],
    ["#0a1a0a", "#1e3a1e", "#2e5b2e"],
    ["#1a1408", "#3a2e14", "#5b4a24"],
    ["#08141a", "#14283a", "#1e3a5b"],
];

function coverPalette(seed: string): [string, string, string] {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
        hash = (hash * 31 + seed.charCodeAt(i)) | 0;
    }
    return COVER_PALETTES[Math.abs(hash) % COVER_PALETTES.length]!;
}

const avatarColors = [
    "var(--color-action)",
    "var(--color-ink)",
    "var(--color-love)",
];

function initialsFor(name: string | null | undefined) {
    if (!name) return "·";
    const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
    if (parts.length === 0) return "·";
    return parts.map((p) => p[0]!.toUpperCase()).join("");
}

export function Avatar({
    imageUrl,
    name,
    seed,
    size = 36,
    className = "",
}: {
    imageUrl: string | null | undefined;
    name: string | null | undefined;
    seed: string;
    size?: number;
    className?: string;
}) {
    const colorIndex =
        Array.from(seed).reduce((sum, char) => sum + char.charCodeAt(0), 0) %
        avatarColors.length;
    const [failed, setFailed] = useState<string>();
    if (imageUrl && failed !== imageUrl) {
        return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
                src={imageUrl}
                onError={() => setFailed(imageUrl)}
                alt={name ?? "avatar"}
                width={size}
                height={size}
                className={`rounded-full object-cover shrink-0 ${className}`}
                style={{ width: size, height: size }}
            />
        );
    }
    return (
        <div
            className={`rounded-full flex items-center justify-center shrink-0 text-on-action font-medium ${className}`}
            style={{
                width: size,
                height: size,
                background: avatarColors[colorIndex],
                fontSize: Math.round(size * 0.4),
                letterSpacing: "0.02em",
            }}
        >
            {initialsFor(name)}
        </div>
    );
}

export function CoverArt({
    loading = "lazy",
    priority = false,
    sizes,
    src,
    title,
    portrait = false,
    alt = portrait ? title : `${title} cover`,
    seed,
    size,
    className = "",
}: {
    src: string | null | undefined;
    loading?: "eager" | "lazy";
    priority?: boolean;
    sizes?: string;
    title: string;
    alt?: string;
    portrait?: boolean;
    seed: string;
    size?: number;
    className?: string;
}) {
    const [failedSrc, setFailedSrc] = useState<string | null>(null);
    const [failedFallback, setFailedFallback] = useState<string | null>(null);
    const [failedThumbnail, setFailedThumbnail] = useState<string | null>(null);
    const fallback = archiveFallback(src);
    const primary = archivePreview(src);
    const displayed = primary === failedSrc ? fallback : primary;
    const sizeStyle: CSSProperties = size ? { width: size, height: size } : {};
    const kind = portrait ? "portrait" : "cover";
    if (!displayed || failedFallback === displayed) {
        const [base, from, to] = coverPalette(seed);
        const initial =
            Array.from(title.trim().replace(/^@/, ""))[0]?.toUpperCase() ?? "?";
        return (
            <span
                data-artwork={kind}
                role={alt ? "img" : undefined}
                aria-label={alt || undefined}
                aria-hidden={!alt}
                className={"ui-art ui-placeholder " + className}
                style={{
                    ...sizeStyle,
                    ...(!portrait && {
                        background:
                            "linear-gradient(135deg, " +
                            from +
                            ", " +
                            to +
                            ") " +
                            base,
                    }),
                }}
            >
                <svg viewBox="0 0 100 100" aria-hidden="true">
                    <text
                        x="50"
                        y="51"
                        dominantBaseline="central"
                        textAnchor="middle"
                        fill="currentColor"
                        fontSize={portrait ? 40 : 28}
                        fontWeight="550"
                    >
                        {initial}
                    </text>
                </svg>
            </span>
        );
    }

    const responsive =
        failedThumbnail === displayed
            ? {}
            : responsiveArt(
                  displayed,
                  sizes ??
                      (size
                          ? size + "px"
                          : priority
                            ? "(max-width: 690px) 40vw, 240px"
                            : "auto, 175px"),
              );
    function fail(image: HTMLImageElement) {
        if (!displayed) return;
        if (
            responsive.srcSet &&
            image.currentSrc &&
            image.currentSrc !== image.src
        ) {
            setFailedThumbnail(displayed);
        } else if (displayed === primary) setFailedSrc(displayed);
        else setFailedFallback(displayed);
    }
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            key={displayed + (responsive.srcSet ? "-responsive" : "-original")}
            {...responsive}
            src={displayed}
            data-artwork={kind}
            decoding="async"
            fetchPriority={priority ? "high" : "auto"}
            loading={priority ? "eager" : loading}
            alt={alt}
            width={size ?? 500}
            height={size ?? 500}
            ref={(image) => {
                // A failed request can finish before the server-rendered page hydrates.
                if (image?.complete && !image.naturalWidth && image.currentSrc)
                    fail(image);
            }}
            onError={(e) => fail(e.currentTarget)}
            className={`ui-art ${className}`}
            style={sizeStyle}
        />
    );
}
