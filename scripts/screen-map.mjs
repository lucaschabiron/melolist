import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../apps/web/app/', import.meta.url));
const root = fileURLToPath(new URL('../', import.meta.url));
const rows = [];

function walk(directory, segments = [], inherited = {}) {
    const entries = readdirSync(directory, { withFileTypes: true });
    const component = (name) => {
        const file = entries.find((entry) => entry.isFile() && entry.name === `${name}.tsx`);
        return file ? relative(root, join(directory, file.name)) : inherited[name];
    };
    const loading = component('loading');
    const error = component('error');
    if (entries.some((entry) => entry.isFile() && entry.name === 'page.tsx')) {
        rows.push({
            route: `/${segments.join('/')}`,
            page: relative(root, join(directory, 'page.tsx')),
            loading: loading ?? '—',
            error: error ?? '—',
        });
    }
    for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('_') || entry.name.startsWith('.')) continue;
        const name = entry.name;
        const invisible = /^\([^()]+\)$/.test(name) || name.startsWith('@');
        walk(join(directory, name), invisible ? segments : [...segments, name.replace(/^%5[fF]/, '_')], { loading, error });
    }
}

walk(app);
rows.sort((a, b) => a.route.localeCompare(b.route) || a.page.localeCompare(b.page));
console.table(rows);
console.log(`${rows.length} écrans | ${rows.filter((row) => row.loading === '—').length} sans loading.tsx | ${rows.filter((row) => row.error === '—').length} sans error.tsx`);
