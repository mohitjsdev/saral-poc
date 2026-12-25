# Saral Website — Implementation Plan

Marketing website for **Saral**, the non-custodial wallet whose key is never in one place.
It explains what Saral is, how it works, why it is safe, and answers every hard question,
with 3D and scroll animation.

> Status: **v1 built** in this folder (`saral-website/`). See [README.md](./README.md) to run it.

---

## 1. Goals

| Goal | How the site does it |
|---|---|
| Explain Saral in 10 seconds | Hero: "Your key is never in one place." plus a live 3D network of 15 nodes in 3 clusters |
| Show the architecture | Interactive 3D explorer of the **15 Saral nodes** in **3 clusters** (Foundation, Public, Private) |
| Explain the keys | Animated key anatomy: Login key → **Share 1 = F + P + R** → **Share 2 (Device)** → **Backup Factor** |
| Prove the security | Interactive attack simulator: 12 attack scenarios (node hacked, Google hacked, phone stolen, gunpoint, …), each with what Saral does and what the user does |
| Key rotation | Live "Rotate shares" demo: shares change, the address stays the same (RSS for users, PSS for nodes) |
| Quantum | Its own section: what is quantum-safe today, what we upgrade next, what depends on the blockchain |
| Answer objections | Comparison table, then 16 FAQs (with FAQPage structured data for Google) |
| Convert | "Create your wallet" CTAs pointing at the wallet URL (set by an env var) |

**Audience:** people who want to keep their crypto safe, from beginners ("no seed phrase")
to technical users ("show me the threshold math").

---

## 2. Brand rules (hard requirements)

1. **The word "T-o-r-u-s" never appears anywhere in this folder**: no copy, code, comments,
   class names or file names. `npm run build` runs `scripts/check-brand.mjs`, which fails the
   build if it finds the word in `src/`, `public/`, docs or the built `dist/`.
   - Three.js `T…Geometry` is never imported, so tree-shaking keeps it out of the bundle too.
2. No third-party product names in the copy. We name open protocols only (Shamir secret sharing,
   DKLS23, Tendermint BFT, ML-KEM, ML-DSA).
3. **Saral palette**, taken from the wallet's themes (`#0F5132`, `#2E8B63`, mint `#CBE2D6`),
   plus one colour per cluster:
   - Foundation `#3DDC97` · Public `#5CC8FF` · Private `#FFB547` · Device `#F2FBF6` · Backup `#B794F6`
4. The node count is **15 Saral nodes** = 3 clusters × 5 nodes. Each Saral node runs two engines
   (a DKG engine and a TSS signer). The site never says "30 nodes".

---

## 3. Facts sheet: every claim on the site is checked against the code

| Claim on the site | Source in this repo |
|---|---|
| 15 nodes = 3 clusters × 5 (Foundation, Public, Private) | `README.md`, `saral-node/saral-node.md`, `tss-nodes/src/config.js` |
| Each cluster is 3-of-5 (n=5, k=3) with its own on-chain NodeList registry, owner and epochs | `saral-node/saral-node.md`, `saral-node/solidity/contracts/NodeList.sol` |
| Login (Google / Email OTP): the Foundation cluster derives the login ("postbox") key, which only unlocks wallet metadata and is not a wallet key | `saral-poc-website/website.md`, `README.md` |
| **Share 1 = F + P + R** (sum of the three cluster slices) | `scripts/verify-tss-3cluster-e2e.js`, `tss-nodes/src/dkls.js` |
| **Share 2** is created in the browser at TSS index 2 and encrypted to the Device Factor key | `tkey/packages/tss/src/tss.ts` (`_initializeNewTSSKey`) |
| Device Factor key stays in the browser; Backup Factor key is downloadable as a JSON file | `saral-poc-website/src/handlers/Tkey/LocalTssClient.js`, `TssWalletSettings.vue` |
| A new device asks for the Backup Factor key ("TSS_RECOVERY_REQUIRED") | `LocalTssClient.js` |
| Signing = browser + 9 nodes (3 per cluster) = **10-party DKLS23**; the key is never assembled | `tkey/packages/tss/src/signer.ts`, `saral-poc-website/website.md` |
| Add / remove factor and "Refresh shares" all run **RSS** resharing; the address stays the same | `LocalTssClient.js` (`addFactor`, `deleteFactor`, `refreshShares`) |
| Node-set changes use **PSS** (proactive secret sharing) on epoch change | `saral-node/pss/`, `saral-node/dkgnode/ethereum.go` |
| Each cluster verifies the login independently (auth signatures per cluster) | `LocalTssClient.js` (`getLocalAuthSignaturesByCluster`) |
| Wallet health-checks nodes and picks healthy ones | `LocalTssClient.js` (`_pickClusterHealthy`) |
| Shares are encrypted to the requester's committed one-time key; node signatures expire | commit `f49dded`, `tss-nodes/src/auth.js` (`NODE_SIG_MAX_AGE_SEC`) |
| Metadata writes are signed and time-limited; metadata API is rate-limited | `metadata-server/src/utils/crypto.js`, `middleware/rateLimit.js` |
| Sessions auto-lock when idle (15 min default) and have a hard expiry (60 min default) | `saral-poc-website/src/utils/sessionTimer.js` |
| Networks: MST Mainnet (default), Ethereum, BNB Smart Chain, plus testnets | `saral-poc-website/src/utils/enums.js` |

### Claims policy (what we must **not** say)

- **Do not say "quantum-proof".** Wallet signatures on MST, Ethereum and BNB Chain are secp256k1
  ECDSA, which a large quantum computer could break. The site says what is actually true:
  the threshold secret sharing is information-theoretically secure (quantum computers cannot
  shortcut it). Hybrid post-quantum TLS, ML-KEM share envelopes and ML-DSA node identity are shown
  as **"Building next"** (see §9).
- **Do not say "nobody can ever force you".** For coercion ("gunpoint") the site is honest: no
  technology stops a forced unlock in the moment. What Saral adds is that there is no seed phrase to
  hand over, and the user can cut off the attacker afterwards (remove the factor, then RSS refresh).
- **Do not say "Saral can't freeze funds".** The nodes cannot *move* funds (they hold only
  Share 1), but signing needs them online. The site says "can't take your funds".
- No audits, partners, user numbers or fees are claimed. Add them only when they are real.

---

## 4. Information architecture (one long page plus a 404 page)

| # | Section (anchor) | What it shows | Visual / interaction |
|---|---|---|---|
| 1 | Nav | Logo, section links, "Launch wallet" | Glass bar that shrinks on scroll; mobile menu; active-section highlight |
| 2 | Hero | Headline, sub-text, 2 CTAs, 5 stats | **WebGL 3D**: 15 glowing nodes in 3 clusters, the F/P/R ring core, share packets in flight, mouse parallax; live "signing" card |
| 3 | Why Saral (`#why`) | Seed phrase vs exchange vs Saral | 3 cards with staggered reveal |
| 4 | The Network (`#network`) | 15 nodes, 3 clusters, what each does, what is inside each node | **WebGL 3D explorer**, sticky; scroll or click focuses a cluster; hover a node for a tooltip |
| 5 | Your Key (`#keys`) | Login key, Share 1 = F + P + R, Share 2, Backup Factor | **Scroll-scrubbed SVG**: the three slices fly in and lock into Share 1, + device share, or backup, = signature |
| 6 | How it works (`#how`) | 4 steps: Sign in, Create, Back up, Send | Sticky stage SVG that changes state per step (flowing links, selected nodes) |
| 7 | Signing band | "10 parties. 1 signature. 0 keys assembled." | Animated convergence of 9 nodes + device |
| 8 | Key rotation (`#rotation`) | RSS (user shares) and PSS (node shares) | **Interactive "Rotate shares" demo**: chips flip, fingerprints change, address stays the same |
| 9 | Security (`#security`) | 12 attack scenarios | **Attack simulator**: tabs, network SVG turns red, two-lock model, outcome badge, Saral response and your move |
| 10 | Quantum (`#quantum`) | Today, building next, chain-dependent | **Shamir curve demo** (2 shares, so any secret is possible) on an animated lattice canvas |
| 11 | Compare (`#compare`) | Saral vs seed-phrase wallet vs exchange | Responsive table |
| 12 | FAQ (`#faq`) | 16 questions | Accessible `<details>` accordion + FAQPage JSON-LD |
| 13 | CTA + Footer | Final pitch, links, risk note | Gradient glow |

### The two-lock security model (used across the site)

To move funds, an attacker needs **both** locks:

- **Lock A, your factor:** the Device Factor (on your device) or the Backup Factor key (your file).
- **Lock B, the network share:** either your login passing all 3 clusters, or hacking
  3+ nodes in **every** cluster (9+ nodes across 3 separately governed clusters).

Every scenario in the simulator shows which lock (if any) the attacker opened.
Even if **all 15 nodes collude**, Lock A holds, because the nodes only ever hold Share 1.

---

## 5. Design system

- **Theme:** dark, deep green-black (`#030806`) with glass surfaces, soft noise and radial glows.
- **Type:** Space Grotesk (display), Inter (body), JetBrains Mono (keys, hex, labels).
  All are self-hosted with Fontsource, so there are no third-party font requests.
- **Motif:** the F/P/R gradient (emerald → sky → amber), which is literally "Share 1 = F + P + R".
- **Components:** eyebrow + heading + lead, glass cards, pill chips, primary/secondary buttons,
  icon set (inline SVG, no icon font).
- **Motion:** GSAP + ScrollTrigger (reveals, pins, scrubs), Lenis smooth scroll, CSS keyframes
  for the hero intro (no flash of hidden content).

---

## 6. Tech stack and structure

| Layer | Choice | Why |
|---|---|---|
| Framework | **Astro 7** (static output) | Static HTML means SEO-friendly content, near-zero JS by default, component structure |
| 3D | **Three.js r188** (WebGLRenderer) | Mature; scene code is framework-agnostic |
| Animation | **GSAP 3.15** + ScrollTrigger | Industry standard for scroll storytelling |
| Smooth scroll | **Lenis 1.3** | Light, works with ScrollTrigger |
| Language | TypeScript | Typed content data and scene code |

```text
saral-website/
├── IMPLEMENTATION_PLAN.md     ← this file
├── README.md                  ← run / build / deploy
├── astro.config.mjs
├── .env.example               ← PUBLIC_SITE_URL, PUBLIC_WALLET_URL
├── public/                    ← favicon, og image, touch icon, manifest, grain texture, _headers
├── scripts/check-brand.mjs    ← fails the build on banned words
├── scripts/assets/            ← HTML sources for the og image and touch icon
└── src/
    ├── content/               ← ALL copy lives here (edit text without touching layout)
    │   ├── site.ts  clusters.ts  threats.ts  faq.ts  quantum.ts  compare.ts  steps.ts
    ├── layouts/BaseLayout.astro   ← SEO meta, OG, JSON-LD, fonts
    ├── pages/                 ← index, 404, robots.txt (generated from the site URL)
    ├── components/            ← one component per section (+ ui/ primitives)
    ├── scripts/               ← client code: motion.ts, three/networkScene.ts, section scripts
    └── styles/                ← tokens.css (design tokens), global.css
```

---

## 7. 3D and animation details

1. **NetworkScene** (`src/scripts/three/networkScene.ts`), one class used twice:
   - `hero` layout: network shifted right on desktop (centred and dimmed on mobile), ambient motion.
   - `explorer` layout: centred, HTML labels projected from 3D, hover tooltips (raycaster),
     `setFocus(cluster)` dims the other clusters and moves the camera.
   - Built only from points, lines, icosahedra and additive glow sprites (no post-processing),
     so it is cheap on mobile GPUs.
   - Renders only while on screen (IntersectionObserver + tab visibility); DPR capped at 2;
     fewer particles on small screens; WebGL failure or context loss falls back to a CSS gradient.
2. **Key anatomy:** GSAP timeline, scrubbed and pinned on desktop, played once on mobile.
3. **How it works:** one SVG stage with `data-step` states and CSS transitions; ScrollTrigger sets the step.
4. **Rotation demo:** GSAP flip animation; fingerprints come from `crypto.getRandomValues`.
5. **Attack simulator:** accessible tabs (arrow keys, Home, End); SVG classes drive the red/offline states.
6. **Quantum:** a real degree-2 polynomial through 2 fixed shares, with the secret animating;
   "Add 3rd share" locks it. The lattice background is a 2D canvas.
7. `prefers-reduced-motion`: no smooth scroll, no scrubbing, 3D renders a still frame, content fully visible.

---

## 8. Production checklist

- [x] Static build (`dist/`) for any CDN or Nginx; HTML/CSS/JS minified; hashed assets
- [x] SEO: title, description, canonical, Open Graph, Twitter card, sitemap, robots.txt, JSON-LD (Organization, WebSite, FAQPage)
- [x] Security headers file (`public/_headers`) with CSP `script-src 'self'` (no inline scripts); Nginx example in README
- [x] Accessibility: semantic landmarks, skip link, keyboard tabs/accordion, visible focus, `aria-label` on canvases, reduced motion
- [x] Performance: 3D code lazy-loaded, renders only when visible, self-hosted fonts, no external requests
- [x] Brand guard in the build
- [x] Social card (`og-image.png`, 1200 × 630) and touch icon, with HTML sources in `scripts/assets/`
- [x] Checked at 1440 × 900 and 390 × 844: phone layouts for the hero 3D, sticky diagrams, comparison table (cards) and diagram labels
- [ ] **Before launch (team to confirm):**
  - [ ] Real domains for `PUBLIC_SITE_URL` and `PUBLIC_WALLET_URL` (now `saral.example` placeholders)
  - [ ] Operator model wording for the Public and Private clusters (`src/content/clusters.ts`, the `operators` field)
  - [ ] Timeline for "Building next" quantum items (`src/content/quantum.ts`)
  - [ ] Legal review of the footer risk note and any jurisdiction-specific disclaimers
  - [ ] Analytics (privacy-friendly, e.g. self-hosted) if wanted; update the CSP `connect-src`

---

## 9. Roadmap after v1

| Phase | Work |
|---|---|
| v1.1 | Hindi version (Astro i18n routing `/hi/`): all copy is already in `src/content/*.ts` |
| v1.1 | Real product screenshots / screen recordings of the wallet (hero or signing section) |
| v1.2 | `/security` deep-dive page (threat model whitepaper) and `/docs` for developers |
| v1.2 | Live network status widget (node health from the clusters' `/healthz`) |
| Product | Post-quantum hardening, so the quantum section can move items from "Building next" to "Today": hybrid PQ TLS (X25519MLKEM768) on all node endpoints, ML-KEM envelopes for shares, ML-DSA node attestations |
| Product (proposals) | Coercion safeguards: duress PIN with a decoy account, time-delayed large transfers, trusted-contact approval. Only mention on the site once shipped |
