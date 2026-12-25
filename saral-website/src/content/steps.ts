/** "Your key, in pieces" — the four pieces of a Saral wallet. */
export const KEY_PIECES = [
  {
    id: 'login',
    title: 'Login key',
    badge: 'Foundation · 3-of-5',
    color: '#9AD8FF',
    body: 'Derived from your Google or email sign-in by the Foundation cluster. It proves it’s you and unlocks your encrypted wallet data. It is not a wallet key and can never sign a transaction.',
  },
  {
    id: 'share1',
    title: 'Share 1: network share',
    badge: 'F + P + R · 15 nodes',
    color: 'fpr',
    body: 'Three slices: F from Foundation, P from Public and R from Private. Each slice is split again 3-of-5 inside its cluster. To use it, 9 nodes across 3 clusters must agree that you are you.',
  },
  {
    id: 'share2',
    title: 'Share 2: device share',
    badge: 'Your browser',
    color: '#F2FBF6',
    body: 'Created in your browser when you set up your wallet and locked with your Device Factor key. That key never leaves your device.',
  },
  {
    id: 'backup',
    title: 'Backup Factor key',
    badge: 'Your file',
    color: '#B794F6',
    body: 'Unlocks your wallet on a new phone or laptop. Download it as a file and keep it offline. Add more than one if you like, and remove any you no longer trust.',
  },
];

/** Steps shown next to the scroll-scrubbed key anatomy diagram. */
export const ANATOMY_STEPS = [
  { title: 'Three slices, one share', body: 'F, P and R are created by distributed key generation in three separate clusters. Added together they form Share 1, but no node ever holds all of it.' },
  { title: 'Plus your device share', body: 'Your browser creates Share 2 and locks it with a Device Factor key that stays on your device.' },
  { title: 'Or your backup', body: 'On a new device, your Backup Factor key unlocks a share of its own, so losing a phone is not losing your money.' },
  { title: 'Equals a signature, never a key', body: 'Share 1 plus one of your shares can produce a signature through multi-party computation. The full private key is never assembled anywhere.' },
];

/** "How it works" — four steps from sign-in to signature. */
export const HOW_STEPS = [
  {
    n: '01',
    title: 'Sign in',
    body: 'Use Google or a one-time email code. Three of the five Foundation nodes must agree it’s you, then they derive your login key. No wallet is created yet, and nothing can be signed with it.',
    points: ['Google or email OTP', 'Foundation 3-of-5 verifies', 'Login key unlocks encrypted data only'],
  },
  {
    n: '02',
    title: 'Create your wallet',
    body: 'Tap “Create wallet”. All three clusters run distributed key generation to form Share 1 = F + P + R. Your browser creates Share 2 and locks it with your Device Factor key. Your address is calculated from public values only.',
    points: ['Share 1 = F + P + R', 'Share 2 stays on your device', 'Private key never assembled'],
  },
  {
    n: '03',
    title: 'Add a backup',
    body: 'Generate a Backup Factor key. A resharing round (RSS) gives it a share of its own. Download the file and keep it offline, because it is how you get back in on a new device.',
    points: ['One-tap backup file', 'RSS issues a fresh share', 'Add or remove backups any time'],
  },
  {
    n: '04',
    title: 'Send',
    body: 'Your browser and 9 nodes, 3 from each cluster, run 10-party DKLS23 signing. The signature goes on-chain. Your private key never existed in one place, not even for a moment.',
    points: ['Browser + 9 nodes = 10 parties', 'Every cluster checks your login', 'Signature on-chain, key nowhere'],
  },
];
