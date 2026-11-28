# Constella

Constella turns consented shopping signals into licensed aggregate reports. Contributors review masked fields, an authenticity score and a Poseidon commitment. Buyers pay for report access in devnet SOL.

## Before the hackathon

The first Constella prototype was built in June 2026 for a different blockchain. It included the bilingual React UI, Chrome extension, privacy review, authenticity model and demo shop.

## During Dev3pack (27–29 Nov 2026)

The port adds an Anchor 1.2.2 registry, Rust LiteSVM tests, a generated Codama client, Wallet Standard signing and an HTTP 402 payment gate. The program is **deployed on Solana devnet** with program ID `2KdfdPVXn4pjwe6odJuq7U17PjFHPsy5C2xbEhbrpA5M` and Config PDA `G9P275mfCLWpEkyZ24WLLwkYchov33WiqsYFVNEzCrvM`; the uploaded bytes were checked against the local build. [Deployment transaction](https://explorer.solana.com/tx/hQUApE2wYzm1dktfxEjhkinGAneD8kV3hLqVnHLHWG2sCnVUrBFRgyjsRbk4wMo4VvvU2wdPBVYfjiFW4eAy9dC?cluster=devnet) · [Program in Solana Explorer](https://explorer.solana.com/address/2KdfdPVXn4pjwe6odJuq7U17PjFHPsy5C2xbEhbrpA5M?cluster=devnet)

## Run locally

With Node 24, run `npm install` once, then `npm run dev:all`. The app opens at [localhost:5183](http://127.0.0.1:5183) and the API listens on port 8797. Load `extension/` as an unpacked Chrome extension and visit [the demo shop](http://127.0.0.1:5183/demo-shop/). The first local profile uses the invite code `CONSTELLA-FOUNDERS`. For live settlement, configure the operator and treasury from `.env.example` and initialize the devnet program.

The shop and example CSVs provide DEMO inputs. The DEMO identity can explore the workspace. Live listings require a confirmed registration, payments require a buyer signature, and payout records describe allocations. The project makes no production privacy, audit or automatic payout-transfer claim. GitHub Pages hosts the UI and displays the offline API status.

[Architecture and deployment](docs/ARCHITECTURE.md) · [Türkçe demo akışı](docs/DEMO_SCRIPT_TR.md) · [Progress and verification](PROGRESS.md)
