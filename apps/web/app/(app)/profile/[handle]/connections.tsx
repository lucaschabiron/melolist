"use client";
import { CopyValue } from "../../../_ui/copy-value";
import { useConfirmation } from "../../../_ui/confirmation";
import { ActionLink, Button } from "../../../_ui/controls";
import { Avatar } from "../../../_ui/artwork";
import { Modal } from "../../../_ui/dialog";
import { Icon } from "../../../_ui/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { apiBaseUrl } from "../../../../lib/config";
import { profileAudience } from "../../audience";

import type { ProfileData } from "./profile-view";
import css from "./profile.module.css";

type List = "followers" | "following" | "requests";
type Member = {
    connectionId?: string;
    handle: string;
    imageUrl: string | null;
    bio: string | null;
};

export function Connections({
    handle,
    type,
    close,
}: {
    handle: string;
    type: List;
    close: () => void;
}) {
    const router = useRouter();
    const { ask, confirmation } = useConfirmation();
    const [offset, setOffset] = useState(0);
    const [busy, setBusy] = useState<string | null>(null);
    const [notice, setNotice] = useState("");
    async function manage(m: Member, action: "accept" | "decline" | "remove") {
        if (!m.connectionId || busy) return;
        setBusy(m.connectionId);
        setNotice("");
        try {
            const r = await fetch(
                new URL("users/me/followers/" + m.connectionId, apiBaseUrl),
                {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action }),
                },
            );
            if (!r.ok && r.status !== 404) throw new Error();
            setMembers((old) =>
                old.filter((item) => item.connectionId !== m.connectionId),
            );
            setNotice(
                !r.ok
                    ? "This relationship has already changed."
                    : action === "accept"
                      ? "Accepted @" + m.handle
                      : action === "decline"
                        ? "Request declined."
                        : "Follower removed.",
            );
            window.dispatchEvent(new Event("melolist:requests"));
            router.refresh();
        } catch {
            setNotice("Couldn’t save. Try again.");
        } finally {
            setBusy(null);
        }
    }
    const [attempt, setAttempt] = useState(0);
    const [members, setMembers] = useState<Member[]>([]);
    const [more, setMore] = useState(false);
    const [pending, setPending] = useState(true);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        const path = `users/${encodeURIComponent(handle)}/connections/${type}?limit=25&offset=${offset}`;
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
    }, [handle, type, offset, attempt]);
    const title =
        type === "requests"
            ? "Follow requests"
            : type === "followers"
              ? "Followers"
              : "Following";
    return (
        <Modal label={title} close={close} busy={!!busy}>
            <h2>{title}</h2>
            {confirmation}
            <div className={css.members}>
                {notice && (
                    <div role="status" className={css.notice}>
                        {notice}
                    </div>
                )}
                {members.map((m) => (
                    <div
                        key={m.connectionId ?? m.handle}
                        className={css.member}
                    >
                        <Link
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
                            {!m.connectionId && (
                                <Icon name="chev-right" size={15} />
                            )}
                        </Link>
                        {m.connectionId && (
                            <div className={css.manage}>
                                {type === "requests" ? (
                                    <>
                                        <Button
                                            disabled={!!busy || pending}
                                            onClick={() => manage(m, "accept")}
                                        >
                                            Accept
                                        </Button>
                                        <Button
                                            tone="secondary"
                                            disabled={!!busy || pending}
                                            onClick={() => manage(m, "decline")}
                                        >
                                            Decline
                                        </Button>
                                    </>
                                ) : (
                                    <Button
                                        tone="secondary"
                                        disabled={!!busy || pending}
                                        onClick={() =>
                                            ask({
                                                title: "Remove follower?",
                                                message:
                                                    "Remove @" +
                                                    m.handle +
                                                    " from your followers?",
                                                cancel: "Keep follower",
                                                confirm: "Remove follower",
                                                onConfirm: () =>
                                                    void manage(m, "remove"),
                                            })
                                        }
                                    >
                                        Remove
                                    </Button>
                                )}
                            </div>
                        )}
                    </div>
                ))}
                {pending ? (
                    <p role="status">Loading…</p>
                ) : failed ? (
                    <p role="alert">
                        Couldn’t load profiles.{" "}
                        <Button
                            tone="quiet"
                            onClick={() => {
                                setFailed(false);
                                setPending(true);
                                setAttempt((v) => v + 1);
                            }}
                        >
                            Try again
                        </Button>
                    </p>
                ) : more ? (
                    <Button
                        tone="secondary"
                        className={css.action}
                        onClick={() => {
                            setPending(true);
                            setOffset(members.length);
                            setAttempt((v) => v + 1);
                        }}
                    >
                        Show more
                    </Button>
                ) : !members.length ? (
                    <p>
                        {type === "requests"
                            ? "No pending requests."
                            : type === "followers"
                              ? "No followers to show."
                              : "No profiles to show."}
                    </p>
                ) : null}
            </div>
        </Modal>
    );
}

export function ProfileLinks({ profile }: { profile: ProfileData }) {
    const router = useRouter();
    const [pending, start] = useTransition();
    const [failed, setFailed] = useState(false);
    const [list, setList] = useState<List | null>(null);
    const { social, handle } = profile;
    const following = social?.isFollowing;
    const requested = profile.requested;
    const [copied, setCopied] = useState(false);
    const [manual, setManual] = useState("");
    async function copy() {
        const url =
            window.location.origin + "/profile/" + encodeURIComponent(handle);
        try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            setManual(url);
        }
    }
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
                        method: following || requested ? "DELETE" : "PUT",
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
                <div className={css.owner}>
                    <Button
                        tone="secondary"
                        onClick={copy}
                        className="ui-square"
                        aria-label={copied ? "Copied" : "Copy profile link"}
                        title="Copy profile link"
                    >
                        <Icon name={copied ? "check" : "external"} size={16} />
                    </Button>
                    {copied && (
                        <span role="status" className="sr-only">
                            Copied
                        </span>
                    )}
                    <ActionLink href="/settings" className={css.action}>
                        <Icon name="edit" size={14} />
                        Edit profile
                    </ActionLink>
                </div>
            ) : (
                (social || profile.privateProfile) && (
                    <Button
                        className={css.action}
                        tone={following || requested ? "secondary" : "primary"}
                        disabled={pending}
                        onClick={toggle}
                        aria-label={
                            following && !pending && !requested
                                ? "Following. Unfollow @" + handle
                                : undefined
                        }
                    >
                        <Icon
                            name={
                                requested ? "x" : following ? "check" : "plus"
                            }
                            size={16}
                            stroke={2}
                        />
                        {pending ? (
                            "Saving…"
                        ) : requested ? (
                            "Cancel request"
                        ) : following ? (
                            <>
                                <span className={css.current}>Following</span>
                                <span className={css.remove}>Unfollow</span>
                            </>
                        ) : profile.privateProfile ? (
                            "Request to follow"
                        ) : (
                            "Follow"
                        )}
                    </Button>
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
            {profile.isOwnProfile && (
                <p className={css.visitorNote}>
                    {profileAudience(profile.isPrivate)}{" "}
                    <Link
                        prefetch={false}
                        href={
                            "/listener/" +
                            encodeURIComponent(handle) +
                            "?preview=1"
                        }
                    >
                        View as visitor →
                    </Link>
                </p>
            )}
            {profile.isOwnProfile && profile.isPrivate && (
                <button
                    className={css.requests}
                    onClick={() => setList("requests")}
                >
                    Follow requests{" "}
                    {profile.requests > 0 && <b>{profile.requests}</b>}
                    <Icon name="chev-right" size={14} />
                </button>
            )}
            {manual && (
                <Modal label="Copy profile link" close={() => setManual("")}>
                    <h2>Copy profile link</h2>
                    <CopyValue
                        label="Profile URL"
                        value={manual}
                        action="Copy link"
                    />
                </Modal>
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
