export interface Faq {
  q: string;
  a: string;
}

export const FAQS: Faq[] = [
  {
    q: 'Is Saral a custodial wallet?',
    a: 'No. Saral’s nodes only ever hold Share 1, the network share. Moving funds also needs your share, which is unlocked by a factor that only you have. Even if all 15 nodes worked together, they could not sign a transaction.',
  },
  {
    q: 'Where is my private key stored?',
    a: 'Nowhere as a whole. It exists as pieces: Share 1 across 15 nodes in 3 clusters, and your share, unlocked by your Device or Backup Factor key. Transactions are signed with multi-party computation, so the full key is never assembled on our servers or in your browser.',
  },
  {
    q: 'What happens if I lose my phone?',
    a: 'Sign in on any new device and enter your Backup Factor key. You’re back in, with the same address and balance. Then remove the lost device’s factor in Settings. Saral reshares your keys (RSS), so the old device’s share stops working.',
  },
  {
    q: 'What if I lose my phone and my Backup Factor key?',
    a: 'Then no one can recover the wallet, including Saral. That is the price of being non-custodial: we can never move your funds, so we can’t restore them either. Keep your backup file offline, ideally in two places, and add a second backup factor if you want extra safety.',
  },
  {
    q: 'Why do I sign in with Google or email?',
    a: 'Your sign-in proves to each cluster that it’s you, and lets the Foundation cluster derive your login key, which unlocks your encrypted wallet data. It is not your wallet key. Someone who steals your Google account still can’t move funds without one of your factors.',
  },
  {
    q: 'What are Share 1 and Share 2?',
    a: 'Share 1 is the network share: F + P + R, three slices held by the Foundation, Public and Private clusters. Share 2 is your device share, created in your browser and locked with your Device Factor key. A signature needs Share 1 and one of your shares together, inside a multi-party computation.',
  },
  {
    q: 'What is a factor key?',
    a: 'A key that unlocks one of your shares. Your Device Factor key is created automatically and stays in your browser. Your Backup Factor key is one you download and keep safe. You can add more factors and remove any you no longer trust.',
  },
  {
    q: 'Why 15 nodes in 3 clusters?',
    a: 'Three separately governed clusters mean no single organisation ever holds Share 1. Five nodes per cluster with a 3-of-5 threshold mean each cluster keeps working if 2 nodes are down, and learns nothing if fewer than 3 are compromised.',
  },
  {
    q: 'What does “Share 1 = F + P + R” mean?',
    a: 'Your network share is the sum of three slices. F comes from Foundation, P from Public and R from Private. Each slice is split 3-of-5 again inside its own cluster, so using Share 1 needs 3 nodes from every cluster, 9 nodes in total, and each of them checks your login.',
  },
  {
    q: 'What is key rotation (RSS)?',
    a: 'Resharing. Your device and the network generate fresh shares of the same key. Old shares stop working, while your address and balance stay exactly the same. It happens when you add or remove a factor, or tap “Refresh shares”.',
  },
  {
    q: 'If a node is hacked, do I need to do anything?',
    a: 'No. One hacked node holds a single share of one slice, which reveals nothing. The cluster replaces the node in a new on-chain epoch and re-shares every key with proactive secret sharing (PSS), so the stolen share becomes worthless.',
  },
  {
    q: 'Can Saral employees see or move my funds?',
    a: 'No. Employees could at most reach the nodes they operate, and even the entire network holds only Share 1. Without your share, signing is mathematically impossible. Your balances are public on the blockchain, as they are for every wallet.',
  },
  {
    q: 'What if someone forces me to unlock my wallet?',
    a: 'Your safety comes first. No technology can stop a forced unlock in the moment. Afterwards, from a safe place, sign in on a trusted device with your Backup Factor key, remove the compromised device’s factor and refresh your shares. Everything the attacker copied stops working. Never carry your backup key with you.',
  },
  {
    q: 'Is Saral quantum-safe?',
    a: 'Partly, and we’ll be precise. The threshold secret sharing that protects your key pieces is information-theoretically secure, so quantum computers can’t shortcut it. Hybrid post-quantum TLS and post-quantum share encryption are what we’re building next. On-chain signatures on MST, Ethereum and BNB Chain use ECDSA, which depends on the chains adopting post-quantum accounts.',
  },
  {
    q: 'Which networks does Saral support?',
    a: 'MST Mainnet by default, plus Ethereum and BNB Smart Chain, with their testnets for developers.',
  },
  {
    q: 'What happens if Saral’s nodes go offline?',
    a: 'Each cluster keeps working with any 3 of its 5 nodes, and the wallet picks healthy nodes automatically. If a whole cluster were down, signing would pause until it returns. Your funds stay on-chain at your address the entire time.',
  },
];
