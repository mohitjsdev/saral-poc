# Saral-poc

Saral-poc is a local **TSS-Only** Ethereum wallet stack (**3-Cluster `Share 1 = F + P + R`**) built around [saral-poc-website](./saral-poc-website). Normal raw-key wallet accounts are completely removed: login only derives the metadata encryption key, and users explicitly click **Create TSS Wallet** in the UI to initialize their threshold wallet.

Guides included in the repo: [Guide-With-Scripts.pdf](./Guide-With-Scripts.pdf) · [Guide-Without-Scripts.pdf](./Guide-Without-Scripts.pdf)

## Wallet Flow (TSS-Only)

- **Login & Postbox Key.** Local Dev Login (`verifier = test`, `token = blublu`) derives the `:tkey` metadata encryption key on the **Foundation** Go cluster (`3-of-5`) without creating any wallet account.
- **Create / Recover TSS Wallet.** After login, new users click **Create TSS Wallet** in the UI (or existing users on a new browser enter their Backup Factor Key) to create or unlock their TSS account backed by **Foundation + Public + Private** clusters (`15` Go nodes + `15` TSS nodes, `3-of-5` each) plus Device Factor Share (`Share 2`). tKey imports `@tkey/tss` directly and stores factor-encrypted metadata in **PostgreSQL** with secp256k1 signature auth; TSS nodes persist shares in **LevelDB**. [Wallet setup](./saral-poc-website/src/handlers/Tkey/LocalTssClient.js#L358) · [Signing](./tkey/packages/tss/src/signer.ts)
- **Broadcast.** The browser + `9` selected TSS nodes run **10-party DKLS23** signing without assembling the full private key, and the transaction controller submits the signed transaction to Ganache. [Transaction controller](./saral-poc-website/src/controllers/TransactionController.js#L461)

## Prerequisites & First-Time Setup

Requires **Docker / Docker Compose v2**, **PostgreSQL (`127.0.0.1:5432`, DB `saral-poc`)**, and **Node.js `26`** (recommended via `nvm`; `>=24.22.0`).

### 1. Install Dependencies (One-Time)

```bash
export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh"
nvm use 26

cd /home/mongoose/Saral-poc/saral-poc-website && npm install --legacy-peer-deps
cd /home/mongoose/Saral-poc/saral-poc-website/local-mock && npm install
cd /home/mongoose/Saral-poc/tkey && npm install
cd /home/mongoose/Saral-poc/tss-nodes && npm install
```

### 2. Setup & Start Full Stack

```bash
cd /home/mongoose/Saral-poc
nvm use 26

# Verify toolchain and prepare Docker, @tkey/tss, locales/redirect, and Solidity artifacts
./scripts/setup.sh

# Start Ganache, 15 Go nodes (3 clusters), PostgreSQL metadata service, 15 TSS nodes, and UI
./scripts/local-up.sh
./scripts/local-status.sh
```

Open **`http://127.0.0.1:3001`**, click **Local Dev Login (Bypass OAuth)**, then click **Create TSS Wallet** to initialize your threshold wallet and test transfers on Ganache.

## Useful Commands (Logs, Tests, Stop, Fresh Reset)

```bash
# Logs
./scripts/logs.sh all
./scripts/logs.sh tss

# Tests (Node 26)
./scripts/test-all.sh
cd /home/mongoose/Saral-poc/tss-nodes && npm test
cd /home/mongoose/Saral-poc/tkey && npm test --workspace=@tkey/tss
cd /home/mongoose/Saral-poc/saral-poc-website && npm run lint -- --no-fix
node /home/mongoose/Saral-poc/scripts/verify-local-e2e.js
node /home/mongoose/Saral-poc/scripts/verify-tss-3cluster-e2e.js
node /home/mongoose/Saral-poc/scripts/verify-chrome-ui.js --phase=full

# Stop stack (preserves Ganache, PostgreSQL, LevelDB, and Go node data)
./scripts/local-down.sh

# Full fresh reset (clears .run/ LevelDB/logs and Docker volumes)
./scripts/reset.sh --yes
# Optional: also clear PostgreSQL metadata tables
PGPASSWORD=saral_secret psql -h 127.0.0.1 -p 5432 -U saral -d saral-poc -c "TRUNCATE TABLE metadata_entries, metadata_locks;"
```

The default Compose project is `torus-saral-poc`. [Local script configuration](./scripts/local-common.sh#L11)

## Local Services

| Component | Local ports | Role |
|---|---|---|
| Wallet UI | `3001` | Vue 2 TSS-only wallet UI with direct `@tkey/tss` imports, post-login **Create TSS Wallet**, transfers, and history. [saral-poc-website](./saral-poc-website/) |
| Metadata service | `5051` / PG `5432` | Authenticated tKey metadata server backed by PostgreSQL (`metadata_entries`, `metadata_locks`). [Metadata server](./saral-poc-website/local-mock/metadata-server.js) |
| Ganache | `8545` | Local Ethereum RPC and 3 on-chain `NodeList` registries (Foundation, Public, Private). [Docker Compose](./saral-node/docker-compose.yml) |
| Go DKG nodes | `18081–18085`, `18181–18185`, `18281–18285` | 3 clusters × 5 Go nodes for DKG, key assignment, commitments, and share retrieval. [saral-node](./saral-node/) |
| Go node telemetry & P2P | `7001–7005`, `26657–26666`, `11081–11085` | Prometheus metrics, Tendermint P2P/RPC, and libp2p listeners. [Docker Compose](./saral-node/docker-compose.yml) |
| TSS nodes | `19011–19015`, `19111–19115`, `19211–19215` | 3 clusters × 5 TSS nodes (LevelDB store) for RSS and 10-party DKLS23 signing. [TSS server](./tss-nodes/src/server.js) |

## Code Walkthroughs

- [DKG & postbox verification](./scripts/verify-local-e2e.js)
- [TSS 3-Cluster end-to-end verification](./scripts/verify-tss-3cluster-e2e.js)
- [TSS-only wallet browser walkthrough](./scripts/verify-chrome-ui.js)

> The local test verifier, Ganache seed, deployer keys, and node configuration keys are development fixtures for this local stack only.
