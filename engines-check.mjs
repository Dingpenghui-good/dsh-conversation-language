/**
 * DSH 兼容性声明回归检查（DSH 0.4.0-rc.1 起）。
 *
 * 目的：确保本包把 `engines.dsh` 声明在已验证的 0.4.x 线上，并且 peer /
 * dev 依赖与当前 DSH 0.4.0-rc.1 的包版本对齐。
 *
 * 背景：DSH 在插件清单里没有 `engines.dsh` 时会退回检查 `@deepseek-ai/dsh-*`
 * 的 `peerDependencies`，判定式为
 * `semver.satisfies(runtime, range, { includePrerelease: true })`。
 * 声明 `engines.dsh` 后，兼容范围由它**单独**决定。
 *
 * 无外部依赖：内置一个够用的 semver 比较器（含 `^` 区间），避免检查脚本
 * 本身需要装包。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8').replace(/^\uFEFF/, ''))

/** 本次适配并验证过的 DSH 运行版本。 */
const VERIFIED_DSH = '0.4.0-rc.1'

/** 解析 `X.Y.Z[-pre]`。 */
function parse(text) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(text.trim())
  if (m === null) return null
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] === undefined ? [] : m[4].split('.') }
}

/** 按 SemVer 优先级比较两个已解析版本。 */
function compare(a, b) {
  for (const key of ['major', 'minor', 'patch']) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1
  }
  if (a.pre.length === 0 || b.pre.length === 0) {
    return a.pre.length === b.pre.length ? 0 : (a.pre.length === 0 ? 1 : -1)
  }
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i]
    const y = b.pre[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const nx = /^\d+$/.test(x)
    const ny = /^\d+$/.test(y)
    if (nx && ny && +x !== +y) return +x < +y ? -1 : 1
    if (nx !== ny) return nx ? -1 : 1
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

/** `^X.Y.Z[-pre]` 的上界（不含）。 */
function caretUpper(bound) {
  if (bound.major > 0) return `${bound.major + 1}.0.0-0`
  if (bound.minor > 0) return `0.${bound.minor + 1}.0-0`
  return `0.0.${bound.patch + 1}-0`
}

/** 判定 version 是否满足 `^X.Y.Z[-pre]` 或空格分隔的比较器集合。 */
function satisfies(version, range) {
  const target = parse(version)
  if (target === null) return false
  const trimmed = range.trim()
  if (trimmed.startsWith('^')) {
    const lower = parse(trimmed.slice(1))
    if (lower === null) return false
    return compare(target, lower) >= 0 && compare(target, parse(caretUpper(lower))) < 0
  }
  return trimmed.split(/\s+/).filter(Boolean).every((part) => {
    const m = /^(>=|<=|>|<|=)?(.+)$/.exec(part)
    const bound = parse(m[2])
    if (bound === null) return false
    const delta = compare(target, bound)
    switch (m[1] ?? '=') {
      case '>=': return delta >= 0
      case '<=': return delta <= 0
      case '>': return delta > 0
      case '<': return delta < 0
      default: return delta === 0
    }
  })
}

// 1) 必须声明 engines.dsh —— 它是唯一的兼容性来源
assert.equal(
  typeof manifest.engines?.dsh,
  'string',
  'package.json must declare engines.dsh so the DSH install gate reads one authoritative range',
)
const range = manifest.engines.dsh

// 2) 当前运行版本必须在区间内；同一 0.4 线内的后续补丁版本也放行
for (const runtime of [VERIFIED_DSH, '0.4.0-rc.2', '0.4.0', '0.4.1']) {
  assert.ok(satisfies(runtime, range), `engines.dsh must admit dsh ${runtime}, got ${range}`)
}

// 3) 未验证的版本线必须被拒绝：0.3.x 及更早的契约已不兼容，0.5.0 起未验证
for (const runtime of ['0.5.0-0', '0.5.0', '0.3.0', '0.1.7', '0.2.2-rc.3', '0.2.0-rc.1']) {
  assert.ok(!satisfies(runtime, range), `engines.dsh must reject dsh ${runtime}`)
}

// 4) peer / dev 依赖必须与 DSH 0.4.0-rc.1 的包树对齐，避免装到 0.2.x 的旧 SDK
const dshPackages = [
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-plugin-manager',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-renderer',
  '@deepseek-ai/dsh-client-ui-settings',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-settings',
  '@deepseek-ai/dsh-system-prompt',
  '@deepseek-ai/dsh-tools',
]
for (const pkg of dshPackages) {
  assert.equal(manifest.devDependencies?.[pkg], VERIFIED_DSH, `devDependencies[${pkg}] must pin ${VERIFIED_DSH}`)
  assert.ok(
    typeof manifest.peerDependencies?.[pkg] === 'string' && satisfies(VERIFIED_DSH, manifest.peerDependencies[pkg]),
    `peerDependencies[${pkg}] must admit ${VERIFIED_DSH}`,
  )
}
assert.equal(manifest.peerDependencies?.['@deepseek-ai/cordis'], '~4.3.0')
assert.equal(manifest.devDependencies?.['@deepseek-ai/cordis'], '~4.3.0')
assert.equal(manifest.peerDependencies?.['@deepseek-ai/schemastery'], '~3.21.0')
assert.equal(manifest.peerDependencies?.react, '^19.3.1')
assert.equal(manifest.devDependencies?.react, '^19.3.1')
assert.ok(manifest.devDependencies?.['@types/react']?.startsWith('~19.3'), '@types/react must be ~19.3')

// 5) dsh.client.inject 不应再列出已不是动态包行的 dsh-client-store
assert.ok(
  !(manifest.dsh?.client?.inject ?? []).includes('@deepseek-ai/dsh-client-store'),
  'dsh.client.inject must not list @deepseek-ai/dsh-client-store (static table module, not a client row)',
)

console.log(`OK compatibility declaration checks passed (engines.dsh = ${range})`)
