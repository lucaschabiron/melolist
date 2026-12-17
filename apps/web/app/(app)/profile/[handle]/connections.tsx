"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { apiBaseUrl } from "../../../../lib/config";
import { Avatar, Icon } from "../../_components/primitives";
import type { ProfileData } from "./profile-view";
import css from "./profile.module.css";

type List = "followers" | "following";
type Member = { handle: string; imageUrl: string | null; bio: string | null };

function Connections({
    handle,
    type,
    close,
}: {
    handle: string;
    type: List;
    close: () => void;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    const [page, setPage] = useState(0);
    const [attempt, setAttempt] = useState(0);
    const [members, setMembers] = useState<Member[]>([]);
    const [more, setMore] = useState(false);
    const [pending, setPending] = useState(true);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        const el = ref.current!;
        const previous = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        el.showModal();
        return () => {
            el.close();
            document.body.style.overflow = previous;
        };
    }, []);
    useEffect(() => {
        const controller = new AbortController();
        const path = `users/${encodeURIComponent(handle)}/connections/${type}?limit=25&offset=${page * 25}`;
        async function load() {
            try {
                const response = await fetch(new URL(path, apiBaseUrl), {
                    credentials: "include",
                    cache: "no-store",
                    signal: controller.signal,
                });
                if (!response.ok) throw new Error();
                const data: { items: Member[]; hasMore: boolean } =
                    await response.json();
                if (controller.signal.aborted) return;
                setMembers((old) => [
                    ...old,
                    ...data.items.filter(
                        (m) => !old.some((o) => o.handle === m.handle),
                    ),
                ]);
                setMore(data.hasMore);
            } catch {
                if (!controller.signal.aborted) setFailed(true);
            } finally {
                if (!controller.signal.aborted) setPending(false);
            }
        }
        void load();
        return () => controller.abort();
    }, [handle, type, page, attempt]);
    return (
        <dialog
            ref={ref}
            className={css.modal}
            aria-labelledby="connections-title"
            onCancel={close}
            onClick={(e) => {
                if (e.target === e.currentTarget) close();
            }}
        >
            <div>
                <header>
                    <h2 id="connections-title">
                        {type === "followers" ? "Followers" : "Following"}
                    </h2>
                    <button aria-label="Close" onClick={close}>
                        <Icon name="x" />
                    </button>
                </header>
                <div className={css.members}>
                    {members.map((m) => (
                        <Link
                            key={m.handle}
                            href={`/profile/${encodeURIComponent(m.handle)}`}
                            onClick={close}
                        >
                            <Avatar
                                imageUrl={m.imageUrl}
                                name={m.handle}
                                seed={m.handle}
                                size={44}
                            />
                            <span className={css.copy}>
                                <strong>
                                    @<span>{m.handle}</span>
                                </strong>
                                {m.bio && <small>{m.bio}</small>}
                            </span>
                            <Icon name="chev-right" size={15} />
                        </Link>
                    ))}
                    {pending ? (
                        <p role="status">Loading…</p>
                    ) : failed ? (
                        <p role="alert">
                            Couldn’t load profiles.{" "}
                            <button
                                onClick={() => {
                                    setFailed(false);
                                    setPending(true);
                                    setAttempt((v) => v + 1);
                                }}
                            >
                                Try again
                            </button>
                        </p>
                    ) : more ? (
                        <button
                            className={css.action}
                            onClick={() => {
                                setPending(true);
                                setPage((v) => v + 1);
                            }}
                        >
                            Show more
                        </button>
                    ) : !members.length ? (
                        <p>
                            {type === "followers"
                                ? "No public followers yet."
                                : "No public profiles followed yet."}
                        </p>
                    ) : null}
                </div>
            </div>
        </dialog>
    );
}

export function ProfileLinks({ profile }: { profile: ProfileData }) {
    const router = useRouter();
    const [pending, start] = useTransition();
    const [failed, setFailed] = useState(false);
    const [list, setList] = useState<List | null>(null);
    const { social, handle } = profile;
    const following = social?.isFollowing || profile.canUnfollow;
    function toggle() {
        setFailed(false);
        start(async () => {
            try {
                const r = await fetch(
                    new URL(
                        `users/${encodeURIComponent(handle)}/follow`,
                        apiBaseUrl,
                    ),
                    {
                        method: following ? "DELETE" : "PUT",
                        credentials: "include",
                    },
                );
                if (!r.ok) throw new Error();
                router.refresh();
            } catch {
                setFailed(true);
            }
        });
    }
    return (
        <div className={css.links}>
            {profile.isOwnProfile ? (
                <Link href="/settings" className={css.action}>
                    <Icon name="edit" size={14} />
                    Edit profile
                </Link>
            ) : (
                (social || following) && (
                    <button
                        type="button"
                        className={css.action}
                        data-primary={!following}
                        disabled={pending}
                        onClick={toggle}
                        aria-label={following ? "Unfollow" : "Follow"}
                    >
                        <Icon
                            name={following ? "check" : "plus"}
                            size={16}
                            stroke={2}
                        />
                        {pending ? (
                            "Saving…"
                        ) : profile.privateProfile ? (
                            "Unfollow"
                        ) : following ? (
                            <>
                                <span className={css.current}>Following</span>
                                <span className={css.remove}>Unfollow</span>
                            </>
                        ) : (
                            "Follow"
                        )}
                    </button>
                )
            )}
            {social && (
                <div className={css.counts}>
                    <button onClick={() => setList("followers")}>
                        <b>{social.followers}</b>{" "}
                        {social.followers === 1 ? "Follower" : "Followers"}
                    </button>
                    <button onClick={() => setList("following")}>
                        <b>{social.following}</b> Following
                    </button>
                </div>
            )}
            {list && (
                <Connections
                    handle={handle}
                    type={list}
                    close={() => setList(null)}
                />
            )}
            {failed && <p role="alert">Couldn’t save. Please try again.</p>}
        </div>
    );
}
