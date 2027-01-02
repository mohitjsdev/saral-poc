import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const distDir = path.join(root, 'dist')
const typecheckOnly = process.argv.includes('--typecheck-only')

function resolveBin(name) {
  const local = path.join(root, 'node_modules', '.bin', name)
  if (fs.existsSync(local)) return local
  const repoTkey = path.resolve(root, '..', 'tkey', 'node_modules', '.bin', name)
  if (fs.existsSync(repoTkey)) return repoTkey
  return name
}

const tscBin = resolveBin('tsc')
const rolldownBin = resolveBin('rolldown')

if (typecheckOnly) {
  execFileSync(tscBin, ['-p', path.join(root, 'tsconfig.json'), '--noEmit'], { stdio: 'inherit' })
  console.log('Typecheck passed.')
  process.exit(0)
}

fs.rmSync(distDir, { recursive: true, force: true })

// 1. Emit strict ES2022 declarations
execFileSync(
  tscBin,
  [
    '-p',
    path.join(root, 'tsconfig.json'),
    '--emitDeclarationOnly',
    '--outDir',
    path.join(distDir, 'types'),
  ],
  { stdio: 'inherit' }
)

// 2. Emit ESM output
execFileSync(
  tscBin,
  [
    '-p',
    path.join(root, 'tsconfig.json'),
    '--declaration',
    'false',
    '--module',
    'ESNext',
    '--outDir',
    path.join(distDir, 'esm'),
  ],
  { stdio: 'inherit' }
)

// 3. Emit CJS output via rolldown (zero node10 deprecation warnings, single bundled entry)
if (fs.existsSync(rolldownBin)) {
  const cjsDir = path.join(distDir, 'cjs')
  const browserDir = path.join(distDir, 'browser')
  fs.mkdirSync(cjsDir, { recursive: true })
  fs.mkdirSync(browserDir, { recursive: true })
  fs.writeFileSync(path.join(cjsDir, 'package.json'), JSON.stringify({ type: 'commonjs' }, null, 2))
  execFileSync(
    rolldownBin,
    [
      path.join(distDir, 'esm', 'index.js'),
      '--format',
      'cjs',
      '--file',
      path.join(cjsDir, 'index.cjs'),
    ],
    { stdio: 'inherit' }
  )
  execFileSync(
    rolldownBin,
    [
      path.join(distDir, 'esm', 'index.js'),
      '--format',
      'iife',
      '--name',
      'SaralEmbedSDK',
      '--file',
      path.join(browserDir, 'saral-embed.global.js'),
    ],
    { stdio: 'inherit' }
  )
} else {
  const cjsDir = path.join(distDir, 'cjs')
  fs.mkdirSync(cjsDir, { recursive: true })
  execFileSync(
    tscBin,
    ['-p', path.join(root, 'tsconfig.json'), '--declaration', 'false', '--module', 'CommonJS', '--outDir', cjsDir],
    { stdio: 'inherit' }
  )
  fs.writeFileSync(path.join(cjsDir, 'package.json'), JSON.stringify({ type: 'commonjs' }, null, 2))
  fs.copyFileSync(path.join(cjsDir, 'index.js'), path.join(cjsDir, 'index.cjs'))
}

console.log('Built @saral/embed successfully.')
