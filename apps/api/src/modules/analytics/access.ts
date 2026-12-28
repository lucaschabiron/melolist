import { createHash, randomBytes } from "node:crypto";
import { adminAccess, and, db, eq, preview, sql } from "@melolist/db";
import { TOTP } from "otpauth";
import { z } from "zod";

type Member = { id: string; emailVerified: boolean };
const duration = 15 * 60;
const action = z.union([
    z.object({ code: z.string().regex(/^[0-9]{6}$/) }).strict(),
    z.object({ lock: z.literal(true) }).strict(),
]);

function config() {
    const owner = process.env.ADMIN_USER_ID?.trim();
    const secret = process.env.ADMIN_TOTP_SECRET?.trim();
    const app = process.env.APP_URL;
    if (
        preview ||
        !owner ||
        !secret ||
        !/^[A-Z2-7]{32}$/.test(secret) ||
        !app ||
        !URL.canParse(app)
    )
        return;
    const url = new URL(app);
    const secure = url.protocol === "https:";
    if (
        !secure &&
        !(
            url.protocol === "http:" &&
            ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
        )
    )
        return;
    return {
        owner,
        secret,
        origin: url.origin,
        secure,
        name: secure ? "__Secure-ml-admin" : "ml-admin",
    };
}
type Config = NonNullable<ReturnType<typeof config>>;

export const adminConfigured = () => !!config();
export function adminFor(user: Member) {
    const settings = config();
    if (settings && user.emailVerified && settings.owner === user.id)
        return settings;
}

// Only the digest is stored. Changing the TOTP key or the login session
// invalidates the grant even if the browser still holds the old cookie.
function digest(settings: Config, sessionId: string, value: string) {
    return createHash("sha256")
        .update(JSON.stringify([settings.secret, sessionId, value]))
        .digest("hex");
}

function grant(settings: Config, sessionId: string, headers: Headers) {
    const token = new Bun.CookieMap(headers.get("cookie") ?? "").get(
        settings.name,
    );
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return;
    return and(
        eq(adminAccess.userId, settings.owner),
        eq(adminAccess.tokenHash, digest(settings, sessionId, token)),
    );
}

export async function adminExpiry(
    settings: Config,
    sessionId: string,
    headers: Headers,
) {
    const match = grant(settings, sessionId, headers);
    if (!match) return;
    const [row] = await db
        .select({ until: adminAccess.expiresAt })
        .from(adminAccess)
        .where(and(match, sql`${adminAccess.expiresAt} > now()`));
    return row?.until;
}

function cookie(settings: Config, token = "") {
    return `${settings.name}=${token}; Path=/admin; Max-Age=${token ? duration : 0}; HttpOnly; SameSite=Strict${settings.secure ? "; Secure" : ""}`;
}

export async function changeAccess(
    settings: Config,
    sessionId: string,
    headers: Headers,
    body: unknown,
) {
    if (headers.get("origin") !== settings.origin)
        return { status: 403 } as const;
    if (headers.get("content-type")?.split(";")[0] !== "application/json")
        return { status: 415 } as const;
    const parsed = action.safeParse(body);
    if (!parsed.success) return { status: 400 } as const;
    if ("lock" in parsed.data) {
        const match = grant(settings, sessionId, headers);
        if (match)
            await db
                .update(adminAccess)
                .set({ tokenHash: null, expiresAt: null })
                .where(match);
        return { status: 204, cookie: cookie(settings) } as const;
    }

    const { code } = parsed.data;
    const userId = settings.owner;
    return db.transaction(async (tx) => {
        await tx.insert(adminAccess).values({ userId }).onConflictDoNothing();
        const owner = eq(adminAccess.userId, userId);
        // Serialize attempts across sessions, including two submissions of the same code.
        const [row] = await tx
            .select()
            .from(adminAccess)
            .where(owner)
            .for("update");
        if (!row) throw new Error("Missing admin access state");
        const timestamp = Date.now();
        const failures =
            row.resetAt && row.resetAt.getTime() > timestamp ? row.failures : 0;
        if (failures >= 5) return { status: 429 } as const;

        const otp = new TOTP({ secret: settings.secret });
        const delta = otp.validate({
            token: code,
            timestamp,
            window: 1,
            afterCounter: row.lastCounter,
        });
        if (delta === null) {
            await tx
                .update(adminAccess)
                .set({
                    failures: failures + 1,
                    resetAt: new Date(timestamp + 10 * 60_000),
                })
                .where(owner);
            return { status: 403 } as const;
        }
        const token = randomBytes(32).toString("hex");
        await tx
            .update(adminAccess)
            .set({
                lastCounter: otp.counter({ timestamp }) + delta,
                failures: 0,
                resetAt: null,
                tokenHash: digest(settings, sessionId, token),
                expiresAt: new Date(timestamp + duration * 1000),
            })
            .where(owner);
        return { status: 204, cookie: cookie(settings, token) } as const;
    });
}
