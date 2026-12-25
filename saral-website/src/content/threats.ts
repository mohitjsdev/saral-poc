import type { ClusterId } from './clusters';

export type Outcome = 'safe' | 'contained' | 'risk';

export interface ThreatViz {
  /** Hacked node indexes (0–4) per cluster. */
  nodes?: Partial<Record<ClusterId, number[]>>;
  /** Offline node indexes (0–4) per cluster. */
  offline?: Partial<Record<ClusterId, number[]>>;
  login?: boolean;
  device?: boolean;
  backup?: boolean;
  metadata?: boolean;
  wire?: boolean;
  /** The user is coerced, so both locks are opened by force. */
  forced?: boolean;
}

export interface Threat {
  id: string;
  category: 'Infrastructure' | 'Account' | 'Device' | 'Network' | 'Physical';
  icon: string;
  title: string;
  gets: string;
  why: string;
  outcome: Outcome;
  outcomeLabel: string;
  saral: string[];
  you: string;
  viz: ThreatViz;
}

export const THREATS: Threat[] = [
  {
    id: 'one-node',
    category: 'Infrastructure',
    icon: 'server',
    title: 'One node gets hacked',
    gets: 'One share of one cluster’s slice (1 of 5).',
    why: 'Below the 3-of-5 threshold, a share reveals nothing at all, and that is a mathematical guarantee rather than a practical one. Both locks still hold.',
    outcome: 'safe',
    outcomeLabel: 'Funds safe',
    saral: [
      'The node is removed from its cluster’s on-chain registry at the next epoch.',
      'Proactive secret sharing (PSS) re-shares every key to the new node set.',
      'The stolen share no longer matches anything. It is worthless.',
    ],
    you: 'Nothing. You won’t even notice.',
    viz: { nodes: { foundation: [2] } },
  },
  {
    id: 'six-nodes',
    category: 'Infrastructure',
    icon: 'servers',
    title: 'Six nodes are hacked, two in every cluster',
    gets: '2 of 5 shares in each cluster.',
    why: 'Still below the threshold everywhere, so the attacker learns nothing. The 3 untouched nodes in each cluster keep your wallet working.',
    outcome: 'safe',
    outcomeLabel: 'Funds safe',
    saral: [
      'Compromised nodes are rotated out under a new on-chain epoch.',
      'PSS moves every share to fresh nodes, and old shares stop working.',
    ],
    you: 'Nothing.',
    viz: { nodes: { foundation: [0, 3], public: [1, 4], private: [0, 2] } },
  },
  {
    id: 'cluster-falls',
    category: 'Infrastructure',
    icon: 'layers',
    title: 'An entire cluster is breached',
    gets: 'All 5 shares of one cluster, which is enough to rebuild one slice (say, P).',
    why: 'One slice is a third of Share 1. Without F and R, which are held by two separately governed clusters, and without your factor, it is useless.',
    outcome: 'safe',
    outcomeLabel: 'Funds safe',
    saral: [
      'The cluster rotates its operators and node keys under a new epoch.',
      'Wallets are prompted to refresh. RSS moves you to a brand-new network share (new F, P and R).',
      'The leaked slice no longer belongs to any wallet.',
    ],
    you: 'Tap “Refresh shares” when the app asks. Your address stays the same.',
    viz: { nodes: { public: [0, 1, 2, 3, 4] } },
  },
  {
    id: 'all-nodes',
    category: 'Infrastructure',
    icon: 'users',
    title: 'Every Saral node turns against you',
    gets: 'All 15 nodes, and with them the whole of Share 1.',
    why: 'Share 1 alone cannot sign. Your share lives on your side (device or backup), and without it a signature is mathematically impossible. That is what non-custodial means.',
    outcome: 'safe',
    outcomeLabel: 'Funds safe',
    saral: [
      'Clusters have separate owners, registries and operators, so collusion across all three is the hardest attack there is.',
      'Even then, Lock A (your factor) holds.',
    ],
    you: 'Nothing can be signed without you.',
    viz: { nodes: { foundation: [0, 1, 2, 3, 4], public: [0, 1, 2, 3, 4], private: [0, 1, 2, 3, 4] } },
  },
  {
    id: 'offline',
    category: 'Infrastructure',
    icon: 'wifi-off',
    title: 'Nodes go offline',
    gets: 'An outage: up to 2 nodes per cluster are down.',
    why: 'Each cluster only needs 3 of its 5 nodes. The wallet health-checks every node and automatically picks ones that respond.',
    outcome: 'safe',
    outcomeLabel: 'Keeps working',
    saral: [
      'Health checks route requests around offline nodes.',
      'Your funds stay on-chain under your address while nodes recover. Nothing is lost.',
    ],
    you: 'Nothing.',
    viz: { offline: { foundation: [1, 4], public: [2], private: [0, 3] } },
  },
  {
    id: 'google',
    category: 'Account',
    icon: 'user-x',
    title: 'Your Google or email account is hacked',
    gets: 'Your login. The nodes will believe they are talking to you.',
    why: 'Lock B opens, but Lock A doesn’t. Moving funds also needs one of your factors, which lives on your device or in your backup file. On a new device, the wallet asks for your Backup Factor key and stops there.',
    outcome: 'safe',
    outcomeLabel: 'Funds safe',
    saral: [
      'Every cluster checks the login on its own, but a login alone never signs anything.',
      'Wallet sessions auto-lock when idle and expire on a hard timer.',
    ],
    you: 'Recover the account with your provider and turn on 2-step verification. Then refresh your shares from your device.',
    viz: { login: true },
  },
  {
    id: 'device',
    category: 'Device',
    icon: 'smartphone',
    title: 'Your phone or laptop is stolen',
    gets: 'Your Device Factor key, stored in that browser.',
    why: 'Lock A opens, but Lock B doesn’t. Without your login, no cluster will sign, and an open wallet session locks itself when idle.',
    outcome: 'contained',
    outcomeLabel: 'Contained, then rotate',
    saral: [
      'Sign in on any new device with your Backup Factor key.',
      'Remove the stolen device’s factor in Settings.',
      'RSS refreshes your shares, so the stolen share is now worthless.',
    ],
    you: 'Lock your device screen and keep your Backup Factor key somewhere else.',
    viz: { device: true },
  },
  {
    id: 'backup',
    category: 'Device',
    icon: 'file-key',
    title: 'Your backup factor key leaks',
    gets: 'Your Backup Factor key, for example a copied file.',
    why: 'Same as a stolen device: without your login it is useless.',
    outcome: 'contained',
    outcomeLabel: 'Contained, then rotate',
    saral: [
      'Create a new backup factor and download it.',
      'Delete the leaked factor. RSS makes it worthless.',
    ],
    you: 'Store backups offline, ideally in two separate places.',
    viz: { backup: true },
  },
  {
    id: 'metadata',
    category: 'Infrastructure',
    icon: 'database',
    title: 'Saral’s database is breached',
    gets: 'Encrypted share envelopes and public commitments.',
    why: 'Envelopes are encrypted to your factor keys, so they are unreadable without them. The metadata service never sees a key or a share in the clear.',
    outcome: 'safe',
    outcomeLabel: 'Funds safe',
    saral: [
      'Every write must carry a fresh signature and expires quickly, so old requests can’t be replayed.',
      'The metadata API is rate-limited.',
    ],
    you: 'Nothing.',
    viz: { metadata: true },
  },
  {
    id: 'wire',
    category: 'Network',
    icon: 'radio',
    title: 'Someone intercepts your traffic',
    gets: 'Encrypted packets.',
    why: 'Each share travels encrypted to a fresh one-time key that your browser commits to for that request. Node signatures expire within minutes, so replayed messages are rejected.',
    outcome: 'safe',
    outcomeLabel: 'Funds safe',
    saral: [
      'One-time encryption keys for every request.',
      'TLS on every endpoint, plus short-lived node signatures.',
    ],
    you: 'Nothing.',
    viz: { wire: true },
  },
  {
    id: 'phishing',
    category: 'Account',
    icon: 'fish',
    title: 'A fake Saral site tries to trick you',
    gets: 'Whatever you type into it.',
    why: 'Google sign-in for Saral only works on Saral’s registered domains, and nodes only answer approved origins. The one thing to guard is your Backup Factor key: Saral never asks for it outside the wallet’s recovery screen.',
    outcome: 'contained',
    outcomeLabel: 'Stay alert',
    saral: [
      'Sign-in is bound to Saral’s domains.',
      'Nodes reject requests from unknown origins.',
    ],
    you: 'Bookmark the official wallet URL. Never paste your Backup Factor key anywhere else.',
    viz: { backup: true },
  },
  {
    id: 'coercion',
    category: 'Physical',
    icon: 'alert',
    title: 'Someone forces you, even at gunpoint',
    gets: 'Whatever they force you to approve in that moment.',
    why: 'No technology can stop a person being forced to unlock their own phone, and we won’t pretend otherwise. What Saral changes: there is no seed phrase to hand over that gives permanent control, and anything copied can be made worthless afterwards.',
    outcome: 'risk',
    outcomeLabel: 'Your safety first, then rotate',
    saral: [
      'Once you are safe, sign in on a trusted device with your Backup Factor key.',
      'Remove the coerced device’s factor and refresh your shares (RSS).',
      'Everything the attacker copied (device data, sessions, the old share) stops working. Your address stays the same.',
    ],
    you: 'Never carry your Backup Factor key with you. Keep it at home, in a safe, or with someone you trust.',
    viz: { device: true, login: true, forced: true },
  },
];
