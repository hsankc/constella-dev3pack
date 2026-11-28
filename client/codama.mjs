// Generates the TypeScript client (for @solana/kit) from the Anchor IDL.
import { readFileSync } from 'node:fs';
import { createFromRoot } from 'codama';
import { rootNodeFromAnchor } from '@codama/nodes-from-anchor';
import { renderVisitor } from '@codama/renderers-js';

const idl = JSON.parse(readFileSync(new URL('../idl/constella.json', import.meta.url), 'utf8'));
const codama = createFromRoot(rootNodeFromAnchor(idl));
await codama.accept(renderVisitor(new URL('./gen', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')));
import { rmSync } from 'node:fs';
rmSync(new URL('./gen/package.json', import.meta.url), { force: true });
console.log('client generated');
