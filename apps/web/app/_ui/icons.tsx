import type { CSSProperties } from "react";
import type { StatusId } from "../(app)/albums/[mbid]/album-data";

type IconName =
    | "search"
    | "edit"
    | "disc"
    | "rotate"
    | "chev-down"
    | "chev-right"
    | "chev-left"
    | "external"
    | "plus"
    | "check"
    | "x"
    | "user"
    | "settings"
    | "logout"
    | "pin";

export function Icon({
    name,
    size = 18,
    stroke = 1.5,
}: {
    name: IconName;
    size?: number;
    stroke?: number;
}) {
    const p = {
        "aria-hidden": true,
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: stroke,
        strokeLinecap: "round" as const,
        strokeLinejoin: "round" as const,
        style: { display: "block", flexShrink: 0 } as CSSProperties,
    };
    switch (name) {
        case "search":
            return (
                <svg {...p}>
                    <circle cx="11" cy="11" r="7" />
                    <path d="m20 20-3.5-3.5" />
                </svg>
            );
        case "edit":
            return (
                <svg {...p}>
                    <path d="M11 4H4v16h16v-7" />
                    <path d="m18.5 2.5 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                </svg>
            );
        case "disc":
            return (
                <svg {...p}>
                    <circle cx="12" cy="12" r="9" />
                    <circle cx="12" cy="12" r="2" />
                </svg>
            );
        case "rotate":
            return (
                <svg {...p}>
                    <path d="M3 12a9 9 0 1 0 3-6.7" />
                    <path d="M3 4v5h5" />
                </svg>
            );
        case "chev-down":
            return (
                <svg {...p}>
                    <path d="m6 9 6 6 6-6" />
                </svg>
            );
        case "chev-right":
            return (
                <svg {...p}>
                    <path d="m9 6 6 6-6 6" />
                </svg>
            );
        case "chev-left":
            return (
                <svg {...p}>
                    <path d="m15 6-6 6 6 6" />
                </svg>
            );
        case "external":
            return (
                <svg {...p}>
                    <path d="M15 3h6v6" />
                    <path d="M10 14 21 3" />
                    <path d="M21 14v7H3V3h7" />
                </svg>
            );
        case "plus":
            return (
                <svg {...p}>
                    <path d="M12 5v14M5 12h14" />
                </svg>
            );
        case "check":
            return (
                <svg {...p}>
                    <path d="M20 6 9 17l-5-5" />
                </svg>
            );
        case "x":
            return (
                <svg {...p}>
                    <path d="M18 6 6 18M6 6l12 12" />
                </svg>
            );
        case "user":
            return (
                <svg {...p}>
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 21a8 8 0 0 1 16 0" />
                </svg>
            );
        case "settings":
            return (
                <svg {...p}>
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h.1a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
                </svg>
            );
        case "logout":
            return (
                <svg {...p}>
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <path d="m16 17 5-5-5-5" />
                    <path d="M21 12H9" />
                </svg>
            );
        case "pin":
            return (
                <svg {...p}>
                    <path d="M12 17v5" />
                    <path d="M9 10V4h6v6l2 4H7l2-4z" />
                </svg>
            );
        default:
            return null;
    }
}

export function StatusGlyph({
    kind,
    size = 14,
    filled = true,
}: {
    kind: StatusId;
    filled?: boolean;
    size?: number;
}) {
    const p = {
        "aria-hidden": true,
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        style: { display: "block" } as CSSProperties,
    };
    switch (kind) {
        case "backlog":
            return (
                <svg {...p}>
                    <circle
                        cx="12"
                        cy="12"
                        r="9"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeDasharray="2 3"
                    />
                </svg>
            );
        case "listening":
            return (
                <svg {...p}>
                    <circle
                        cx="12"
                        cy="12"
                        r="9"
                        stroke="currentColor"
                        strokeWidth="1.5"
                    />
                    <circle cx="12" cy="12" r="3" fill="currentColor" />
                </svg>
            );
        case "listened":
            return (
                <svg {...p}>
                    <circle cx="12" cy="12" r="9" fill="currentColor" />
                    <path
                        d="M8 12.5 L11 15 L16 9.5"
                        stroke="var(--color-on-action)"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        fill="none"
                    />
                </svg>
            );
        case "loved":
            return (
                <svg {...p}>
                    <path
                        d="M12 20.5s-7.5-4.6-7.5-10.3a4.2 4.2 0 0 1 7.5-2.6 4.2 4.2 0 0 1 7.5 2.6c0 5.7-7.5 10.3-7.5 10.3z"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        fill={filled ? "currentColor" : "none"}
                    />
                </svg>
            );
        case "shelved":
            return (
                <svg {...p}>
                    <rect
                        x="3"
                        y="11"
                        width="18"
                        height="2"
                        rx="1"
                        fill="currentColor"
                    />
                </svg>
            );
        default:
            return null;
    }
}

export function Glyph({
    name,
    size = 17,
    filled = false,
}: {
    name:
        | "star"
        | "share"
        | "expand"
        | "clock"
        | "headphones"
        | "grid"
        | "list"
        | "filter"
        | "sort"
        | "more"
        | "check"
        | "album";
    size?: number;
    filled?: boolean;
}) {
    return (
        <svg
            aria-hidden="true"
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            {name === "grid" && (
                <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />
            )}
            {name === "list" && (
                <path d="M3 5h2m4 0h12M3 12h2m4 0h12M3 19h2m4 0h12" />
            )}
            {name === "filter" && (
                <>
                    <path d="M3 7h3m5 0h10M3 17h10m5 0h3" />
                    <circle cx="8.5" cy="7" r="2.5" />
                    <circle cx="15.5" cy="17" r="2.5" />
                </>
            )}
            {name === "sort" && <path d="M8 20V4L4 8m12-4v16l4-4" />}
            {name === "more" && (
                <path strokeWidth="4" d="M3 12h.1m8.9 0h.1m8.9 0h.1" />
            )}
            {name === "star" && (
                <path
                    fill={filled ? "currentColor" : "none"}
                    d="m12 2.8 2.8 6 6.6.7-4.9 4.7 1.3 6.6-5.8-3.3-5.8 3.3 1.3-6.6-4.9-4.7 6.6-.7Z"
                />
            )}
            {name === "share" && (
                <path d="M12 15V3m-5 5 5-5 5 5M5 11H3v9h18v-9h-2" />
            )}
            {name === "expand" && (
                <path d="M4 9V4h5M15 4h5v5M4 15v5h5m6 0h5v-5" />
            )}
            {name === "clock" && (
                <>
                    <circle cx={12} cy={12} r={9} />
                    <path d="M12 7v5l3 2" />
                </>
            )}
            {name === "headphones" && (
                <path d="M3 15v-3a9 9 0 0 1 18 0v3M3 15q0-2 2-2h2v7H5q-2 0-2-2zm18 0q0-2-2-2h-2v7h2q2 0 2-2z" />
            )}
            {name === "check" && <path d="m5 12 4 4 10-10" />}
            {name === "album" && (
                <>
                    <rect x="3" y="3" width="18" height="18" rx="3" />
                    <circle cx="12" cy="12" r="5.5" />
                    <circle cx="12" cy="12" r="1" />
                </>
            )}
        </svg>
    );
}
