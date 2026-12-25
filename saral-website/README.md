# Saral website

The marketing website for Saral, the wallet whose key is never in one place. One long, animated page explains:
- the 15-node network (3 clusters of 5)
- how the key is split into Share 1, Share 2 and the Backup Factor
- signing and key rotation
- every attack scenario and what happens in each
- the quantum question
- a comparison with other wallets, and an FAQ

It is a static site: Astro builds plain HTML, CSS and JS into `dist/`, which any static host or Nginx can serve.

The plan, the source of every claim on the page, and the claims policy are in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). Read it before you change any wording.

## Requirements

- Node.js 24 (see `.nvmrc`; 22.23.4 or newer also works)
- npm

## Commands

```bash
cd saral-website
nvm use            # picks Node 24 from .nvmrc
npm install
npm run dev        # http://localhost:4321 with hot reload
npm run build      # production build into dist/, then the brand guard
npm run preview    # serve dist/ locally to check the production build
npm run check:brand
```

## Open it on your local network (LAN)

Use this to show the site on phones and other computers on the same Wi-Fi or office network. `npm run dev` and `npm run preview` listen on `localhost` only. The `:lan` scripts listen on every network interface.

1. Find this machine's LAN address: `hostname -I`. The first address is usually the right one (for example `192.168.31.30`). The `172.x.x.x` addresses are Docker bridges.
2. Start one of the two servers:

   | Command | Open from another device | Use it for |
   |---|---|---|
   | `npm run dev:lan` | `http://<your-ip>:4321` | editing, with live reload |
   | `npm run build && npm run preview:lan` | `http://<your-ip>:8080` | showing the finished site (fast, same as production) |

3. Stop it with `Ctrl+C`. If the preview server runs in the background (Astro does this when an AI coding agent starts it, or with `--background`), stop it from this folder with `npx astro preview stop`.

If another device can't connect:
- **Wrong network.** Both devices must be on the same network. Guest Wi-Fi often blocks traffic between devices.
- **Firewall.** If the Ubuntu firewall is on (`sudo ufw status`), open the port: `sudo ufw allow 8080/tcp` (or `4321/tcp`).
- **Port already in use.** If `npm run dev` is already running, stop it first, or the LAN server picks another port. Check the `Network` line that Astro prints.

### Always on, without a terminal (Nginx on port 80)

To keep the site up on the LAN at `http://<your-ip>/`, serve `dist/` with Nginx. This is plain HTTP, so the config leaves out the two HTTPS-only headers from the production example below (`Strict-Transport-Security`, and `upgrade-insecure-requests` in the CSP). Those two would make browsers ask for `https://` and the page would break.

```bash
sudo apt install nginx
npm run build
sudo mkdir -p /var/www/saral-website
sudo rm -rf /var/www/saral-website/dist && sudo cp -r dist /var/www/saral-website/
sudo nano /etc/nginx/sites-available/saral-lan        # paste the config below
sudo ln -s /etc/nginx/sites-available/saral-lan /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

```nginx
server {
    listen 80 default_server;
    server_name _;
    root /var/www/saral-website/dist;

    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    location / {
        try_files $uri $uri/ $uri.html =404;
    }
    error_page 404 /404.html;

    gzip on;
    gzip_types text/css application/javascript image/svg+xml application/json;
}
```

After each new build, repeat the `rm` and `cp` lines to update the site.

## Configuration

Copy `.env.example` to `.env` and set the real URLs before a production build:

| Variable | Used for | Default (placeholder) |
|---|---|---|
| `PUBLIC_SITE_URL` | canonical URL, Open Graph URLs, sitemap, robots.txt | `https://saral.example` |
| `PUBLIC_WALLET_URL` | every "Create your wallet" / "Launch wallet" button | `https://wallet.saral.example` |

Both are read at build time, so rebuild after you change them.

## Where things live

```text
saral-website/
├── src/
│   ├── content/        all copy: site, clusters, steps, threats, quantum, compare, faq, icons
│   ├── components/     one component per page section, plus ui/ primitives
│   ├── layouts/        BaseLayout.astro: meta tags, Open Graph, JSON-LD, fonts
│   ├── pages/          index, 404, robots.txt (built from PUBLIC_SITE_URL)
│   ├── scripts/        motion.ts (smooth scroll, reveals) and three/networkScene.ts (3D network)
│   └── styles/         tokens.css (colours, type, spacing) and global.css
├── public/             favicon, social card, touch icon, manifest, grain texture, _headers
└── scripts/
    ├── check-brand.mjs build guard for banned words
    └── assets/         HTML sources for the social card and the touch icon
```

To change text, edit `src/content/*.ts`; layout and animation code stays untouched. Each threat, FAQ entry and comparison row is one object in those files.

## Brand guard

One brand rule is enforced by the build: a specific third-party product name must never appear anywhere in the website. `scripts/check-brand.mjs` runs after every `npm run build`. It checks file names and contents (case-insensitive) in `src/`, `public/`, `scripts/`, `dist/` and the root config and docs, and fails the build if it finds the banned word. The script builds the word from character codes, so the word itself never appears in this folder.

## Claims policy, in short

Full policy: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), section 3.

- Never write "quantum-proof". Only the threshold secret sharing layer is information-theoretically secure. Post-quantum transport, share envelopes and node signatures are labelled "Building next" until they ship. On-chain ECDSA depends on the blockchain.
- The coercion scenario is answered honestly: no wallet can stop someone who forces you. Saral lets you rotate shares and revoke factors afterwards.
- Say "nodes can't take your funds". Do not say "nodes can't freeze your funds": a cluster that goes offline can delay signing.
- No claims about audits, partners, fees or user numbers until they are real.

## Deploying

`npm run build` produces `dist/`. Upload it to any static host.

**Netlify or Cloudflare Pages.** `public/_headers` is copied into `dist/` and sets the security headers and caching for you.

**Nginx.** Use the same headers:

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name saral.example;            # your domain
    root /var/www/saral-website/dist;

    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests" always;
    add_header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;
    add_header Cross-Origin-Opener-Policy "same-origin" always;

    location /_astro/ {
        # Hashed file names: safe to cache forever. Nginx drops the server-level
        # add_header lines inside a location that has its own, so repeat the key ones.
        add_header Cache-Control "public, max-age=31536000, immutable";
        add_header X-Content-Type-Options "nosniff" always;
    }

    location / {
        try_files $uri $uri/ $uri.html =404;
    }

    error_page 404 /404.html;

    gzip on;
    gzip_types text/css application/javascript image/svg+xml application/json;
}
```

The CSP allows only same-origin scripts. The page has no inline scripts apart from JSON-LD data blocks, which browsers do not execute. If you add analytics, add its domain to `script-src` and `connect-src`.

## Performance and accessibility notes

- The 3D network (Three.js, about 140 kB gzipped) is loaded only after the page renders. It pauses when it is off screen or the tab is hidden, lowers its pixel ratio and particle count on small screens, and degrades gracefully when WebGL is unavailable: the hero keeps its gradient backdrop and the network explorer shows a text diagram.
- With `prefers-reduced-motion`, scroll reveals and the scrubbed animations are turned off, and every step stays readable.
- Fonts (Inter, Space Grotesk, JetBrains Mono) are self-hosted through Fontsource. The page makes no third-party requests.
- Keyboard support: skip link, visible focus, the threat simulator is a tablist (arrow keys, Home and End), the FAQ uses native `<details>`, the mobile menu closes with Escape. Diagrams have text alternatives.
- Checked at 1440 × 900 (desktop) and 390 × 844 (phone). On phones the comparison table turns into one card per row, and the diagrams switch to larger, shorter labels.

## Social card and touch icon

`public/og-image.png` (1200 × 630) and `public/apple-touch-icon.png` (180 × 180) are rendered from the HTML files in `scripts/assets/`. After you edit one of them, re-render it with any recent Chrome or Chromium (run `npm install` first, because the card loads fonts from `node_modules`):

```bash
google-chrome --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files \
  --force-device-scale-factor=1 --virtual-time-budget=4000 --window-size=1200,630 \
  --screenshot=public/og-image.png "file://$PWD/scripts/assets/og-image.html"

google-chrome --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --window-size=180,180 --screenshot=public/apple-touch-icon.png "file://$PWD/scripts/assets/apple-touch-icon.html"
```

## Before launch

- [ ] Real domains in `PUBLIC_SITE_URL` and `PUBLIC_WALLET_URL`
- [ ] Final operator wording for the Public and Private clusters (`operators` in `src/content/clusters.ts`)
- [ ] Dates for the "Building next" quantum items (`src/content/quantum.ts`), or keep them undated
- [ ] Legal review of the footer risk note and any jurisdiction-specific disclaimers
- [ ] Analytics, if wanted (privacy-friendly), with the CSP updated to match
