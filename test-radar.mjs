import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

function countTests(directory) {
  let count = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name !== 'node_modules') {
      count += countTests(join(directory, entry.name));
    } else if (entry.isFile() && /\.(test|pw)\.ts$/.test(entry.name)) {
      count++;
    }
  }
  return count;
}

let total = 0;
for (const workspace of ['apps', 'packages']) {
  const directory = join(root, workspace);
  for (const module of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!module.isDirectory() || module.name === 'node_modules') continue;
    const count = countTests(join(directory, module.name));
    console.log(`${workspace}/${module.name}: ${count}`);
    total += count;
  }
}
console.log(`Total: ${total}`);
