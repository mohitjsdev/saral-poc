export type ClusterId = 'foundation' | 'public' | 'private';

export interface Cluster {
  id: ClusterId;
  name: string;
  letter: 'F' | 'P' | 'R';
  color: string;
  tagline: string;
  summary: string;
  duties: string[];
  /** How the cluster is operated. TEAM TO CONFIRM before launch (see IMPLEMENTATION_PLAN.md §8). */
  operators: string;
}

export const CLUSTERS: Cluster[] = [
  {
    id: 'foundation',
    name: 'Foundation',
    letter: 'F',
    color: '#3DDC97',
    tagline: 'Checks that it’s really you',
    summary:
      'When you sign in with Google or an email code, three of the five Foundation nodes must agree it’s you. Together they derive your login key, which only unlocks your encrypted wallet data and can never move funds. The cluster also holds slice F of your network share.',
    duties: [
      'Verifies your Google or email-OTP sign-in',
      'Derives your login key with a 3-of-5 threshold. It is not a wallet key',
      'Holds slice F of Share 1',
      'Sends 3 nodes to every signature and every key rotation',
    ],
    operators: 'Run by the Saral Foundation under its own on-chain registry.',
  },
  {
    id: 'public',
    name: 'Public',
    letter: 'P',
    color: '#5CC8FF',
    tagline: 'An independent second opinion',
    summary:
      'A separately governed cluster with its own on-chain registry, owner keys and node keys. Before it helps with anything, it checks your login again on its own. It never trusts the Foundation’s word. It holds slice P of your network share.',
    duties: [
      'Verifies your login on its own, every time',
      'Holds slice P of Share 1',
      'Has its own node registry, epochs and owner',
      'Sends 3 nodes to every signature and every key rotation',
    ],
    operators: 'Designed for independent, publicly listed operators.',
  },
  {
    id: 'private',
    name: 'Private',
    letter: 'R',
    color: '#FFB547',
    tagline: 'The third lock',
    summary:
      'A third, separately governed cluster that holds slice R. Even if the other two clusters were combined, they would hold an incomplete share that is mathematically useless without this one.',
    duties: [
      'Verifies your login on its own, every time',
      'Holds slice R of Share 1',
      'Has its own node registry, epochs and owner',
      'Sends 3 nodes to every signature and every key rotation',
    ],
    operators: 'Designed for hardened, privately operated infrastructure.',
  },
];

export const NODE_ENGINES = [
  {
    title: 'DKG engine',
    icon: 'cpu',
    points: [
      'Distributed key generation, so no node ever sees a whole key',
      'Registers on its cluster’s on-chain registry (whitelist + epoch)',
      'Tendermint BFT consensus inside the cluster',
      'Private libp2p mesh for exchanging shares',
      'Proactive secret sharing (PSS) when the node set changes',
    ],
  },
  {
    title: 'TSS signer',
    icon: 'pen',
    points: [
      'DKLS23 threshold ECDSA signing',
      'RSS resharing for adding, removing and refreshing factors',
      'Checks every request for a valid, fresh login signature',
      'Stores only its own share',
      'Encrypts every share it sends to the requester’s one-time key',
    ],
  },
];
