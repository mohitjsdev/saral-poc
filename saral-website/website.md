# 1. Frontend aur SDK ka Role (Simple Theory)
saral-website (Port 3001): User ka browser wallet aur control center hai — login karwata hai, balances dikhata hai, Normal aur TSS accounts manage karta hai, aur transactions bhejta hai.
  
@tkey/tss SDK (tkey-tss.umd.js): Wallet ka asli cryptographic dimaag hai jo browser ke andar load hota hai (window.TKeyTSSBundle). 3 clusters ki keys joddna, backup factors manage karna (RSS), aur bina full private key banaye sign karna (DKLS23) sab SDK karta hai.

Important Rule: SDK change karne par hi Node 24 se bundle banakar saral-website/public/js/ me copy karna padta hai. Website hamesha Node 12.18.3 par npm run serve se start hoti hai (npm run dev mat chalana kyunki server.js file exist nahi karti).

# 2. Jab Frontend Start Hota Hai — Step-by-Step Flow
* Terminal me npm run serve: Server .env.local se settings padhta hai (Port 3001, Ganache :8545, 3 NodeList addresses, Metadata :5051) , aur proxies setup karta hai(/local-rpc, /local-meta, /local-nodes, /local-tss) to solve a cros error.
* Browser me http://127.0.0.1:3001 khulne par: Sabse pehle index.html tkey-tss.umd.js (TSS SDK) load karta hai, phir Vue app aur Vuex store start hote hain aur sessionStorage (torus-app) me purana session check hota hai.
* Wallet Controllers & Ganache Discovery: onload.js ke through NetworkController, AccountTracker, TorusKeyring, aur TransactionController chalu hote hain. Turant localNodeDetails.js seedha Ganache (:8545) ke NodeList contracts par call karke sabhi 15 saral-nodes aur 15 tss-nodes ke URLs aur public keys le aata hai (is step par saral-node ko call nahi jaata, sirf Ganache se unki directory aati hai).

### ### ### ### ### ### ### ### ### ### ### ### ### ### ### ### ### ###

# Step 1: Login Click & Identity Verify (Login.vue, TestHandler.js)
* Example: Alice Login par click karti hai. Kyunki .env.local me VUE_APP_BYPASS_OAUTH=true hai, Google OAuth popup ke bajaye local TestHandler khulta hai aur prompt poochta hai — Alice apna ID alice@saral.test daalti hai.
TestHandler bina kisi external OAuth server ke turant verifier = "test" aur fake token "blublu" return kar deta hai. 

# Step 2: Parallel me 2 Keys Mangna (actions.js)

Token milte hi handleLogin Foundation cluster ke 5 saral-nodes (18081..18085) se 2 alag keys mangta hai (notice: abhi Public/Private cluster ya tss-nodes ko touch nahi kiya):

# A. Pehli Key — Normal Wallet Key (alice@saral.test)
# Lookup ya Key Assign (torus.js):
 * Browser Foundation saral-nodes ko ***VerifierLookupRequest***  bhejta hai: "Kya alice@saral.test ka wallet pehle se bana hai?"
 * Agar Alice pehli baar aayi hai: Browser KeyAssign bhejta hai → Foundation saral-nodes apne pre-generated keybuffer me se ek naya keypair Tendermint BFT consensus se Alice ko assign kar dete hain.
 * Agar pehle aayi thi: Nodes uski purani assigned public key bata dete hain.
 
# Commit-Reveal Auth + Share Retrieval (torus.js):
 * Browser ek temporary keypair + token ka hash (blublu) banakar sabhi 5 Foundation nodes ko CommitmentRequest bhejta hai. Kam se kam 4/5 nodes signature dete hain.
 * Phir browser ShareRequest bhejkar nodes se shares mangta hai → kam se kam 3/5 valid shares lekar browser me Lagrange Interpolation se key jodta hai.
 * Aakhir me Metadata Service (:5051) se metadataNonce laakar add karta hai → Alice ka Normal Wallet (0x...) + uski full private key ready!
 * Yeh key TorusKeyring (actions.js) me save ho jaati hai.
 

# Doosri Key — Postbox Key (alice@saral.test:tkey) (tKeyActions.js)
* Isi tarah Frontend Foundation saral-nodes se ek alag key mangta hai jiska ID alice@saral.test:tkey hota hai (dono calls aapas me _localRetrieveLock se ek ke baad ek chalti hain taaki 'blublu' token ka commitment takraye nahi).
* Kyun? Normal Wallet seedha ETH rakhne/bhejne ke liye hota hai, jabki Postbox Key ka kaam aage chal kar TSS Metadata Service (:5051) ke locker ko encrypt/lock/unlock karna hai.