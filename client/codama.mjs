// Generates the TypeScript client (for @solana/kit) from the Anchor IDL.
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFromRoot } from 'codama';
import { rootNodeFromAnchor } from '@codama/nodes-from-anchor';
import { renderVisitor } from '@codama/renderers-js';

const idl = JSON.parse(readFileSync(new URL('../idl/constella.json', import.meta.url), 'utf8'));
const codama = createFromRoot(rootNodeFromAnchor(idl));
await codama.accept(renderVisitor(new URL('./gen', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')));
import { rmSync } from 'node:fs';
rmSync(new URL('./gen/package.json', import.meta.url), { force: true });
// Node's native TypeScript loader requires explicit relative file extensions.
const generated = fileURLToPath(new URL('./gen/src/generated', import.meta.url));
for (const entry of readdirSync(generated,{recursive:true,withFileTypes:true})) {
  if (!entry.isFile() || !entry.name.endsWith('.ts')) continue;
  const file = join(entry.parentPath,entry.name);
  const code = readFileSync(file,'utf8').replace(/(from\s+["'])(\.[^"']+)(["'])/g, (all,start,spec,end) => {
    const suffix = existsSync(join(dirname(file),spec+'.ts')) ? '.ts' : '/index.ts';
    return start+spec+suffix+end;
  });
  writeFileSync(file,code);
}
console.log('client generated');
