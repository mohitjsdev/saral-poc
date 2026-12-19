# Saral-poc

Saral-poc is a local Ethereum wallet stack with two account flows, **Normal Wallet** and **TSS Wallet**. The Vue frontend shares one Ganache network and transaction controller for both flows.

The interactive HTML guide opens directly in a browser and works offline. [Project and wallet flow diagrams](./saral-tss-flow.html)

## Wallet flows

- **Normal Wallet.** Local Dev Login looks up or assigns a key for the user. The browser gets commitments and shares from the Torus Go cluster and reconstructs the normal wallet private key. On transfer, the keyring signs the transaction locally with that key. [Login and retrieval](./saral-website/src/store/actions.js#L442) · [Signing](./saral-website/src/controllers/TorusKeyring.js#L123)
- **TSS Wallet.** Open **Settings → TSS Threshold Wallet** to create or recover the account. tKey stores factor-protected share data through the local metadata service. The keyring sends the transaction digest to the TSS signer. The browser unlocks its share with the factor key and runs DKLS23 with three selected TSS nodes to produce one ECDSA signature. [Wallet setup](./saral-website/src/handlers/Tkey/LocalTssClient.js#L310) · [Signing](./tkey/packages/tss/src/signer.ts#L66)
- **Broadcast.** The transaction controller serializes the signed transaction and submits it to Ganache. The UI uses the returned transaction hash to track status. [Transaction controller](./saral-website/src/controllers/TransactionController.js#L461)

## Quickstart

Run these commands from the `Saral-poc` root. The setup and startup scripts use Docker Compose v2 and Node.js 12.18.3 or 14.x for the frontend, plus Node.js 20 or newer for tKey and the TSS nodes. Install the project dependencies before setup. [Setup script](./scripts/setup.sh) · [Node.js version checks](./scripts/local-common.sh#L26)

```bash
# Verify the toolchain and prepare Docker, the tKey browser bundle, the UI, and Solidity artifacts.
./scripts/setup.sh

# Start Ganache, the five Go nodes, metadata, the five TSS nodes, and the wallet UI.
./scripts/local-up.sh
./scripts/local-status.sh
```

Open the wallet and use **Local Dev Login**. Select the Normal or TSS address as the sending account when testing a transfer on Ganache. [Local wallet](http://127.0.0.1:3001)

```bash
./scripts/test-all.sh
./scripts/logs.sh all
./scripts/logs.sh tss
./scripts/local-down.sh
```

`local-down.sh` preserves Ganache, Go node, metadata, and TSS data. The default Compose project is `torus-saral-poc`. [Local script configuration](./scripts/local-common.sh#L11)

## Local services

| Component | Local ports | Role |
|---|---|---|
| Wallet UI | `3001` | Vue 2 wallet, local login, account selection, transfers, and transaction history. [saral-website](./saral-website/) |
| Metadata mock | `5051` | tKey metadata backed by PostgreSQL / `.run/metadata-store.json`. [Metadata server](./saral-website/local-mock/metadata-server.js) |
| Ganache | `8545` | Local Ethereum RPC and on-chain `NodeList` registry. [Docker Compose](./saral-node/docker-compose.yml) |
| Torus Go nodes | `18081–18085` | Distributed key generation, key assignment, verifier lookup, commitments, and share retrieval. [saral-node](./saral-node/) |
| Go node telemetry and networking | `7001–7005`, `26657–26666`, `11081–11085` | Prometheus metrics, Tendermint P2P and RPC port pairs, and libp2p listeners. [Docker Compose](./saral-node/docker-compose.yml) |
| TSS nodes | `19011–19015` | RSS share operations, DKLS precompute and signing, and Socket.IO sessions. [TSS server](./tss-nodes/src/server.js) |

## Code walkthroughs

- [Normal Wallet end-to-end verification](./scripts/verify-local-e2e.js)
- [TSS Wallet end-to-end verification](./scripts/verify-tss-e2e.js)
- [Wallet browser walkthrough](./scripts/verify-chrome-ui.js)

The bundled PDF guides describe the earlier Torus setup. The Saral-poc startup commands and service map are documented above.

> The local test verifier, Ganache seed, deployer keys, and node configuration keys are development fixtures for this local stack.
