"use client";

export function SkipLink() {
    return (
        <nav aria-label="Skip links">
            <a
                className="ui-skip"
                href="#main-content"
                onClick={(event) => {
                    const target = document.getElementById("main-content");
                    if (!target) return;
                    // Keep fragments used by password recovery and deep links intact.
                    event.preventDefault();
                    target.focus({ preventScroll: true });
                    target.scrollIntoView({ block: "start" });
                }}
            >
                Skip to content
            </a>
        </nav>
    );
}
