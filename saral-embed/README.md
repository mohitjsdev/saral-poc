# `@saral/embed`

Production **EIP-1193** & **EIP-6963** embedded wallet SDK for **Saral TSS-only Wallet** (3-cluster `Share 1 = F + P + R`, DKLS23 signing).

## Why Popup-First?
All OAuth login, TSS wallet creation/recovery, device factor shares, and DKLS23 signing stay strictly isolated on Saral's first-party origin (`wallet.saral.example`). Partner dApps never receive `postboxKey`, `factorKeyHex`, or OAuth tokens, and third-party browser storage partitioning (Safari ITP, Firefox ETP, Chrome Storage Partitioning) cannot break sessions or popups.

## Quick Start

```ts
import { SaralEmbed } from '@saral/embed'

const saral = new SaralEmbed({
  clientId: 'your-registered-client-id',
  walletUrl: 'https://wallet.saral.example',
  chainId: 4646, // MST Mainnet
})

// 1. Connect user (opens first-party popup)
const [address] = await saral.connect()

// 2. Read-only calls go straight to RPC (no popup)
const balance = await saral.provider.request({
  method: 'eth_getBalance',
  params: [address, 'latest'],
})

// 3. Signing & transactions prompt approval on wallet origin
const sig = await saral.provider.request({
  method: 'personal_sign',
  params: ['0x68656c6c6f', address],
})
```

## Build & Test

```bash
npm run build
npm test
```

Outputs:
- `dist/esm/index.js` — ESM module
- `dist/cjs/index.cjs` — CommonJS module
- `dist/types/index.d.ts` — TypeScript declarations
- `dist/browser/saral-embed.global.js` — Browser `<script>` global (`window.SaralEmbedSDK`)

## Demo Partner dApp
After running `npm run build` and starting the local Saral stack (`http://127.0.0.1:3001`), serve `saral-embed/` over a local HTTP server (e.g. `npx serve .` or `python3 -m http.server 4173`) and open `/demo/index.html`.

