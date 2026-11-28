# Accounts and flows

| PDA | Seeds | Contents |
| --- | --- | --- |
| Config | `config` | Operator and listing, access and payout counts |
| Capsule | `capsule`, SHA-256 of the UTF-8 capsule ID | Owner, active flag, slot, price in lamports, metadata, commitment and license |
| AccessGrant | `access`, capsule PDA, buyer | Buyer, license, paid lamports, payment signature and slot |
| Payout | `payout`, capsule PDA, buyer | Sale amount, 85% contributor allocation, 10% protocol allocation and remainder for the agent |

The upgrade authority signs `initialize`. Contributors sign `register_capsule`, and only the owner can sign `revoke_listing`. A trusted operator can use `anchor_capsule` for a local draft via `npm run operator:anchor -- <draft-id>`. Account initialization rejects duplicate capsule IDs and duplicate grants. An operator-signed `grant_access` writes access and payout records atomically. The registry emits listing, revocation, access and payout events.

The extension captures consented demo-shop events and transfers them to the local API on demand. The API profiles an upload and computes a five-input BN254 Poseidon commitment. Raw rows and witness inputs stay off chain. Anyone can test public vectors with the program's Poseidon syscall instructions. The local witness check requires the process that prepared the witness. The browser uses the generated Codama instruction and the connected wallet signs registration. The API checks the observed registration before publishing the capsule.

An unpaid report request receives HTTP 402. The buyer receives an opaque order credential and an independent public memo. The wallet signs a System Program transfer with that memo. RPC verification checks transaction success at confirmed commitment, signer, source, destination, exact lamports, memo and payment window. SQLite enforces signature uniqueness and persists credentials and receipts in gitignored `.local/`. The API releases the aggregate report to the order credential after confirming the on-chain access grant. The payout dashboard also shows forecasts. No automatic transfer distributes these allocations.

## Devnet deployment

Use the original deployment workspace with its local program key, operator key and authorized CLI wallet. A public clone contains only public addresses. Set `OPERATOR_KEYPAIR_PATH`, `SOLANA_RPC_URL` and `TREASURY_ADDRESS` in `.env`. For this deployment the operator receives 0.2 devnet SOL from the CLI wallet. The operator can also serve as treasury.

1. Build with `anchor build --ignore-keys`, then run `cargo test`. The program identity in the IDL must match `keys/constella-keypair.json`.
2. Run `npm run devnet:deploy`. The script checks the devnet genesis hash, actual balance, rent and byte length. It funds the operator, uploads through throttled Loader-v3 RPC writes and finalizes with the Solana CLI. It then checks deployment bytes, initializes Config and writes `deployments/devnet.json`. If finalization already succeeded, the script accepts its real signature as an argument.
3. Restart `npm run dev:all` and run `npm run devnet:flow` for a real contributor signature, buyer transfer, operator grant and licensed report. This command spends devnet SOL and prints transaction links. For the browser flow, use two distinct funded Wallet Standard accounts.
4. After an IDL change copy the built IDL from `target/idl/constella.json` into `idl/` and run `npm run codegen`. Generated TypeScript is shared by the browser and the Node backend.

The deploy signer is inaccessible in the current build session. The live transaction sequence still awaits verification.
