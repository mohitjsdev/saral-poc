/**
 * Quantum section copy.
 * Claims policy: never say "quantum-proof". See IMPLEMENTATION_PLAN.md §3.
 * TEAM TO CONFIRM the timeline for the "next" items before launch.
 */
export const QUANTUM_COLUMNS = [
  {
    id: 'today',
    status: 'Quantum-safe today',
    tone: 'ok',
    items: [
      {
        title: 'Threshold secret sharing',
        body: 'Each cluster splits its slice with Shamir’s scheme (3-of-5). Below the threshold every possible secret is equally likely, so a quantum computer has nothing to calculate.',
      },
      {
        title: 'No whole key to harvest',
        body: 'There is no seed phrase, key file or server holding your complete key, because it is never assembled. Nothing complete can be stolen now and cracked later.',
      },
      {
        title: 'Shares that expire',
        body: 'Resharing (RSS) and node rotation (PSS) replace shares over time. Old shares don’t combine with new ones, so an attacker must capture enough shares from the same round.',
      },
    ],
  },
  {
    id: 'next',
    status: 'Building next',
    tone: 'info',
    items: [
      {
        title: 'Hybrid post-quantum TLS',
        body: 'X25519 + ML-KEM-768 (NIST FIPS 203) key exchange on every connection between the wallet and the nodes.',
      },
      {
        title: 'Post-quantum share envelopes',
        body: 'ML-KEM wrapping for shares in transit and at rest, so traffic recorded today stays sealed.',
      },
      {
        title: 'Post-quantum node identity',
        body: 'ML-DSA (NIST FIPS 204) signatures for node attestations and registry updates.',
      },
      {
        title: 'Upgrades by rotation',
        body: 'Saral can reshare without changing your address, so a new encryption scheme arrives as a key rotation, not a migration.',
      },
    ],
  },
  {
    id: 'chain',
    status: 'Depends on the blockchain',
    tone: 'warn',
    items: [
      {
        title: 'On-chain signatures',
        body: 'MST, Ethereum and BNB Smart Chain verify secp256k1 ECDSA signatures. A large enough quantum computer could one day break ECDSA, for every wallet on these chains and not just Saral.',
      },
      {
        title: 'Ready to move',
        body: 'When these chains adopt post-quantum accounts, Saral is designed to rotate you onto them without seed phrases or manual key exports.',
      },
    ],
  },
];
