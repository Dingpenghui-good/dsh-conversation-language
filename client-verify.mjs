/**
 * Client artifact structure verification for DSH 0.4.0-rc.1.
 *
 * The 0.4 Web shell registers a lazy module with
 * `window.__ModuleLoader__.load({ id, factory, meta })`; compiled CSS lives in
 * `meta().stylesheets` and is installed by the renderer, not by the factory.
 * Cross-plugin client imports use the `/client` package specifiers and run on
 * React 19.
 */
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('lib/client.js', import.meta.url), 'utf8')
const failures = []
function check(label, ok, extra) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? `  (${extra})` : ''}`)
  if (!ok) failures.push(label)
}

const registrations = []
globalThis.window = globalThis
globalThis.__ModuleLoader__ = { mode: 'live', load(registration) { registrations.push(registration) } }
new Function(src)()
const registration = registrations[0]

check('registers exactly one module under the package id',
  registrations.length === 1 && registration?.id === '@dingpenghui/dsh-conversation-language',
  `${registrations.length} registration(s)`)
check('registration carries a factory', typeof registration?.factory === 'function')

const meta = typeof registration?.meta === 'function' ? registration.meta() : undefined
const sheet = meta?.stylesheets?.['src/client/PluginDetailPage.module.css']
check('meta() carries the compiled stylesheet descriptor',
  sheet !== undefined && typeof sheet.text === 'function')
const css = typeof sheet?.text === 'function' ? sheet.text({ asset: (ref) => ref }) : ''
check('stylesheet text is non-empty and uses host theme tokens',
  css.length > 50 && css.includes('var(--dsw-alias-'), `${css.length} chars`)
check('no legacy factory-time style injection', !src.includes('data-plugin-css'))

check('uses /client platform specifiers',
  src.includes('require("@deepseek-ai/dsh-client-ui-primitives/client")'))
check('does not require host-only or removed packages',
  !/require\("@deepseek-ai\/(dsh-system-prompt|dsh-tools|dsh-settings|dsh-client-store)/.test(src))
check('React 19 platform modules stay external (no bundled React)',
  !src.includes('react.production') && src.includes('require("react/jsx-runtime")'))

let loaded
const required = []
registration?.factory((name) => {
  required.push(name)
  if (name === 'react') return {}
  if (name === 'react/jsx-runtime') return { jsx: () => ({}), jsxs: () => ({}), Fragment: Symbol('fragment') }
  if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return {}
  throw new Error('unexpected external: ' + name)
})
loaded = required.length > 0

check('factory resolves React 19 + ui-primitives/client only',
  loaded && required.includes('react/jsx-runtime')
  && required.includes('@deepseek-ai/dsh-client-ui-primitives/client'),
  JSON.stringify(required))

if (failures.length > 0) {
  console.error('\nFAILURES:', failures.join(' | '))
  process.exit(1)
}
console.log('\nAll client structure checks passed.')
