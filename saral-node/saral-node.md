# Q. Sabhi nodes ka internal port same kaise ho sakta hai?
Har Docker container ka apna isolated network namespace hota hai. Isliye sabhi containers internally 18080 use kar sakte hain aur host machine par different ports expose kar sakte hain.

# Ganache ke 4 Main Purposes (Saral me)
1. 3 NodeList Smart Contracts Host karna:
Foundation (0xC362...), Public (0x6dD2...), aur Private (0x9F75...) clusters ke smart contracts yahin deploy hote hain.
2. Nodes & Frontend ko Discovery dena:
Jab koi saral-node ya wallet UI start hota hai, toh woh Ganache se poochhta hai ki Epoch 1 me kaun-kaun se nodes active hain aur unke IP/ports kya hain.
3. 100 Pre-funded Dummy Accounts (Free Test ETH) dena:
Startup par Ganache 100 unlocked test accounts banata hai (har account me test ETH hota hai). Isi se localdeploy 15 nodes ko gas ke liye 5 ETH deta hai, aur hum testing me naye user wallets ko ETH bhej sakte hain.
4. Wallet ETH Transactions Chalana:
Jab user Saral Wallet UI (:3001) se Normal ya TSS wallet se kisi ko ETH transfer karta hai, toh woh transaction Ganache par hi execute aur confirm hota hai.

### "Saral me Ganache Ethereum blockchain ek Decentralized Registry aur ETH Network ka kaam karti hai. Us par 3 clusters (Foundation, Public, Private) ke NodeList contracts deploy hote hain jinme Epoch 1 (n=5, k=3, t=1) aur 15 whitelisted node wallets set rehte hain. Jab har saral-node start hota hai, woh contract par apni whitelist verify karke apna IP aur public key register karta hai, 5/5 peers aate hi libp2p + Tendermint BFT network banata hai, aur pehle se 5 DKG buffer keys ready kar leta hai. Iske upar Metadata PostgreSQL factor data rakhta hai, 15 paired tss-nodes DKLS signing & RSS resharing chalate hain, aur Frontend Ganache contracts se sab nodes discover karke Normal aur TSS wallets orchestrate karta hai." ###

<!-- Saral me Blockchain aur saral-node Kaise Kaam Karte Hain (Complete Flow) -->
# Step 1: Local Blockchain & Smart Contract Setup (Ganache + localdeploy)
* Sabse pehle Docker me local Ethereum blockchain (Ganache :8545) start hoti hai, jo 100 dummy accounts (100 ETH each) banati hai. Iska 2 kaam hai: nodes ki registry (NodeList) host karna aur wallet ke ETH transfers chalana.

# Deploy Nodelist Smart Contract using localdeploy (Manualy)
* Uske baad localdeploy 3 alag NodeList smart contracts (3 alag deployers/owners ke saath(Need a private key for deployment)) Ganache par deploy karta hai — ek Foundation cluster ke liye, ek Public ke liye, aur ek Private ke liye.
* Teeno contracts me Epoch 1 ke rules (n = 5 nodes, k = 3 threshold, t = 1 tolerance) set kiye jaate hain.
* Har node ki config me ek ethprivatekey hoti hai (config.local.1.json) jisse uska unique wallet address banta hai or use Localdeploy vali file me add kiya jata hai. (Foundation ke 5 nodes Ganache dummy accounts [1]–[5] me se hain; Public aur Private ke 10 nodes ko localdeploy gas fees ke liye 5 ETH bhejta hai) — aur in sabhi 15 node addresses ko smart contract me Whitelist kiya jata hai.


# Step 2: 15 saral-node containers start (5 Foundation + 5 Public + 5 Private)

* woh apne-apne 4 config files (foundation.json, public.json, private.json, default.json) padhta hai. Or use Contract Addresss milta hai jis se use pata chalta hai ki uske cluster (contract address) me aur kaun se nodes hain, uski kya role hai.
* Har saral-nodes apni config file se apne cluster ka contract address (nodelistaddress), blockchain URL, aur ethprivatekey padhkar start hote hain.
* Start hote hi har node blockchain contract par check karta hai: "Kya main Epoch 1 me Whitelisted hoon?"
* Whitelist pass hote hi har node gas kharch karke apni live IP:Port aur Public Key blockchain par register (listNode) kar deta hai.


# Step 3: Cluster Formation & Pre-Generated Keys (saral-node ke Andar)

* Har node tab tak wait karta hai jab tak uske cluster ke paanchon (5/5) nodes contract par register na ho jayein.

* 5/5 milte hi har node smart contract se baaki 4 nodes ke IPs aur Public Keys download karke 2 internal networks banata hai:
 - libp2p Mesh: Secret DKG aur PSS shares privately exchange karne ke liye.
 - Tendermint BFT Consensus: Cluster ke 5 nodes ki apni internal shared state chain (bina gas fees ke user -> KeyIndex mappings par agree karne ke liye).

* Phir nodes background me AVSS DKG chalakar pehle se 5 unassigned keys (keybuffer: 5) bana kar rakh lete hain. Har node sirf apna secret share apni LevelDB (torusdb) me store karta hai — poori private key kisi ek node ke paas kabhi nahi hoti.

# Step 4: Baaki System Components Kaise Connect Hote Hain?
* PostgreSQL (:5433) + Metadata Service (:5051): User ke TSS Wallet ke off-chain factor details (factorPubs, encrypted shares, polynomial commitments) store karta hai.
* 15 tss-nodes (19011..19215): Har Go node ke saath 1-to-1 paired Node.js + DKLS WASM workers. Ye startup par Ganache se baat nahi karte — sirf config files se apne cluster ke 5 saral-node public keys & JRPC URLs padhkar DKLS transaction signing aur RSS resharing ke liye ready rehte hain.
* Frontend (saral-website :3001 + tkey SDK): User ka browser start hote hi Ganache ke 3 NodeList contracts padhkar sabhi 15 saral-nodes aur 15 tss-nodes ke endpoints discover karta hai:
  - Normal Wallet sirf Foundation saral-nodes se shares lekar browser me key banata hai.
  - TSS Wallet teeno clusters (Foundation + Public + Private) ke saral-nodes se Share 1 + auth commitments leta hai aur 9 tss-nodes + browser milkar bina private key banaye signature banakar transaction Ganache par bhejte hain.