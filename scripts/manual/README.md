# Manual Step-by-Step Scripts (`scripts/manual/`)

Individual runnable scripts split from [`scripts/local-up.sh`](../local-up.sh) so you can execute, debug, and verify each step of the **Saral-poc 3-cluster local stack** manually one by one.

Every script reuses shared ports, addresses, and helpers from [`scripts/local-common.sh`](../local-common.sh) (default Compose project: **`saral-poc`**).

---

## Script List & Purpose

| Order | Script | Purpose |
|---|---|---|
| **Before 0** *(Option 2)* | [`generate-local-configs.js`](./generate-local-configs.js) | **Fresh config generator (one-time, optional):** creates 15 fresh `saral-node/config/config.{local,cat2,cat3}.{1..5}.json` files (mode `0600`, gitignored, fresh secp256k1 keys with `debug: true`, `basepath: "/torus/data"`, `keybuffer: 5`) and updates the 15 `nodeAddresses` in `saral-node/cmd/localdeploy/main.go` (keeps deployer keys `[0], [10], [11]` & 3 NodeLists unchanged). Supports `--dry-run`, `--force`, and `--skip-localdeploy`. **Do not commit/push `localdeploy/main.go`** unless teammates share the same 15 configs. |
| **0** | [`00-step-zero.sh`](./00-step-zero.sh) | **Pre-flight setup & checks (starts nothing):** creates `.run/tss-nodes/{foundation,public,private}`, verifies CLI tools & Node version, auto-installs missing `node_modules` (`tkey` → `tss-nodes` → `metadata-server` → `saral-poc-website --legacy-peer-deps`) and builds missing `tkey/packages/*/dist` outputs (pass `--no-install` for check-only mode), checks 6 frontend `i18n/*.json` locale files, all 15 Go node configs & `.env.development.local` NodeList addresses, and free ports (including `5433`). Reports **all** pass/fail results at once. |
| **1/7** | [`01-build-image.sh`](./01-build-image.sh) | Checks if the `saral-node:latest` Docker image exists and is newer than `saral-node/` Go/Dockerfile source; builds it via `docker compose -p saral-poc build node_one` if missing, stale, or when `--build` is passed. |
| **2/7** | [`02-start-db-ganache.sh`](./02-start-db-ganache.sh) | Starts Docker PostgreSQL (`127.0.0.1:5433`, DB `torus_metadata`) and Ganache (`127.0.0.1:8545`), waits for `pg_isready`, and waits until `eth_blockNumber` responds. |
| **3/7** | [`03-deploy-nodelists.sh`](./03-deploy-nodelists.sh) | Checks `eth_getCode` for all 3 `NodeList` contract addresses (`foundation`, `public`, `private`) on Ganache; runs `/torus/localdeploy` if any is missing, then re-verifies all 3. |
| **4/7** | [`04-start-go-nodes.sh`](./04-start-go-nodes.sh) | Starts all 15 Go DKG node containers (3 clusters × 5) with `--force-recreate` and waits (up to 180s) until every cluster reports `jrpc=5/5`, `tm>=4`, and `dkg>=5`. |
| **5/7** | [`05-start-metadata.sh`](./05-start-metadata.sh) | Syntax-checks `metadata-server/src/server.js`, starts the metadata service on `127.0.0.1:5051` connected to Docker PostgreSQL (`127.0.0.1:5433`) in the background (logs + PID under `.run/`), and waits for `/healthz`. |
| **6/7** | [`06-start-tss-nodes.sh`](./06-start-tss-nodes.sh) | Starts all 15 local TSS nodes (Foundation `19011..19015`, Public `19111..19115`, Private `19211..19215`) in the background (LevelDB, logs, and PIDs under `.run/`) and waits until all 15 `/healthz` checks pass. |
| **7/7** | [`07-start-website.sh`](./07-start-website.sh) | Builds missing `tkey/packages/*/dist` bundles (`cd tkey && npm run build`), runs `importLocales.js` (falls back to `{}` JSON files under gitignored `src/plugins/i18n/` if `https://api.tor.us/locales` is unreachable/404), starts `saral-poc-website` (`vue-cli-service serve`) on port `3001` in the background (logs + PID under `.run/`), and waits for HTTP `200`. |

---

## How to Run Step-by-Step

Run from the repository root (`/home/mongoose/Documents/projects/saral-poc`):

```bash
# Optional (Option 2 only — run once BEFORE Step 0 if you don't have the 15 config files):
node ./scripts/manual/generate-local-configs.js --dry-run   # preview only
node ./scripts/manual/generate-local-configs.js             # create 15 configs + update localdeploy/main.go

./scripts/manual/00-step-zero.sh
./scripts/manual/01-build-image.sh --build                  # --build required after main.go changes
./scripts/manual/02-start-db-ganache.sh
./scripts/manual/03-deploy-nodelists.sh
./scripts/manual/04-start-go-nodes.sh
./scripts/manual/05-start-metadata.sh
./scripts/manual/06-start-tss-nodes.sh
./scripts/manual/07-start-website.sh
```

After Step 7/7, check overall health, logs, or stop the stack using the existing helper scripts:

```bash
./scripts/local-status.sh
./scripts/logs.sh all
./scripts/local-down.sh
```

For full command-by-command explanations without wrapper scripts, see [`docs/step-0.md`](../../docs/step-0.md) and [`docs/manual-local-up.md`](../../docs/manual-local-up.md).

---

## Database Default (`5433` Docker PostgreSQL)

The manual scripts (`00`, `02`, `05`) default to the Docker PostgreSQL container (`postgresql://torus:torus_local@127.0.0.1:5433/torus_metadata`) — started in **Step 2/7** and connected by **Step 5/7**.

To override with host PostgreSQL (`5432`) instead:

```bash
export METADATA_PG_URL="postgresql://saral:saral_secret@127.0.0.1:5432/saral-poc"
./scripts/manual/02-start-db-ganache.sh
./scripts/manual/05-start-metadata.sh
```

