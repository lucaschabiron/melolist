import { createHash, randomBytes } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
    albumImport,
    importToken,
    db,
    sql,
    eq,
    and,
    type ImportedAlbum,
} from "@melolist/db";
import { z } from "zod";

const digest = (token: string) =>
    createHash("sha256").update(token).digest("hex");
export async function issueToken(userId: string) {
    const token = "mli_" + randomBytes(32).toString("base64url");
    const key = {
        digest: digest(token),
        expiresAt: new Date(Date.now() + 30 * 86400000),
    };
    await db
        .insert(importToken)
        .values({ userId, ...key })
        .onConflictDoUpdate({ target: importToken.userId, set: key });
    return { token, expiresAt: key.expiresAt };
}

const label = (max: number) =>
    z
        .string()
        .trim()
        .min(1)
        .max(max)
        .refine(
            (value) => !/\p{Cc}/u.test(value),
            "Control characters are not allowed",
        );
export const input = z.strictObject({
    source: label(100).describe(
        "Short source or list name, without private URLs or credentials",
    ),
    scale: z
        .number()
        .positive()
        .max(100)
        .describe(
            "Maximum of the source rating scale starting at zero, e.g. 5, 10, 20 or 100. Use 10 for unrated lists.",
        ),
    unrated: z
        .enum(["wanted", "heard"])
        .default("wanted")
        .describe(
            "Destination for albums without a rating. Only use heard if the user listened to them.",
        ),
    albums: z
        .array(
            z.strictObject({
                artist: label(300),
                title: label(400),
                year: z
                    .number()
                    .int()
                    .min(1000)
                    .max(9999)
                    .optional()
                    .describe("Original release year, if known"),
                rating: z
                    .number()
                    .min(0)
                    .max(100)
                    .nullish()
                    .describe(
                        "Source score. Use null or omit if unrated. Zero is a real score.",
                    ),
            }),
        )
        .min(1)
        .max(200),
});
export function convert(data: z.infer<typeof input>): ImportedAlbum[] {
    return data.albums.map(({ artist, title, year, rating }) => {
        if (rating != null && rating > data.scale)
            throw new RangeError("Rating above scale");
        return {
            artist,
            title,
            year,
            rating:
                rating == null
                    ? null
                    : Math.round((rating / data.scale + Number.EPSILON) * 100),
            heard: rating != null || data.unrated === "heard",
        };
    });
}
export async function purgeExpired() {
    await db.delete(albumImport).where(sql`${albumImport.expiresAt} <= now()`);
}
const result = (data: Record<string, unknown>) => ({
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
    structuredContent: data,
});
const failure = (text: string) => ({
    content: [{ type: "text" as const, text }],
    isError: true,
});

function serverFor(userId: string, hash: string) {
    const server = new McpServer({
        name: "melolist-imports",
        version: "1.0.0",
    });
    server.registerTool(
        "prepare_album_import",
        {
            description:
                "Prepare a private MeloList draft for up to 200 albums. Split larger lists into named batches. Never invent missing ratings. Ask for the scale if unclear. Give the user the reviewUrl to confirm in MeloList. This does not change the library.",
            inputSchema: input,
            annotations: { destructiveHint: false, openWorldHint: false },
        },
        async (data) => {
            let rows: ImportedAlbum[];
            try {
                rows = convert(data);
            } catch {
                return failure(
                    "A rating exceeds the specified scale. Check the source scale.",
                );
            }
            try {
                const id = await db.transaction(async (tx) => {
                    const [key] = await tx
                        .select()
                        .from(importToken)
                        .where(
                            and(
                                eq(importToken.digest, hash),
                                sql`${importToken.expiresAt} > now()`,
                            ),
                        )
                        .for("update");
                    if (!key) return null;
                    const pending = await tx
                        .select({ id: albumImport.id })
                        .from(albumImport)
                        .where(
                            and(
                                eq(albumImport.userId, userId),
                                sql`imported IS NULL AND expires_at>now()`,
                            ),
                        )
                        .limit(20);
                    if (pending.length >= 20) return null;
                    const [draft] = await tx
                        .insert(albumImport)
                        .values({
                            userId,
                            source: data.source,
                            rows,
                            count: rows.length,
                            expiresAt: new Date(Date.now() + 7 * 86400000),
                        })
                        .returning({ id: albumImport.id });
                    return draft!.id;
                });
                if (!id)
                    return failure(
                        "Check the import token or review existing drafts first. Limit of 20 pending drafts.",
                    );
                const url = new URL(
                    "/settings?tab=imports",
                    process.env.APP_URL,
                );
                url.searchParams.set("draft", id);
                return result({
                    id,
                    status: "awaiting_review",
                    count: rows.length,
                    reviewUrl: url.href,
                });
            } catch {
                return failure(
                    "Could not save this import. Check Settings → Imports before retrying.",
                );
            }
        },
    );
    server.registerTool(
        "album_import_status",
        {
            description:
                "Check the status of an import by its draft ID. No library or individual ratings are returned.",
            inputSchema: { id: z.string().uuid() },
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async ({ id }) => {
            const [row] = await db
                .select({
                    imported: albumImport.imported,
                    count: albumImport.count,
                })
                .from(albumImport)
                .where(
                    and(
                        eq(albumImport.userId, userId),
                        eq(albumImport.id, id),
                        sql`expires_at>now()`,
                    ),
                );
            return row
                ? result({
                      ...row,
                      status:
                          row.imported === null
                              ? "awaiting_review"
                              : "imported",
                  })
                : failure("Draft unavailable or expired.");
        },
    );
    return server;
}

// Stateless Streamable HTTP. Never accept browser sessions as MCP credentials.
export async function handleMcp(request: Request) {
    const origin = request.headers.get("origin");
    if (
        origin &&
        origin !== process.env.APP_URL &&
        origin !== new URL(request.url).origin
    )
        return new Response(null, { status: 403 });
    const token = /^Bearer (mli_[\w-]{43})$/i.exec(
        request.headers.get("authorization") ?? "",
    )?.[1];
    const hash = digest(token ?? "");
    const [key] = token
        ? await db
              .select()
              .from(importToken)
              .where(and(eq(importToken.digest, hash), sql`expires_at > now()`))
        : [];
    if (!key)
        return new Response(null, {
            status: 401,
            headers: { "WWW-Authenticate": 'Bearer realm="MeloList imports"' },
        });
    const server = serverFor(key.userId, hash);
    const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
        maxRequestBodySize: 768 * 1024,
    });
    await server.connect(transport);
    try {
        return await transport.handleRequest(request);
    } finally {
        await server.close();
    }
}
