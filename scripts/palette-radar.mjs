import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const cssRoot = join(root, 'apps/web/app');
const tokens = join(cssRoot, 'design-tokens.css');

async function cssFiles(directory) {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) files.push(...await cssFiles(path));
        else if (entry.isFile() && entry.name.endsWith('.css')) files.push(path);
    }
    return files.sort();
}

export function findColors(css) {
    // Mask comments, strings and URLs without changing line numbers.
    const source = css.replace(/\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\burl\([^)]*\)/gi,
        match => match.replace(/[^\r\n]/g, ' '));
    const colors = [];
    // Match declaration values, including multiline gradients and custom properties.
    for (const declaration of source.matchAll(/(?:^|[;{}])\s*(?:--)?[\w-]+\s*:\s*([^;{}]*)(?=[;}]|$)/g)) {
        const value = declaration[1];
        const offset = declaration.index + declaration[0].length - value.length;
        for (const match of value.matchAll(/#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?![\w-])/gi)) {
            const line = source.slice(0, offset + match.index).split(/\r\n|\r|\n/).length;
            colors.push({ color: match[0], line });
        }
    }
    return colors;
}

async function main() {
    const groups = { 'Hors design-tokens.css': [], 'Dans design-tokens.css': [] };
    const files = await cssFiles(cssRoot);
    for (const file of files) {
        const group = file === tokens ? groups['Dans design-tokens.css'] : groups['Hors design-tokens.css'];
        for (const { color, line } of findColors(await readFile(file, 'utf8'))) {
            group.push(`${relative(root, file)}:${line}  ${color}`);
        }
    }
    console.log(`Palette Radar — ${files.length} feuilles CSS`);
    for (const [label, rows] of Object.entries(groups)) {
        console.log(`\n${label} (${rows.length} occurrences)`);
        for (const row of rows) console.log(row);
    }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
