import { readdirSync, readFileSync, lstatSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const ignored = new Set(['node_modules', 'dist', 'build', 'coverage']);

function* markdownFiles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.') || ignored.has(entry.name)) continue;
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* markdownFiles(filename);
    else if (entry.isFile() && /\.md$/i.test(entry.name)) yield filename;
  }
}

// Check each component without following symbolic links outside the repository.
function targetExists(filename) {
  const relative = path.relative(root, filename);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return false;
  let current = root;
  for (const component of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, component);
    try {
      if (lstatSync(current).isSymbolicLink()) return false;
    } catch (error) {
      if (['ENOENT', 'ENOTDIR'].includes(error.code)) return false;
      throw error;
    }
  }
  return true;
}

let files = 0;
let links = 0;
let broken = 0;
for (const filename of markdownFiles(root)) {
  files++;
  let fence;
  const lines = readFileSync(filename, 'utf8').split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = undefined;
      continue;
    }
    if (fence) continue;
    const content = line.replace(/(`+)(.*?)\1/g, ' ');
    const destinations = content.matchAll(/\[[^\]]*\]\(\s*(?:<([^>]+)>|((?:[^\s()]+|\([^()]*\))+))(?:\s+[^)]*)?\)|^ {0,3}\[[^\]]+\]:\s*(?:<([^>]+)>|(\S+))/g);
    for (const match of destinations) {
      const destination = match.slice(1).find(value => value !== undefined);
      if (/^(?:[a-z][a-z\d+.-]*:|\/|#|\?)/i.test(destination)) continue;
      links++;
      let exists = false;
      try {
        const localPath = decodeURIComponent(destination.split(/[?#]/)[0]);
        exists = targetExists(path.resolve(path.dirname(filename), localPath));
      } catch (error) {
        if (!(error instanceof URIError)) throw error;
      }
      if (!exists) {
        broken++;
        console.log(`${path.relative(root, filename)}:${index + 1}: ${destination}`);
      }
    }
  }
}
console.log(`${files} Markdown files, ${links} local paths checked, ${broken} broken.`);
process.exitCode = broken ? 1 : 0;
