"use client";
import {
    createContext,
    useContext,
    useLayoutEffect,
    useRef,
    useState,
    type RefObject,
} from "react";
import Form from "next/form";
import Link from "next/link";
import { ActionLink, Button, PageTitle } from "../_ui/controls";
import { MusicSearchInput, searchCategories } from "../_ui/music-search";
import css from "./public.module.css";

// The results replace the form. Carry over only edits made while that
// exact submission is in flight, never on a later Back or Forward visit.
export type Submission = { query: string; draft?: string };
export const PendingSearch = createContext<RefObject<Submission | null> | null>(
    null,
);

export function Search({
    query,
    filter = "all",
}: {
    query: string;
    filter?: string;
}) {
    const [draft, setDraft] = useState(query);
    const input = useRef<HTMLInputElement>(null);
    const pending = useContext(PendingSearch);
    useLayoutEffect(() => {
        const submission = pending?.current;
        if (submission?.query === query && submission.draft !== undefined) {
            setDraft(submission.draft);
            input.current?.focus({ preventScroll: true });
        }
    }, [pending, query]);
    const category = searchCategories.find((c) => c.filter === filter);
    return (
        <header>
            <PageTitle
                actions={
                    query || filter !== "all" ? (
                        <ActionLink tone="quiet" href="/discover">
                            {query ? "Clear search" : "All music"}
                        </ActionLink>
                    ) : (
                        <ActionLink tone="quiet" href="#browse">
                            Browse <span aria-hidden="true">↓</span>
                        </ActionLink>
                    )
                }
            >
                Discover
            </PageTitle>
            <Form
                data-music-search=""
                className={css.search}
                action="/discover"
                onSubmit={() => {
                    if (pending) pending.current = { query: draft.trim() };
                }}
            >
                <MusicSearchInput
                    className="ui-field"
                    ref={input}
                    {...(filter === "songs"
                        ? { placeholder: "Search tracks by title or artist…" }
                        : {})}
                    minLength={2}
                    value={draft}
                    onChange={(event) => {
                        const text = event.target.value;
                        event.target.setCustomValidity(
                            text && text.trim().length < 2
                                ? "Enter at least two characters."
                                : "",
                        );
                        setDraft(text);
                        if (pending?.current) pending.current.draft = text;
                    }}
                    required
                    aria-label={
                        filter === "all"
                            ? "Search music and listeners"
                            : "Search " + category?.label.toLowerCase()
                    }
                />
                {filter !== "all" && (
                    <input type="hidden" name="type" value={filter} />
                )}
                <Button type="submit">Search</Button>
            </Form>
            {query && (
                <nav
                    className="ui-tabs ui-search-tabs"
                    aria-label="Filter results"
                >
                    {searchCategories.map(({ filter: key, label }) => (
                        <Link
                            key={key}
                            prefetch={false}
                            onClick={(event) => {
                                if (!input.current?.reportValidity())
                                    event.preventDefault();
                            }}
                            aria-current={filter === key ? "page" : undefined}
                            href={
                                "/discover?q=" +
                                encodeURIComponent(draft.trim()) +
                                (key === "all" ? "" : "&type=" + key)
                            }
                        >
                            {label}
                        </Link>
                    ))}
                </nav>
            )}
        </header>
    );
}
