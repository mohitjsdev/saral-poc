# Local Metadata Mock Server (`http://127.0.0.1:5051`)

Local-only in-memory mock for `https://metadata.tor.us`, derived directly from the SDK code installed in `node_modules`:
- `node_modules/@toruslabs/torus.js/dist/torusUtils.cjs.js` (`2.3.0`): `POST /get`, `POST /set`
- `node_modules/@tkey/storage-layer-torus/dist/storage-layer-torus.cjs.js` (`3.10.0`) & `node_modules/@tkey/core/dist/core.cjs.js` (`3.10.0`): `POST /get`, `POST /set`, `POST /bulk_set`, `POST /acquireLock`, `POST /releaseLock`
- (`get_or_set_nonce` / `get_nonce` do not exist in `@toruslabs/torus.js@2.3.0` or `@tkey/storage-layer-torus@3.10.0`; nonce lookup uses `POST /get`.)

> **WARNING:** Signature verification is intentionally skipped and storage is in-memory only. Strictly for local offline testing on `127.0.0.1:5051`.

Run:
```bash
npm run mock:metadata
```

