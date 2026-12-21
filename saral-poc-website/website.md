# 1. Frontend aur SDK ka Role (TSS-Only)
- **saral-poc-website (Port 3001):** User ka TSS-only browser wallet aur control center hai — login karwata hai, **Create TSS Wallet** button dikhata hai, balances/history dikhata hai, aur DKLS23 se transactions sign karke bhejta hai. Normal raw-key wallet fully removed hai.
- **@tkey/tss SDK:** `saral-poc-website` seedha `../tkey/packages/tss` (`@tkey/tss`) import karta hai (Webpack aliases in `vue.config.js` ke saath, taaki `@tkey/*` packages single instance rahein). Website **Node 26** par `npm run serve` se start hoti hai.

# 2. Jab Frontend Start Hota Hai — Step-by-Step Flow
- Terminal me `npm run serve`: `.env.local` se settings padhta hai (Port `3001`, Ganache `:8545`, 3 NodeList addresses, Metadata `:5051`) aur CORS avoid karne ke liye `/local-rpc`, `/local-meta`, `/local-nodes/*`, `/local-tss/*` proxies setup karta hai.
- Browser me `http://127.0.0.1:3001` khulne par: Vue app aur Vuex store start hote hain aur `sessionStorage` (`saral-poc-app`) me purana TSS session check hota hai.
- Wallet Controllers & Ganache Discovery: `onload.js` ke through `NetworkController`, `AccountTracker`, `TorusKeyring` (TSS-only), aur `TransactionController` chalu hote hain. `localNodeDetails.js` Ganache (`:8545`) ke 3 `NodeList` contracts se sabhi 15 Go nodes aur 15 TSS nodes ke endpoints aur public keys le aata hai.

---

# Step 1: Login & Identity Verify (`Login.vue`, `TestHandler.js`)
- Example: Alice **Local Dev Login** par click karti hai (`VUE_APP_BYPASS_OAUTH=true`), aur apna ID `alice@saral.test` daalti hai.
- `TestHandler` `verifier = "test"` aur token `"blublu"` return karta hai.

# Step 2: Postbox Key & TSS Probe (`actions.js`, `tKeyActions.js`)
- `handleLogin` sirf **Postbox Key (`alice@saral.test:tkey`)** Foundation cluster se derive karta hai (yeh wallet nahi hai, sirf PostgreSQL TSS metadata lock/unlock karne ke liye encryption key hai).
- Uske baad `probeExistingTssWallet` check karta hai:
  - **Naya user (TSS wallet nahi hai):** Wallet auto-create **nahi** hota; UI par **Create TSS Wallet** dialog dikhta hai.
  - **Existing user (same browser with local device factor):** Saved TSS wallet seedha unlock hokar `/wallet/home` khulta hai.
  - **Existing user (naya browser / cleared storage):** **Recover TSS Wallet** dialog khulta hai jahan Backup Factor Key daal kar unlock kar sakte hain.

# Step 3: Create TSS Wallet Button & DKLS23 Signing (`LocalTssClient.js`, `TorusKeyring.js`)
- User **Create TSS Wallet** button par click karta hai → `createTssLogin` → `enableTssWallet` 3 clusters (`Foundation + Public + Private`) par TSS wallet create karta hai aur `TorusKeyring.addTssAccount` me register karta hai.
- Transaction bhejte waqt full private key kabhi reconstruct nahi hoti; browser + 9 selected TSS nodes milkar **10-party DKLS23** signing karte hain aur Ganache par broadcast karte hain.
