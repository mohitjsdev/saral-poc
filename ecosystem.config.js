const path = require('path')

const ROOT = __dirname
const LOG_DIR = path.join(ROOT, '.run', 'pm2')
const ALLOWED_ORIGINS =
  process.env.ALLOWED_ORIGINS || 'http://127.0.0.1:3001,http://localhost:3001'

// 3 clusters x 5 local TSS nodes (Go DKG nodes + Ganache + PG stay in Docker Compose)
const CLUSTERS = [
  { name: 'foundation', prefix: 'local', jrpcBase: 18080, tssBase: 19010 },
  { name: 'public', prefix: 'cat2', jrpcBase: 18180, tssBase: 19110 },
  { name: 'private', prefix: 'cat3', jrpcBase: 18280, tssBase: 19210 },
]

// IMPORTANT:
// - Keep exec_mode: 'fork' and instances: 1 for every TSS node because each node owns
//   an exclusive LevelDB directory (LOCK file) and in-memory Socket.IO/DKLS23 state.
// - Keep kill_timeout >= 10000 so LevelDB and PostgreSQL close cleanly on SIGINT/SIGTERM.
// - For production:
//   1. Serve saral-poc-website/dist via Nginx (omit saral-poc-website from PM2).
//   2. Set NODE_ENV=production in metadata-server/.env with real DATABASE_URL & ALLOWED_ORIGINS.
//   3. Pass TSS_NODE_ENV=production plus per-node TSS_NODE_PRIVATE_KEY, PEER_PUBLIC_KEYS_JSON,
//      ALL_CLUSTER_PEER_PUBKEYS_JSON, ALL_TORUS_JRPC_URLS, ALLOWED_ORIGINS, and DATA_DIR.
const tssApps = CLUSTERS.flatMap((cluster) => {
  const allJrpcUrls = [1, 2, 3, 4, 5]
    .map((i) => `http://127.0.0.1:${cluster.jrpcBase + i}/jrpc`)
    .join(',')

  return [1, 2, 3, 4, 5].map((i) => {
    const appName = `tss-${cluster.name}-${i}`
    return {
      name: appName,
      cwd: path.join(ROOT, 'tss-nodes'),
      script: 'src/server.js',
      exec_mode: 'fork',
      instances: 1,
      watch: false,
      autorestart: true,
      kill_timeout: 10000,
      max_memory_restart: '512M',
      merge_logs: true,
      out_file: path.join(LOG_DIR, `${appName}.out.log`),
      error_file: path.join(LOG_DIR, `${appName}.err.log`),
      env: {
        NODE_ENV: process.env.TSS_NODE_ENV || 'development',
        HOST: process.env.TSS_HOST || '127.0.0.1',
        PORT: cluster.tssBase + i,
        CLUSTER_NAME: cluster.name,
        NODE_INDEX: i,
        TORUS_CONFIG_PREFIX: cluster.prefix,
        TORUS_JRPC_URL: `http://127.0.0.1:${cluster.jrpcBase + i}/jrpc`,
        ALL_TORUS_JRPC_URLS: allJrpcUrls,
        DATA_DIR: path.join(ROOT, '.run', 'tss-nodes', cluster.name),
        ALLOWED_ORIGINS,
      },
    }
  })
})

module.exports = {
  apps: [
    {
      name: 'metadata-server',
      cwd: path.join(ROOT, 'metadata-server'),
      script: 'src/server.js',
      // Load metadata-server/.env as the single source of truth (no env overrides here)
      node_args: '--env-file-if-exists=.env',
      exec_mode: 'fork',
      instances: 1,
      watch: false,
      autorestart: true,
      kill_timeout: 10000,
      max_memory_restart: '512M',
      merge_logs: true,
      out_file: path.join(LOG_DIR, 'metadata-server.out.log'),
      error_file: path.join(LOG_DIR, 'metadata-server.err.log'),
    },
    ...tssApps,
    {
      name: 'saral-poc-website',
      cwd: path.join(ROOT, 'saral-poc-website'),
      script: path.join(
        ROOT,
        'saral-poc-website',
        'node_modules',
        '@vue',
        'cli-service',
        'bin',
        'vue-cli-service.js'
      ),
      args: 'serve',
      exec_mode: 'fork',
      instances: 1,
      watch: false,
      autorestart: true,
      kill_timeout: 10000,
      merge_logs: true,
      out_file: path.join(LOG_DIR, 'saral-poc-website.out.log'),
      error_file: path.join(LOG_DIR, 'saral-poc-website.err.log'),
      env: {
        BROWSER: 'none',
        HOST: process.env.WEB_BIND_HOST || '0.0.0.0',
        VUE_APP_DEV_HOST: process.env.WEB_BIND_HOST || '0.0.0.0',
        PORT: process.env.WEB_PORT || '3001',
      },
    },
  ],
}

