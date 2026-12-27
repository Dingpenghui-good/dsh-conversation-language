import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
// Use the same Node/Electron-as-node runtime that runs this script (DSH 0.4
// requires Node >= 24.22.3; the Electron runtime is 24.22.3).
const node = process.execPath
const tsdown = resolve(here, 'node_modules/tsdown/dist/run.mjs')

function runStep(label, args, extraEnv = {}) {
  console.log(`\n--- ${label} ---`)
  const result = spawnSync(node, args, {
    cwd: here,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  })
  console.log(`${label} exit: ${result.status}`)
  if (result.status !== 0) {
    console.error(`FAIL: ${label} failed`)
    process.exit(1)
  }
}

// 1. Clean build artifacts
for (const dir of ['lib', 'tests']) {
  const p = resolve(here, dir)
  if (existsSync(p)) rmSync(p, { recursive: true, force: true })
}

// 2. Build Host (ESM + d.ts) and Client (browser CJS registration) bundles.
runStep('tsdown build', [tsdown], { NODE_ENV: 'production' })

// 3. Typecheck against the installed DSH 0.4.0-rc.1 package types.
runStep('tsc --noEmit', [resolve(here, 'node_modules/typescript/bin/tsc'), '--noEmit'])

// 4. Verify lib/ artifacts exist.
console.log('\n--- verifying lib/ artifacts ---')
for (const f of ['index.js', 'index.d.ts', 'client.js']) {
  const p = resolve(here, 'lib', f)
  if (!existsSync(p)) {
    console.error(`FAIL: missing lib/${f}`)
    console.error('lib/ contents:', existsSync(resolve(here, 'lib')) ? readdirSync(resolve(here, 'lib')) : '(dir missing)')
    process.exit(1)
  }
  console.log(`  ✓ lib/${f}`)
}

// 5. Compatibility declaration + dependency alignment.
runStep('engines-check.mjs', [resolve(here, 'engines-check.mjs')])

// 6. Host runtime: real 0.4.0-rc.1 SystemPrompt + ToolsService + NativeToolRegistry.
runStep('runtime-verify.mjs', [resolve(here, 'runtime-verify.mjs')])

// 7. Client artifact structure (0.4 __ModuleLoader__ registration + meta styles).
runStep('client-verify.mjs', [resolve(here, 'client-verify.mjs')])

// 8. Client contract: 0.4 slots / configForms / SettingsFormModel surface.
runStep('contract-test.mjs', [resolve(here, 'contract-test.mjs')])

console.log('\n=== ALL BUILD + VERIFY STEPS PASSED ===')
console.log('lib/index.js (ESM host bundle) ✓')
console.log('lib/index.d.ts (types) ✓')
console.log('lib/client.js (0.4 browser registration + meta stylesheets) ✓')
console.log('tsc --noEmit ✓')
console.log('engines-check.mjs ✓')
console.log('runtime-verify.mjs ✓')
console.log('client-verify.mjs ✓')
console.log('contract-test.mjs ✓')
