"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { apiBaseUrl } from "../../../lib/config";
import { useStreamingService } from "../../streaming/use-service";
import { names, type Provider } from "../../streaming/links";
import { marks } from "../../streaming/marks";
import { authClient } from "../../lib/auth-client";
import { Avatar, CoverArt, Icon } from "../_components/primitives";
import { Modal } from "../albums/[mbid]/album-primitives";
import { Connections } from "../profile/[handle]/connections";
import { request } from "../albums/[mbid]/album-client";
import { Appearance } from "../../appearance";
import { profileAudience } from "../audience";
import { Apps } from "./apps";
import { Imports } from "./imports";
import css from "./settings.module.css";

type Pin = {
    caption?: string | null;
    mbid: string;
    title: string;
    primaryArtistCredit: string;
    coverArtUrl: string | null;
};
export type MeResponse = {
    id: string;
    handle: string | null;
    displayName: string;
    email: string;
    imageUrl: string | null;
    bio: string | null;
    location: string | null;
    isPrivate: boolean;
    pins: Pin[];
    requests: number;
};

async function patchMe(body: Record<string, unknown>) {
    const res = await fetch(new URL("users/me", apiBaseUrl), {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    return res.json();
}

async function uploadAvatar(file: File): Promise<{ imageUrl: string }> {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch(new URL("users/me/avatar", apiBaseUrl), {
        method: "POST",
        credentials: "include",
        body: fd,
    });
    if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
            error?: string;
        };
        throw new Error(data.error ?? `upload failed (${res.status})`);
    }
    return res.json();
}

async function deleteAvatar() {
    const res = await fetch(new URL("users/me/avatar", apiBaseUrl), {
        method: "DELETE",
        credentials: "include",
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
}

type Hit = Omit<Pin, "primaryArtistCredit"> & {
    artistCredit: string;
    firstReleaseDate: string | null;
};
function Picker({
    pins,
    index,
    close,
    update,
}: {
    pins: Pin[];
    index: number;
    close: () => void;
    update: (p: Pin[]) => void;
}) {
    const pin = pins[index];
    const [query, setQuery] = useState(""),
        [results, setResults] = useState<Hit[]>([]),
        [state, setState] = useState(""),
        [attempt, setAttempt] = useState(0);
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => {
        input.current?.focus();
    }, []);
    useEffect(() => {
        const q = query.trim();
        if (q.length < 2) return;
        const c = new AbortController();
        const t = setTimeout(() => {
            void request<{ releaseGroups: Hit[] }>(
                "catalog/search/release-groups?q=" + encodeURIComponent(q),
                "GET",
                undefined,
                c.signal,
            )
                .then((r) => {
                    if (c.signal.aborted) return;
                    setResults(r.releaseGroups);
                    setState(
                        r.releaseGroups.length
                            ? ""
                            : "No albums found. Try a different title.",
                    );
                })
                .catch(() => {
                    if (!c.signal.aborted) setState("error");
                });
        }, 240);
        return () => {
            clearTimeout(t);
            c.abort();
        };
    }, [attempt, query]);
    function move(by: number) {
        const next = pins.slice();
        next.splice(index, 1);
        next.splice(index + by, 0, pin!);
        update(next);
    }
    return (
        <Modal label="Pinned albums" close={close}>
            <div className={css.picker}>
                <h2>{pin ? "Edit pinned album" : "Pin an album"}</h2>
                {pin && (
                    <>
                        <div className={css.hit}>
                            <CoverArt
                                src={pin.coverArtUrl}
                                title={pin.title}
                                seed={pin.mbid}
                                size={65}
                            />
                            <div>
                                <strong>{pin.title}</strong>
                                <small>{pin.primaryArtistCredit}</small>
                            </div>
                        </div>
                        <div className={css.row}>
                            <button
                                className={css.pill}
                                disabled={!index}
                                onClick={() => move(-1)}
                            >
                                Move left
                            </button>
                            <button
                                className={css.pill}
                                disabled={index === pins.length - 1}
                                onClick={() => move(1)}
                            >
                                Move right
                            </button>
                            <button
                                className={css.red}
                                onClick={() =>
                                    update(pins.filter((_, i) => i !== index))
                                }
                            >
                                Unpin
                            </button>
                        </div>
                    </>
                )}
                <label>
                    {pin ? "Replace with" : "Search for an album"}
                    <input
                        ref={input}
                        type="search"
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            setResults([]);
                            setState(
                                e.target.value.trim().length < 2
                                    ? ""
                                    : "Searching…",
                            );
                        }}
                        placeholder="Album title or artist"
                    />
                </label>
                {state === "error" ? (
                    <p role="alert">
                        Couldn’t search.{" "}
                        <button onClick={() => setAttempt((a) => a + 1)}>
                            Try again
                        </button>
                    </p>
                ) : (
                    <p role="status">{state}</p>
                )}
                <div className={css.results}>
                    {results.map((r) => {
                        const duplicate = pins.some((p) => p.mbid === r.mbid);
                        return (
                            <button
                                key={r.mbid}
                                className={css.hit}
                                disabled={duplicate}
                                onClick={() => {
                                    const next = pins.slice();
                                    next[index] = {
                                        ...r,
                                        primaryArtistCredit: r.artistCredit,
                                    };
                                    update(next);
                                }}
                            >
                                <CoverArt
                                    alt=""
                                    src={r.coverArtUrl}
                                    seed={r.mbid}
                                    title={r.title}
                                    size={48}
                                />
                                <div>
                                    <strong>{r.title}</strong>
                                    <small>
                                        {r.artistCredit}
                                        {r.firstReleaseDate
                                            ? " · " +
                                              r.firstReleaseDate.slice(0, 4)
                                            : ""}
                                    </small>
                                </div>
                                {duplicate && <small>Pinned</small>}
                            </button>
                        );
                    })}
                </div>
            </div>
        </Modal>
    );
}

function Profile({ me }: { me: MeResponse }) {
    const router = useRouter();
    const [saved, setSaved] = useState({
        bio: me.bio ?? "",
        location: me.location ?? "",
        pins: me.pins,
    });
    const [draft, setDraft] = useState(saved),
        [photo, setPhoto] = useState<File | null | undefined>(undefined),
        [preview, setPreview] = useState<string | null>(null);
    const [slot, setSlot] = useState<number | null>(null),
        [busy, setBusy] = useState(false),
        [notice, setNotice] = useState(""),
        [error, setError] = useState("");
    const file = useRef<HTMLInputElement>(null);
    const dirty =
        photo !== undefined ||
        draft.bio !== saved.bio ||
        draft.location !== saved.location ||
        draft.pins.length !== saved.pins.length ||
        draft.pins.some(
            (pin, i) =>
                pin.mbid !== saved.pins[i]?.mbid ||
                pin.caption !== saved.pins[i]?.caption,
        );
    useEffect(() => {
        if (!preview) return;
        return () => URL.revokeObjectURL(preview);
    }, [preview]);
    useEffect(() => {
        if (!dirty) return;
        const warn = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = true;
        };
        function leave(event: MouseEvent) {
            if (
                event.ctrlKey ||
                event.metaKey ||
                event.shiftKey ||
                event.altKey ||
                event.button !== 0
            )
                return;
            const link =
                event.target instanceof Element
                    ? event.target.closest("a")
                    : null;
            if (
                link &&
                link.target !== "_blank" &&
                link.pathname !== location.pathname &&
                !window.confirm("Discard your unsaved profile changes?")
            ) {
                event.preventDefault();
                event.stopPropagation();
            }
        }
        window.addEventListener("beforeunload", warn);
        document.addEventListener("click", leave, true);
        return () => {
            window.removeEventListener("beforeunload", warn);
            document.removeEventListener("click", leave, true);
        };
    }, [dirty]);
    function choose(f?: File | null) {
        setError("");
        setNotice("");
        if (f && f.size > 5 * 1024 * 1024) {
            setError("Choose a photo under 5 MB.");
            return;
        }
        setPhoto(f);
        setPreview(f ? URL.createObjectURL(f) : null);
    }
    function change(values: Partial<typeof draft>) {
        setNotice("");
        setError("");
        setDraft({ ...draft, ...values });
    }
    async function save() {
        if (busy || !dirty) return;
        setBusy(true);
        setError("");
        setNotice("");
        const values = {
            ...draft,
            location: draft.location.trim(),
            bio: draft.bio.trim(),
            pins: draft.pins.map((pin) => ({
                ...pin,
                caption: pin.caption?.trim() || null,
            })),
        };
        try {
            await patchMe({
                bio: values.bio || null,
                location: values.location || null,
                pinnedReleaseGroupIds: values.pins.map((p) => p.mbid),
                pinCaptions: values.pins.map((p) => p.caption ?? ""),
            });
            setSaved(values);
            setDraft(values);
        } catch {
            setError(
                "Couldn’t save your profile. Your changes are still here.",
            );
            setBusy(false);
            return;
        }
        try {
            if (photo) await uploadAvatar(photo);
            else if (photo === null) await deleteAvatar();
            choose();
            setNotice("Profile saved");
        } catch {
            setError(
                "Profile details saved. The photo couldn’t be updated. Retry or choose another image.",
            );
        } finally {
            router.refresh();
            setBusy(false);
        }
    }
    return (
        <section>
            <fieldset disabled={busy} className={css.profile}>
                <div className={css.portrait}>
                    <Avatar
                        name={me.handle}
                        imageUrl={photo === undefined ? me.imageUrl : preview}
                        seed={me.id}
                        size={78}
                    />
                    <div>
                        <h2>{me.handle}</h2>
                        <div className={css.row}>
                            <button
                                className={css.pill}
                                onClick={() => file.current?.click()}
                            >
                                <Icon name="edit" size={14} />
                                {me.imageUrl || photo
                                    ? "Change photo"
                                    : "Upload photo"}
                            </button>
                            {(photo !== undefined || me.imageUrl) && (
                                <button
                                    className={css.text}
                                    onClick={() =>
                                        choose(
                                            photo !== undefined
                                                ? undefined
                                                : null,
                                        )
                                    }
                                >
                                    {photo !== undefined ? "Undo" : "Remove"}
                                </button>
                            )}
                        </div>
                        <input
                            hidden
                            ref={file}
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/avif"
                            onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) choose(f);
                                e.target.value = "";
                            }}
                        />
                    </div>
                </div>
                <div className={css.section + " " + css.pins} id="pins">
                    <h2>Pinned albums</h2>
                    <p>
                        Choose up to four albums. Select a cover to move or
                        replace it.
                    </p>
                    <p>Pins and captions · {profileAudience(me.isPrivate)}</p>
                    <div className={css.covers}>
                        {Array.from({ length: 4 }, (_, i) => {
                            const pin = draft.pins[i];
                            return (
                                <div key={pin?.mbid ?? i} className="min-w-0">
                                    <button
                                        className={css.cover}
                                        aria-label={
                                            pin
                                                ? "Edit " + pin.title
                                                : "Add album " + (i + 1)
                                        }
                                        onClick={() =>
                                            setSlot(pin ? i : draft.pins.length)
                                        }
                                    >
                                        {pin ? (
                                            <>
                                                <CoverArt
                                                    alt=""
                                                    className={css.art}
                                                    src={pin.coverArtUrl}
                                                    title={pin.title}
                                                    seed={pin.mbid}
                                                />
                                                <strong>{pin.title}</strong>
                                                <small>
                                                    {pin.primaryArtistCredit}
                                                </small>
                                            </>
                                        ) : (
                                            <span className={css.empty}>
                                                <Icon name="plus" size={24} />
                                            </span>
                                        )}
                                    </button>
                                    {pin && (
                                        <label className={css.field}>
                                            Caption{" "}
                                            <span className="text-muted">
                                                (optional)
                                            </span>
                                            <textarea
                                                aria-label={
                                                    "Caption for " + pin.title
                                                }
                                                rows={3}
                                                maxLength={160}
                                                value={pin.caption ?? ""}
                                                onChange={(e) => {
                                                    const pins =
                                                        draft.pins.slice();
                                                    pins[i] = {
                                                        ...pin,
                                                        caption:
                                                            e.target.value ||
                                                            null,
                                                    };
                                                    change({ pins });
                                                }}
                                            />
                                        </label>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
                <div className={css.section}>
                    <h2>About you</h2>
                    <label className={css.field}>
                        Bio
                        <textarea
                            rows={3}
                            value={draft.bio}
                            placeholder="What are you listening to?"
                            onChange={(e) => change({ bio: e.target.value })}
                        />
                    </label>
                    <label className={css.field}>
                        Location
                        <input
                            placeholder="City or region"
                            value={draft.location}
                            onChange={(e) =>
                                change({ location: e.target.value })
                            }
                        />
                    </label>
                </div>
            </fieldset>
            <div className={css.save} data-dirty={dirty}>
                {error ? (
                    <span role="alert">{error}</span>
                ) : (
                    <span role="status">
                        {busy ? "Saving…" : dirty ? "Unsaved changes" : notice}
                    </span>
                )}
                {dirty && (
                    <button
                        className={css.text}
                        disabled={busy}
                        onClick={() => {
                            setDraft(saved);
                            choose();
                        }}
                    >
                        Discard
                    </button>
                )}
                <button
                    className={css.primary}
                    disabled={!dirty || busy}
                    onClick={save}
                >
                    Save changes
                </button>
            </div>
            {slot !== null && (
                <Picker
                    index={slot}
                    pins={draft.pins}
                    close={() => setSlot(null)}
                    update={(pins) => {
                        change({ pins });
                        setSlot(null);
                    }}
                />
            )}
        </section>
    );
}

function Privacy({ me }: { me: MeResponse }) {
    const router = useRouter();
    const [confirm, setConfirm] = useState(false),
        [busy, setBusy] = useState(false),
        [error, setError] = useState(""),
        [list, setList] = useState<"requests" | "followers" | null>(null);
    const [privateMode, setPrivateMode] = useState(me.isPrivate),
        [count, setCount] = useState(me.requests);
    async function toggle() {
        setBusy(true);
        setError("");
        try {
            if (privateMode && !confirm) {
                const current = await request<{ count: number }>(
                    "users/me/follow-requests/count",
                );
                setCount(current.count);
                setConfirm(true);
                return;
            }
            await patchMe({ isPrivate: !privateMode });
            setPrivateMode(!privateMode);
            setCount(0);
            setConfirm(false);
            window.dispatchEvent(new Event("melolist:requests"));
            router.refresh();
        } catch {
            setError("Couldn’t update your privacy settings. Try again.");
        } finally {
            setBusy(false);
        }
    }
    return (
        <section>
            <div className={css.section}>
                <h2>Profile visibility</h2>
                <div className={css.between}>
                    <div>
                        <strong id="privacy-label">Private profile</strong>
                        <p id="privacy-note">
                            {privateMode
                                ? "Only approved followers can see your library, activity and reviews. Your profile is hidden from search. Share your profile link to receive requests."
                                : "Your profile, pinned albums, reviews and published lists are visible on the web and may appear in search engines. Members can see your library and activity. Going private keeps existing followers."}
                        </p>
                    </div>
                    <button
                        className={css.toggle}
                        aria-labelledby="privacy-label"
                        aria-describedby="privacy-note"
                        role="switch"
                        aria-checked={privateMode}
                        disabled={busy}
                        onClick={toggle}
                    >
                        <span />
                    </button>
                </div>
                <p role="status" className={css.status}>
                    {busy
                        ? "Updating…"
                        : privateMode
                          ? "Your profile is private."
                          : "Your profile is public."}
                </p>
                {me.handle && (
                    <Link
                        className={css.text}
                        prefetch={false}
                        href={
                            "/listener/" +
                            encodeURIComponent(me.handle) +
                            "?preview=1"
                        }
                    >
                        View as visitor →
                    </Link>
                )}
                {!confirm && error && <p role="alert">{error}</p>}
            </div>
            <div className={css.section}>
                <h2>Followers</h2>
                <p>
                    Review requests or remove someone’s access to your private
                    profile.
                </p>
                <div className={css.row}>
                    <button
                        className={css.pill}
                        onClick={() => setList("followers")}
                    >
                        Manage followers
                    </button>
                    {privateMode && (
                        <button
                            className={css.pill}
                            onClick={() => setList("requests")}
                        >
                            Follow requests · {me.requests}
                        </button>
                    )}
                </div>
            </div>
            {list && me.handle && (
                <Connections
                    type={list}
                    handle={me.handle}
                    close={() => {
                        setList(null);
                        router.refresh();
                    }}
                />
            )}
            {confirm && (
                <Modal
                    label="Make profile public"
                    close={() => {
                        setError("");
                        setConfirm(false);
                    }}
                    busy={busy}
                >
                    <h2>Make your profile public?</h2>
                    <p>
                        All pending follow requests will be accepted
                        automatically. You currently have{" "}
                        <strong>
                            {count} pending{" "}
                            {count === 1 ? "request" : "requests"}
                        </strong>
                        . Other members will be able to find you and see your
                        library, activity and reviews.
                    </p>
                    {error && <p role="alert">{error}</p>}
                    <div className={css.actions}>
                        <button
                            className={css.pill}
                            disabled={busy}
                            onClick={() => {
                                setError("");
                                setConfirm(false);
                            }}
                        >
                            Cancel
                        </button>
                        <button
                            className={css.primary}
                            disabled={busy}
                            onClick={toggle}
                        >
                            Make public
                        </button>
                    </div>
                </Modal>
            )}
        </section>
    );
}
function StreamingPreference() {
    const current = useStreamingService();
    const [saving, setSaving] = useState<Provider | "ask" | null>(null);
    const [error, setError] = useState(false);
    async function choose(service: Provider | "ask") {
        setSaving(service);
        setError(false);
        try {
            const result = await authClient.updateUser({
                streamingService: service,
            });
            if (result.error) setError(true);
        } catch {
            setError(true);
        } finally {
            setSaving(null);
        }
    }
    return (
        <div className={css.section}>
            <fieldset disabled={!!saving || current === undefined}>
                <legend className="text-h2 font-semibold tracking-tight">
                    Preferred streaming service
                </legend>
                <p>
                    Open artists, albums and tracks in one click. If a direct
                    link is missing, we’ll search your service instead.
                </p>
                <div className={css.services}>
                    {(
                        ["ask", ...Object.keys(names)] as ("ask" | Provider)[]
                    ).map((service) => (
                        <label key={service}>
                            <input
                                type="radio"
                                name="streaming"
                                value={service}
                                checked={
                                    service === (saving ?? current ?? "ask")
                                }
                                onChange={() => choose(service)}
                            />
                            {service !== "ask" && (
                                <svg
                                    viewBox="0 0 24 24"
                                    width="18"
                                    height="18"
                                    fill="currentColor"
                                    aria-hidden="true"
                                >
                                    <path d={marks[service]} />
                                </svg>
                            )}
                            {service === "ask"
                                ? "Ask every time"
                                : names[service]}
                        </label>
                    ))}
                </div>
                {saving && <p role="status">Saving…</p>}
                {error && (
                    <p role="alert">
                        Couldn’t save your streaming service. Try again.
                    </p>
                )}
            </fieldset>
        </div>
    );
}

function Account({ me }: { me: MeResponse }) {
    const router = useRouter();
    const [busy, setBusy] = useState(false),
        [username, setUsername] = useState(me.handle ?? ""),
        [saved, setSaved] = useState(username);
    const [deleting, setDeleting] = useState(false),
        [check, setCheck] = useState(""),
        [password, setPassword] = useState("");
    const [notice, setNotice] = useState<{
        area: string;
        message: string;
        error?: boolean;
    } | null>(null);
    const normalized = username.trim().toLowerCase();
    async function submit(
        e: React.FormEvent<HTMLFormElement>,
        area: "name" | "password" | "delete",
    ) {
        e.preventDefault();
        if (busy) return;
        const form = e.currentTarget,
            data = new FormData(form);
        setNotice(null);
        setBusy(true);
        try {
            if (area === "name") {
                const { error } = await authClient.updateUser({
                    username: normalized,
                    name: normalized,
                });
                if (error)
                    return setNotice({
                        area,
                        message:
                            error.message || "This username is unavailable.",
                        error: true,
                    });
                setUsername(normalized);
                setSaved(normalized);
                router.refresh();
            } else if (area === "password") {
                const next = String(data.get("new"));
                if (next !== data.get("confirm"))
                    return setNotice({
                        area,
                        message: "Passwords don’t match.",
                        error: true,
                    });
                const { error } = await authClient.changePassword({
                    currentPassword: String(data.get("current")),
                    newPassword: next,
                    revokeOtherSessions: true,
                });
                if (error)
                    return setNotice({
                        area,
                        message:
                            error.message || "Check your current password.",
                        error: true,
                    });
                form.reset();
            } else {
                if (!saved || check.trim().toLowerCase() !== saved) return;
                const { error } = await authClient.deleteUser({ password });
                if (error)
                    return setNotice({
                        area,
                        message:
                            "Couldn’t delete your account. Check your password.",
                        error: true,
                    });
                window.location.replace("/login");
                return;
            }
            setNotice({
                area,
                message:
                    area === "name"
                        ? "Username updated."
                        : "Password changed. Your other sessions have ended.",
            });
        } catch {
            setNotice({
                area,
                error: true,
                message: "Couldn’t complete your request. Please try again.",
            });
        } finally {
            setBusy(false);
        }
    }
    function message(area: string) {
        return notice?.area === area ? (
            <p role={notice.error ? "alert" : "status"}>{notice.message}</p>
        ) : null;
    }
    function close() {
        setPassword("");
        setCheck("");
        setDeleting(false);
        setNotice(null);
    }
    return (
        <section>
            <div className={css.section}>
                <Appearance />
            </div>
            <StreamingPreference />
            <form className={css.section} onSubmit={(e) => submit(e, "name")}>
                <h2>Account details</h2>
                <p>
                    Signed in as <strong>{me.email}</strong>
                </p>
                <label className={css.field}>
                    Username
                    <input
                        autoComplete="username"
                        required
                        pattern="[a-zA-Z0-9._]{3,30}"
                        title="Use 3–30 letters, numbers, underscores or dots."
                        value={username}
                        disabled={busy}
                        onChange={(e) => {
                            setUsername(e.target.value);
                            setNotice(null);
                        }}
                    />
                </label>
                <p>
                    Use 3–30 letters, numbers, dots or underscores. Changing
                    your username also changes your profile link.
                </p>
                {message("name")}
                <div className={css.row}>
                    <button
                        className={css.primary}
                        disabled={busy || saved === normalized}
                    >
                        Update username
                    </button>
                </div>
            </form>
            <form
                className={css.section}
                onSubmit={(e) => submit(e, "password")}
            >
                <h2>Password</h2>
                <p>
                    Use 8–128 characters. Changing your password signs you out
                    on other devices.
                </p>
                <label className={css.field}>
                    Current password
                    <input
                        type="password"
                        autoComplete="current-password"
                        name="current"
                        required
                    />
                </label>
                <div className={css.two}>
                    {["New password", "Confirm password"].map((label, i) => (
                        <label key={label} className={css.field}>
                            {label}
                            <input
                                type="password"
                                minLength={8}
                                maxLength={128}
                                autoComplete="new-password"
                                name={i ? "confirm" : "new"}
                                required
                            />
                        </label>
                    ))}
                </div>
                {message("password")}
                <div className={css.row}>
                    <button className={css.primary} disabled={busy}>
                        Change password
                    </button>
                    <Link className={css.text} href="/forgot-password">
                        Forgot password?
                    </Link>
                </div>
            </form>
            <details className={css.deletion}>
                <summary>Delete account</summary>
                <p>
                    Permanently remove your library, reviews, activity,
                    conversations and uploaded images.
                </p>
                <div className={css.row}>
                    <button
                        className={css.red}
                        disabled={!saved || busy}
                        onClick={() => setDeleting(true)}
                    >
                        Delete account…
                    </button>
                </div>
            </details>
            {deleting && (
                <Modal label="Delete account" close={close} busy={busy}>
                    <h2>Delete your account?</h2>
                    <p>
                        All your data and discussions on your posts will be
                        permanently deleted. This cannot be undone.
                    </p>
                    <form onSubmit={(e) => submit(e, "delete")}>
                        <label>
                            Type <strong>{saved}</strong> to confirm
                            <input
                                value={check}
                                autoComplete="off"
                                onChange={(e) => setCheck(e.target.value)}
                            />
                        </label>
                        <label>
                            Password
                            <input
                                value={password}
                                autoComplete="current-password"
                                type="password"
                                onChange={(e) => setPassword(e.target.value)}
                            />
                        </label>
                        {message("delete")}
                        <div className={css.actions}>
                            <button
                                type="button"
                                className={css.pill}
                                disabled={busy}
                                onClick={close}
                            >
                                Cancel
                            </button>
                            <button
                                className={css.red}
                                disabled={
                                    busy ||
                                    check.trim().toLowerCase() !== saved ||
                                    !password
                                }
                            >
                                Delete account
                            </button>
                        </div>
                    </form>
                </Modal>
            )}
        </section>
    );
}

const tabs = ["Profile", "Privacy", "Account", "Imports", "Apps"];
export default function SettingsView({ me }: { me: MeResponse }) {
    const search = useSearchParams();
    const tab = Math.max(
        0,
        tabs.findIndex((name) => name.toLowerCase() === search.get("tab")),
    );
    return (
        <main className={css.page}>
            <header>
                <div className={css.title}>
                    <h1 className="index-title">Your settings</h1>
                    {me.handle && (
                        <Link
                            className={css.pill}
                            href={"/profile/" + me.handle}
                        >
                            View profile <Icon name="external" size={15} />
                        </Link>
                    )}
                </div>

                <nav className={css.nav} aria-label="Settings">
                    {tabs.map((name, i) => (
                        <button
                            key={name}
                            aria-current={tab === i ? "page" : undefined}
                            onClick={() => {
                                if (tab !== i)
                                    window.history.pushState(
                                        null,
                                        "",
                                        "/settings?tab=" + name.toLowerCase(),
                                    );
                            }}
                        >
                            {name}
                        </button>
                    ))}
                </nav>
            </header>
            <div className={css.content}>
                <div hidden={tab !== 0}>
                    <Profile me={me} />
                </div>
                <div hidden={tab !== 1}>
                    <Privacy me={me} />
                </div>
                {tab === 2 && <Account me={me} />}
                {tab === 4 && <Apps />}
                {tab === 3 && <Imports draftId={search.get("draft")} />}
            </div>
        </main>
    );
}
