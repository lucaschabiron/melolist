import { createHmac } from "node:crypto";
import { demoPlugin } from "./demo";
import { accountEmail } from "./account-email";
import { z } from "zod";
import { betterAuth } from "better-auth";
import {
    createAuthMiddleware,
    createEmailVerificationToken,
} from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { username } from "better-auth/plugins";
import { db, preview, userProfileTable } from "@melolist/db";
import { deleteObject, keyFromPublicUrl } from "@melolist/storage";

const UNVERIFIED_ACCOUNT_TTL_MS = 1000 * 60 * 60 * 24 * 7;
const normalizeUsername = (value: string) => value.toLowerCase();
const usernamePlugin = username({ usernameNormalization: normalizeUsername });
const cookieDomain = preview ? undefined : process.env.COOKIE_DOMAIN?.trim();
const normalizedCookieDomain = cookieDomain?.replace(/^\./, "").toLowerCase();
const invalidCookieDomain =
    normalizedCookieDomain === "railway.app" ||
    normalizedCookieDomain === "up.railway.app";
const appEnv = (process.env.APP_ENV ?? process.env.NODE_ENV ?? "development")
    .trim()
    .toLowerCase();
// Retain secure cookies for HTTPS deployments even if APP_ENV is unset.
const secureCookies =
    appEnv !== "development" ||
    /^https:/i.test(process.env.BETTER_AUTH_URL ?? "") ||
    /^https:/i.test(process.env.APP_URL ?? "") ||
    !!process.env.RAILWAY_ENVIRONMENT_ID;

if (invalidCookieDomain) {
    console.warn(
        "[auth] Ignoring shared Railway cookie domain. Use a parent domain you control.",
    );
} else if (
    !cookieDomain &&
    process.env.APP_URL &&
    process.env.BETTER_AUTH_URL &&
    URL.canParse(process.env.APP_URL) &&
    URL.canParse(process.env.BETTER_AUTH_URL) &&
    new URL(process.env.APP_URL).hostname !==
        new URL(process.env.BETTER_AUTH_URL).hostname
) {
    console.warn(
        "[auth] APP_URL and BETTER_AUTH_URL use different hosts without a shared COOKIE_DOMAIN.",
    );
}

type ExistingUser = {
    id: string;
    email: string;
    name: string;
    image?: string | null;
    emailVerified: boolean;
    createdAt: Date;
    updatedAt: Date;
    username?: string | null;
    displayUsername?: string | null;
};

async function sendEmail(
    to: string,
    subject: string,
    html: string,
    sandbox = false,
) {
    if (preview) return;
    const key = process.env.MAILJET_API_KEY;
    const secret = process.env.MAILJET_SECRET_KEY;
    if (!key || !secret) {
        throw new Error("Verification email delivery is not configured.");
    }
    const res = await fetch("https://api.mailjet.com/v3.1/send", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Basic ${btoa(`${key}:${secret}`)}`,
        },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
            SandboxMode: sandbox,
            Messages: [
                {
                    From: { Email: "noreply@melolist.com", Name: "MeloList" },
                    To: [{ Email: to }],
                    Subject: subject,
                    HTMLPart: html,
                    TrackClicks: "disabled",
                    TrackOpens: "disabled",
                },
            ],
        }),
    });
    const result = (await res.json().catch(() => null)) as {
        Messages?: Array<{ Status: string }>;
    } | null;
    if (!res.ok || result?.Messages?.[0]?.Status !== "success") {
        throw new Error(
            `Verification email delivery failed with status ${res.status}.`,
        );
    }
}

// Mailjet validates credentials and message format without delivering mail.
if (!preview && process.env.CHECK_MAILJET_ON_START === "true") {
    void sendEmail(
        "verification-test@example.com",
        "Verify your MeloList account",
        "<p>Verify your email address.</p>",
        true,
    )
        .then(() => console.info("[mail] Mailjet sandbox passed"))
        .catch((err) => console.error("[mail] sandbox failed", err.message));
}

function isExpiredUnverifiedUser(user: ExistingUser) {
    return (
        !user.emailVerified &&
        Date.now() - new Date(user.createdAt).getTime() >=
            UNVERIFIED_ACCOUNT_TTL_MS
    );
}

function buildSyntheticPendingUser(body: {
    email: string;
    name: string;
    image?: string;
    username?: string;
    displayUsername?: string;
}) {
    const now = new Date();

    return {
        id: "pending-signup",
        email: body.email.toLowerCase(),
        name: body.name,
        image: body.image ?? null,
        emailVerified: false,
        createdAt: now,
        updatedAt: now,
        ...(typeof body.username === "string"
            ? { username: normalizeUsername(body.username) }
            : {}),
        ...(typeof body.displayUsername === "string"
            ? { displayUsername: body.displayUsername }
            : {}),
    };
}

async function resendVerificationEmail(
    ctx: Parameters<Parameters<typeof createAuthMiddleware>[0]>[0],
    user: ExistingUser,
) {
    const sendVerification =
        ctx.context.options.emailVerification?.sendVerificationEmail;

    if (!sendVerification) {
        return;
    }

    const token = await createEmailVerificationToken(
        ctx.context.secret,
        user.email,
        undefined,
        ctx.context.options.emailVerification?.expiresIn,
    );
    const callbackURL =
        typeof ctx.body.callbackURL === "string"
            ? encodeURIComponent(ctx.body.callbackURL)
            : encodeURIComponent("/");
    const url = `${ctx.context.baseURL}/verify-email?token=${token}&callbackURL=${callbackURL}`;

    await ctx.context.runInBackgroundOrAwait(
        sendVerification(
            {
                user,
                url,
                token,
            },
            ctx.request,
        ),
    );
}

export const auth = betterAuth({
    ...(preview
        ? {
              baseURL: preview,
              secret: createHmac("sha256", process.env.BETTER_AUTH_SECRET!)
                  .update("demo:" + process.env.RAILWAY_ENVIRONMENT_ID)
                  .digest("hex"),
              session: { expiresIn: 86400, disableSessionRefresh: true },
              disabledPaths: [
                  "/sign-in/username",
                  "/sign-in/email",
                  "/sign-up/email",
                  "/request-password-reset",
                  "/reset-password",
                  "/send-verification-email",
                  "/change-email",
                  "/set-password",
                  "/change-password",
              ],
              rateLimit: {
                  enabled: true,
                  customRules: { "/demo": { window: 60, max: 5 } },
              },
          }
        : {}),
    database: drizzleAdapter(db, { provider: "pg" }),
    emailAndPassword: {
        enabled: !preview,
        requireEmailVerification: true,
        resetPasswordTokenExpiresIn: 30 * 60,
        revokeSessionsOnPasswordReset: true,
        sendResetPassword: async ({ user, token }) => {
            // Keep the secret out of HTTP request URLs and referrer headers.
            const link = new URL(
                "/reset-password",
                process.env.APP_URL ?? "http://localhost:3001",
            );
            link.hash = new URLSearchParams({ token }).toString();
            // The request response must not disclose whether an address exists.
            void sendEmail(
                user.email,
                "Reset your MeloList password",
                accountEmail("reset", link.href),
            ).catch(() =>
                console.error(
                    "[mail] Password reset email could not be delivered",
                ),
            );
        },
    },
    emailVerification: {
        sendOnSignUp: true,
        autoSignInAfterVerification: true,
        sendVerificationEmail: async ({ user, url }) => {
            await sendEmail(
                user.email,
                "Verify your MeloList account",
                accountEmail("verify", url),
            );
        },
    },
    plugins: [usernamePlugin, ...(preview ? [demoPlugin] : [])],
    trustedOrigins: [preview ?? process.env.APP_URL ?? "http://localhost:3001"],
    advanced:
        cookieDomain && !invalidCookieDomain
            ? {
                  crossSubDomainCookies: {
                      enabled: true,
                      domain: cookieDomain,
                  },
                  defaultCookieAttributes: {
                      sameSite: "lax",
                      secure: secureCookies,
                  },
              }
            : undefined,
    user: {
        additionalFields: {
            streamingService: {
                type: "string",
                required: false,
                defaultValue: "ask",
                validator: {
                    input: z.enum([
                        "ask",
                        "apple",
                        "spotify",
                        "deezer",
                        "youtube",
                        "tidal",
                    ]),
                },
            },
        },
        deleteUser: {
            enabled: true,
            beforeDelete: async (user) => {
                const key = keyFromPublicUrl(user.image ?? null);
                if (key) {
                    try {
                        await deleteObject(key);
                    } catch {
                        // best-effort — don't block deletion on storage errors
                    }
                }
            },
        },
    },
    databaseHooks: {
        user: {
            create: {
                after: async (user) => {
                    await db
                        .insert(userProfileTable)
                        .values({ userId: user.id });
                },
            },
        },
    },
    hooks: {
        before: createAuthMiddleware(async (ctx) => {
            if (
                process.env.AUTH_DEBUG === "true" &&
                (ctx.path === "/sign-in/email" || ctx.path === "/get-session")
            ) {
                const headers = ctx.request?.headers;
                console.info("[auth-debug] incoming-auth-request", {
                    path: ctx.path,
                    method: ctx.request?.method,
                    origin: headers?.get("origin"),
                    host: headers?.get("host"),
                    hasCookieHeader: headers?.has("cookie") ?? false,
                    sessionCookiePresent:
                        headers
                            ?.get("cookie")
                            ?.includes("better-auth.session_token") ?? false,
                    cookieDomain: cookieDomain ?? null,
                    appEnv,
                    secureCookies,
                });
            }
            if (
                ctx.path === "/update-user" &&
                typeof ctx.body.username === "string"
            ) {
                const normalizedUsername = normalizeUsername(ctx.body.username);
                ctx.body.name = normalizedUsername;
                ctx.body.displayUsername = normalizedUsername;
            }

            if (ctx.path !== "/sign-up/email") {
                return;
            }

            const normalizedEmail =
                typeof ctx.body.email === "string"
                    ? ctx.body.email.toLowerCase()
                    : null;

            if (normalizedEmail) {
                const existingEmailUser =
                    await ctx.context.internalAdapter.findUserByEmail(
                        normalizedEmail,
                    );

                if (existingEmailUser) {
                    if (isExpiredUnverifiedUser(existingEmailUser.user)) {
                        await ctx.context.internalAdapter.deleteUser(
                            existingEmailUser.user.id,
                        );
                    } else {
                        if (!existingEmailUser.user.emailVerified) {
                            await resendVerificationEmail(
                                ctx,
                                existingEmailUser.user,
                            );
                        }

                        return ctx.json({
                            token: null,
                            user: buildSyntheticPendingUser({
                                email: normalizedEmail,
                                name:
                                    typeof ctx.body.name === "string"
                                        ? ctx.body.name
                                        : "",
                                image:
                                    typeof ctx.body.image === "string"
                                        ? ctx.body.image
                                        : undefined,
                                username:
                                    typeof ctx.body.username === "string"
                                        ? ctx.body.username
                                        : undefined,
                                displayUsername:
                                    typeof ctx.body.displayUsername === "string"
                                        ? ctx.body.displayUsername
                                        : undefined,
                            }),
                        });
                    }
                }
            }

            if (typeof ctx.body.username === "string") {
                const existingUsernameUser = (await ctx.context.adapter.findOne(
                    {
                        model: "user",
                        where: [
                            {
                                field: "username",
                                value: normalizeUsername(ctx.body.username),
                            },
                        ],
                    },
                )) as ExistingUser | null;

                if (
                    existingUsernameUser &&
                    isExpiredUnverifiedUser(existingUsernameUser)
                ) {
                    await ctx.context.internalAdapter.deleteUser(
                        existingUsernameUser.id,
                    );
                }
            }
        }),
    },
});
