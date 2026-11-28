// Throttled program upload for rate-limited public RPCs.
// The Solana CLI sends buffer writes either over QUIC (blocked on some
// networks) or all at once over RPC (HTTP 429 on the public devnet RPC).
// This sends Loader-v3 `Write` instructions one by one at a steady pace,
// then re-reads the buffer and resends only the chunks that did not land.
// After it reports COMPLETE, finish with:
//   solana program deploy --buffer keys/deploy-buffer.json --program-id keys/constella-keypair.json --url devnet --use-rpc
//
// Invoked by npm run devnet:deploy after the balance and identity checks.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  AccountRole,
  address,
  appendTransactionMessageInstruction,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
} from '@solana/kit';
import { getCreateAccountInstruction } from '@solana-program/system';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
const ROOT = new URL('../', import.meta.url);
const keypairPath = () => join(homedir(), '.config','solana','id.json');

const LOADER = address('BPFLoaderUpgradeab1e11111111111111111111111');
const HEADER = 37; // UpgradeableLoaderState::Buffer: u32 tag + Option<Pubkey>
const CHUNK = 900;
const PER_SEC = 3;
const rpc = createSolanaRpc(process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com');

if (await rpc.getGenesisHash().send() !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("Expected devnet");
const payer = await createKeyPairSignerFromBytes(new Uint8Array(JSON.parse(readFileSync(keypairPath(), 'utf8'))));
const bufferFile = new URL('keys/deploy-buffer.json', ROOT);
async function freshKeypairFile() {
  const kp = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey));
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  writeFileSync(bufferFile, JSON.stringify([...pkcs8.slice(-32), ...raw]));
}
if (!existsSync(bufferFile)) await freshKeypairFile();
const bufferKey = await createKeyPairSignerFromBytes(
  new Uint8Array(JSON.parse(readFileSync(new URL('keys/deploy-buffer.json', ROOT), 'utf8'))),
);
const program = new Uint8Array(readFileSync(new URL('target/deploy/constella.so', ROOT)));
const chunks = Math.ceil(program.length / CHUNK);

function writeData(offset: number, bytes: Uint8Array) {
  const data = new Uint8Array(4 + 4 + 8 + bytes.length);
  const view = new DataView(data.buffer);
  view.setUint32(0, 1, true); // Write
  view.setUint32(4, offset, true);
  view.setBigUint64(8, BigInt(bytes.length), true);
  data.set(bytes, 16);
  return data;
}

async function retry<T>(fn: () => Promise<T>, label: string): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const message = (err as Error).message;
      if (attempt >= 8) throw err;
      const wait = message.includes('429') ? 10_000 * attempt : 2_000 * attempt;
      console.log(`${label}: ${message.slice(0, 80)} — retrying in ${wait / 1000}s`);
      await sleep(wait);
    }
  }
}

/** Indexes of chunks whose on-chain bytes differ from the local program. */
async function missingChunks(): Promise<number[]> {
  const info = await retry(
    () => rpc.getAccountInfo(bufferKey.address, { encoding: 'base64', commitment: 'confirmed' }).send(),
    'read buffer',
  );
  if (!info.value) throw new Error('buffer account not found');
  const onChain = Buffer.from(info.value.data[0], 'base64').subarray(HEADER);
  if (onChain.length < program.length) throw new Error(`buffer too small: ${onChain.length} < ${program.length}`);
  const missing: number[] = [];
  for (let i = 0; i < chunks; i++) {
    const a = program.subarray(i * CHUNK, (i + 1) * CHUNK);
    const b = onChain.subarray(i * CHUNK, i * CHUNK + a.length);
    if (Buffer.compare(Buffer.from(a), b) !== 0) missing.push(i);
  }
  return missing;
}

async function send(indexes: number[]) {
  let blockhash = (await retry(() => rpc.getLatestBlockhash({ commitment: 'confirmed' }).send(), 'blockhash')).value;
  for (let n = 0; n < indexes.length; n++) {
    if (n > 0 && n % 20 === 0) blockhash = (await retry(() => rpc.getLatestBlockhash({ commitment: 'confirmed' }).send(), 'blockhash')).value;
    const i = indexes[n];
    const bytes = program.subarray(i * CHUNK, (i + 1) * CHUNK);
    const instruction = {
      programAddress: LOADER,
      accounts: [
        { address: bufferKey.address, role: AccountRole.WRITABLE },
        { address: payer.address, role: AccountRole.READONLY_SIGNER, signer: payer },
      ],
      data: writeData(i * CHUNK, bytes),
    };
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(payer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
      (m) => appendTransactionMessageInstruction(instruction, m),
    );
    // Each write is ~1 KB, well under the transaction size limit.
    const signed = await signTransactionMessageWithSigners(message as unknown as Parameters<typeof signTransactionMessageWithSigners>[0]);
    await retry(
      () => rpc.sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: 'base64', skipPreflight: true, maxRetries: 3n }).send(),
      `chunk ${i}`,
    );
    if (n % 25 === 0) console.log(`sent ${n + 1}/${indexes.length}`);
    await sleep(1000 / PER_SEC);
  }
}

console.log(`program ${program.length} bytes, ${chunks} chunks, buffer ${bufferKey.address}`);
/** Creates and initialises the buffer account if it does not exist yet. */
async function ensureBuffer() {
  const info = await retry(() => rpc.getAccountInfo(bufferKey.address, { encoding: 'base64' }).send(), 'buffer check');
  if (info.value) {
    const bytes = Buffer.from(info.value.data[0],"base64");
    const expected = Uint8Array.from(JSON.parse(readFileSync(keypairPath(),"utf8")).slice(32));
    if (info.value.owner !== LOADER || bytes.readUInt32LE(0)!==1 || bytes[4]!==1 || !bytes.subarray(5,37).equals(expected) || bytes.length !== HEADER+program.length) throw new Error("Existing buffer has unexpected owner, authority or size");
    return;
  }
  const space = BigInt(HEADER + program.length);
  const rent = await retry(() => rpc.getMinimumBalanceForRentExemption(space).send(), 'rent');
  const initialize = {
    programAddress: LOADER,
    accounts: [
      { address: bufferKey.address, role: AccountRole.WRITABLE },
      { address: payer.address, role: AccountRole.READONLY },
    ],
    data: new Uint8Array([0, 0, 0, 0]), // InitializeBuffer
  };
  const blockhash = (await retry(() => rpc.getLatestBlockhash({ commitment: 'confirmed' }).send(), 'blockhash')).value;
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstruction(
      getCreateAccountInstruction({ payer, newAccount: bufferKey, lamports: rent, space, programAddress: LOADER }), m),
    (m) => appendTransactionMessageInstruction(initialize, m),
  );
  const signed = await signTransactionMessageWithSigners(message as unknown as Parameters<typeof signTransactionMessageWithSigners>[0]);
  await retry(() => rpc.sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: 'base64' }).send(), 'create buffer');
  console.log('buffer created', bufferKey.address);
  await sleep(15_000);
}

await ensureBuffer();
for (let pass = 1; pass <= 6; pass++) {
  const missing = await missingChunks();
  console.log(`pass ${pass}: ${missing.length} chunks missing`);
  if (missing.length === 0) {
    console.log('COMPLETE');
    process.exit(0);
  }
  await send(missing);
  await sleep(20_000); // let the last writes confirm before re-reading
}
console.log('INCOMPLETE after 6 passes');
process.exit(1);
