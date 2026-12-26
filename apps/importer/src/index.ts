import { createReadStream } from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Client } from "pg";
import { from as copyFrom } from "pg-copy-streams";
import { tables } from "./staging";

export const sample = join(import.meta.dir, "../sample");

export function localDatabase(url: string | undefined) {
    if (
        !url ||
        !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname) ||
        new URL(url).search
    ) {
        throw new Error(
            "Provide a local PostgreSQL URL without query parameters.",
        );
    }
    return url;
}

export async function importCatalog(
    client: Client,
    directory: string,
    exportId: string,
) {
    const {
        rows: [run],
    } = await client.query(
        "INSERT INTO catalog_import (export_id, status) VALUES ($1, 'running') RETURNING id",
        [exportId],
    );
    try {
        await client.query("BEGIN");
        await client.query(
            "SELECT pg_advisory_xact_lock(hashtext('melolist.catalog_import'))",
        );
        const counts: Record<string, number> = {};
        for (const [table, columns] of Object.entries(tables)) {
            await client.query(
                `CREATE TEMP TABLE mb_${table} (${columns}) ON COMMIT DROP`,
            );
            const stream = client.query(
                copyFrom(`COPY mb_${table} FROM STDIN`),
            );
            await pipeline(createReadStream(join(directory, table)), stream);
            counts[table] = stream.rowCount;
        }
        for (const file of ["shared-credits", "pressings", "duplicates"]) {
            await client.query(
                await Bun.file(
                    join(import.meta.dir, "../hybrid", file + ".sql"),
                ).text(),
            );
        }
        const sql = await Bun.file(
            join(import.meta.dir, "transform.sql"),
        ).text();
        await client.query(sql);
        await client.query(
            "UPDATE catalog_import SET status='completed', finished_at=clock_timestamp(), row_counts=$2 WHERE id=$1",
            [run.id, counts],
        );
        await client.query("COMMIT");
        return counts;
    } catch (error) {
        await client.query("ROLLBACK");
        await client.query(
            "UPDATE catalog_import SET status='failed', finished_at=clock_timestamp() WHERE id=$1",
            [run.id],
        );
        throw error;
    }
}

if (import.meta.main) {
    const [option, path, exportId, ...rest] = Bun.argv.slice(2);
    const useSample = option === "--sample" && path === undefined;
    if (
        !useSample &&
        !(option === "--directory" && path && exportId && !rest.length)
    ) {
        throw new Error(
            "Usage: bun run import --sample | --directory <mbdump> <export-id>",
        );
    }
    const client = new Client({
        connectionString: localDatabase(process.env.DATABASE_URL),
    });
    await client.connect();
    try {
        const counts = await importCatalog(
            client,
            useSample ? sample : path,
            useSample ? "sample" : exportId,
        );
        console.log("Imported source rows", counts);
    } finally {
        await client.end();
    }
}
