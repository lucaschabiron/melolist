"use client";

export default function AppError({ reset }: { reset: () => void }) {
    return (
        <main className="mx-auto max-w-150 px-6 py-16">
            <h1 className="text-h3 text-paper">This page couldn’t load.</h1>
            <button
                className="mt-4 text-caption text-steel hover:text-paper cursor-pointer"
                onClick={reset}
            >
                Try again
            </button>
        </main>
    );
}
