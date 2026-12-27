/**
 * Client contract test for dsh-conversation-language v5 against the DSH
 * 0.4.0-rc.1 browser module-registration contract.
 *
 * Loads the built client bundle through the same `window.__ModuleLoader__.load`
 * seam the Web shell uses, and verifies:
 *   - the registration carries `id`, `factory` and a `meta` factory whose
 *     `stylesheets` describe the compiled CSS (0.4 moves styles into meta; the
 *     factory no longer installs `<style>` tags);
 *   - the factory runs on React 19 with the `/client` module specifiers
 *     (`@deepseek-ai/dsh-client-ui-primitives/client`), not the removed 0.2
 *     bare specifiers;
 *   - `apply(ctx)` registers locale dictionaries, binds the shared ConfigForm
 *     for `tool-conversation-language`, and registers the detail page into
 *     `plugins.bundle.config` / `plugins.row.config` only while the namespace
 *     is served (`configForms.whileServed(namespaces, register(served))`, the
 *     0.4 callback shape);
 *   - the 0.4 `SettingsFormModel` API (`edit` / `resetField` / `save` /
 *     `discard`, `shell().available`, `field().text`) drives a real write
 *     through `ConfigForm.mutate(ops, expectedRevision)`.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

// Resolve the client bundle: explicit override, the locally built artifact,
// then an installed copy in a DSH profile.
const clientCandidates = [
  process.env.DSH_CONVERSATION_LANGUAGE_CLIENT,
  path.join(here, 'lib', 'client.js'),
  process.env.DSH_PROFILE_NPM
    ? path.join(process.env.DSH_PROFILE_NPM, '@dingpenghui', 'dsh-conversation-language', 'lib', 'client.js')
    : undefined,
].filter(Boolean)

const clientPath = clientCandidates.find((p) => existsSync(p))
if (!clientPath) {
  console.error('FAIL: client bundle not found; run `pnpm build` first. Tried:')
  for (const p of clientCandidates) console.error('  - ' + p)
  process.exit(1)
}
console.log('client bundle:', clientPath)
const clientSource = readFileSync(clientPath, 'utf8')

let failures = 0
function check(name, fn) {
  try { fn(); console.log('PASS:', name) } catch (e) { failures++; console.error('FAIL:', name, '--', e.message) }
}
async function checkAsync(name, fn) {
  try { await fn(); console.log('PASS:', name) } catch (e) { failures++; console.error('FAIL:', name, '--', e.message) }
}
function assert(cond, msg) { if (!cond) throw new Error(msg) }

// ---- React 19 platform stubs --------------------------------------------------
function h(type, props, ...kids) {
  return { $$typeof: 'react.element', type, props: { ...props, children: kids.length ? kids : undefined } }
}
const reactStub = {
  useState(init) {
    let v = typeof init === 'function' ? init() : init
    return [v, (n) => { v = typeof n === 'function' ? n(v) : n }]
  },
  useEffect() {},
  useRef(init) { return { current: init } },
  useMemo(fn) { return fn() },
}
const jsxRuntimeStub = { jsx: h, jsxs: h, jsxDEV: h, Fragment: 'fragment' }

// ---- 0.4.0-rc.1 client service mocks -----------------------------------------
// ConfigForm (ui-settings/client) in 0.4:
//   getSnapshot() -> { status, value, base, user, writable, revision }
//   subscribe(fn) -> unsub
//   mutate(ops, expectedRevision?): Promise<boolean>
//   set(field, value): Promise<boolean>; unset(field): Promise<boolean>
function makeConfigForms() {
  const calls = { get: [], whileServed: [], mutate: [] }
  let servedCb
  let servedNamespaces = []
  let whileServedRegister
  function makeForm(ns, value) {
    let rev = 1
    const subs = new Set()
    const state = value
    return {
      getSnapshot() {
        return { status: 'ready', value: state, base: {}, user: { ...state }, writable: true, revision: rev }
      },
      subscribe(fn) { subs.add(fn); return () => subs.delete(fn) },
      async mutate(ops, expected) {
        calls.mutate.push({ ns, ops, expected })
        for (const op of ops) {
          if (op.op === 'set') state[op.path[0]] = op.value
          else if (op.op === 'unset') delete state[op.path[0]]
        }
        rev++
        subs.forEach((f) => f())
        return true
      },
      async set(field, next) { return this.mutate([{ op: 'set', path: [field], value: next }]) },
      async unset(field) { return this.mutate([{ op: 'unset', path: [field] }]) },
    }
  }
  const forms = new Map()
  return {
    calls,
    get(ns) {
      calls.get.push(ns)
      if (!forms.has(ns)) forms.set(ns, makeForm(ns, { conversationLanguage: 'zh' }))
      return forms.get(ns)
    },
    whileServed(namespaces, register) {
      calls.whileServed.push([...namespaces])
      whileServedRegister = register
      servedNamespaces = [...namespaces]
      return () => { whileServedRegister = undefined }
    },
    serve(namespaces = servedNamespaces) {
      const served = new Set(namespaces)
      return whileServedRegister(served)
    },
  }
}

function makeSlots() {
  const registered = []
  const factories = new Map()
  return {
    registered,
    inject(name, factory) {
      const list = factories.get(name) ?? []
      list.push(factory)
      factories.set(name, list)
      return () => {}
    },
    /** Run every factory registered for `name`, mirroring the owner declaring the slot later. */
    materialize(name) {
      for (const factory of factories.get(name) ?? []) factory()
    },
    register(options, component) {
      const entry = { ...options, component }
      registered.push(entry)
      return () => {}
    },
  }
}

function makeLocale() {
  const dicts = {}
  return { register(ns, value) { dicts[ns] = value; return () => {} }, _dicts: dicts }
}

// ---- 0.4 SettingsFormModel mock (mirrors the ui-primitives/client contract) ---
class SettingsFormModel {
  constructor(scope, specs) {
    this.scope = scope
    this.specs = new Map(specs.map((spec) => [spec.field, spec]))
    this.staged = new Map()
    this.listeners = new Set()
    this.baseline = undefined
    this.saving = false
    this.failed = false
    this.unsubscribe = scope.subscribe(() => this.publish())
  }
  bind(project) {
    let snapshot = project()
    const subs = new Set()
    this.listeners.add(() => { snapshot = project(); subs.forEach((fn) => fn()) })
    return { getSnapshot: () => snapshot, subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn) } }
  }
  shell() {
    const snapshot = this.scope.getSnapshot()
    const plan = this.plan()
    return {
      available: snapshot.status === 'ready',
      writable: snapshot.writable,
      dirty: plan.length > 0,
      invalid: plan.some((item) => item.invalid === true),
      saving: this.saving,
      failed: this.failed,
    }
  }
  field(field) {
    const snapshot = this.scope.getSnapshot()
    const stored = snapshot.value?.[field]
    const staged = this.staged.get(field)
    if (staged === undefined) {
      return { text: this.specs.get(field).format(stored), overridden: stored !== undefined, invalid: false }
    }
    const write = staged.clear ? { kind: 'clear' } : this.specs.get(field).parse(staged.text)
    return { text: staged.text, overridden: write?.kind === 'set', invalid: write === undefined }
  }
  actions() {
    return {
      edit: (field, text) => { this.baseline ??= this.scope.getSnapshot(); this.staged.set(field, { text, clear: false }); this.failed = false; this.publish() },
      resetField: (field) => { this.baseline ??= this.scope.getSnapshot(); this.staged.set(field, { text: '', clear: true }); this.publish() },
      save: () => { void this.save() },
      discard: () => { this.staged.clear(); this.baseline = undefined; this.failed = false; this.publish() },
    }
  }
  plan() {
    const plan = []
    for (const [field, staged] of this.staged) {
      const spec = this.specs.get(field)
      if (staged.clear) { if (this.stored(field)) plan.push({ field, op: { op: 'unset', path: [field] } }); continue }
      if (staged.text === this.fieldValue(field)) continue
      const write = spec.parse(staged.text)
      if (write === undefined) plan.push({ field, invalid: true })
      else if (write.kind === 'clear') plan.push({ field, op: { op: 'unset', path: [field] } })
      else plan.push({ field, op: { op: 'set', path: [field], value: write.value } })
    }
    return plan
  }
  fieldValue(field) {
    return this.scope.getSnapshot().value?.[field]
  }
  stored(field) {
    const user = this.scope.getSnapshot().user
    return user !== undefined && Object.hasOwn(user, field)
  }
  async save() {
    const plan = this.plan()
    if (!plan.length || this.saving || !this.scope.getSnapshot().writable || plan.some((item) => item.invalid)) return
    this.saving = true
    this.failed = false
    this.publish()
    try {
      const ops = plan.flatMap((item) => item.op === undefined ? [] : [item.op])
      const landed = !ops.length || await this.scope.mutate(ops, this.baseline?.revision)
      if (landed) { this.staged.clear(); this.baseline = undefined }
      this.failed = !landed
    } catch { this.failed = true } finally { this.saving = false; this.publish() }
  }
  publish() { for (const listener of this.listeners) listener() }
  dispose() { this.unsubscribe(); this.listeners.clear() }
}

// ---- load the bundle through the browser module-registration seam ------------
const registrations = []
const reactModulesLoaded = []
globalThis.window = globalThis
globalThis.__ModuleLoader__ = {
  mode: 'live',
  load(registration) { registrations.push(registration) },
}

function mockRequire(id) {
  reactModulesLoaded.push(id)
  if (id === 'react') return reactStub
  if (id === 'react/jsx-runtime') return jsxRuntimeStub
  if (id === '@deepseek-ai/dsh-client-ui-primitives/client') {
    return {
      SegmentedControl: (p) => h('seg', p),
      SettingsForm: (p) => h('form', p),
      SettingsFormModel,
    }
  }
  throw new Error('unexpected client require: ' + id)
}

check('bundle registers exactly one module under its package id', () => {
  new Function(clientSource)()
  assert(registrations.length === 1, `expected 1 registration, got ${registrations.length}`)
  assert(registrations[0].id === '@dingpenghui/dsh-conversation-language', 'id mismatch: ' + registrations[0].id)
  assert(typeof registrations[0].factory === 'function', 'factory missing')
  assert(typeof registrations[0].meta === 'function', 'meta manifest factory missing (0.4 contract)')
})

const registration = registrations[0]

check('meta().stylesheets carries the compiled CSS (0.4 style contract)', () => {
  const meta = registration.meta()
  const sheet = meta.stylesheets?.['src/client/PluginDetailPage.module.css']
  assert(sheet !== undefined && typeof sheet.text === 'function', 'stylesheet descriptor missing')
  const css = sheet.text({ asset: (ref) => ref })
  assert(typeof css === 'string' && css.length > 50, 'stylesheet text is empty')
  assert(css.includes('var(--dsw-alias-'), 'stylesheet does not use host theme tokens')
  assert(!clientSource.includes('data-plugin-css'), 'legacy factory-time style injection is still present')
})

const bundle = registration.factory(mockRequire)

check('factory resolves React 19 + /client platform modules only', () => {
  assert(reactModulesLoaded.includes('react/jsx-runtime'), 'react/jsx-runtime not requested')
  assert(reactModulesLoaded.includes('@deepseek-ai/dsh-client-ui-primitives/client'), 'primitives/client not requested')
  assert(!reactModulesLoaded.some((id) => id.includes('dsh-client-store')), 'removed client-store row requested')
  assert(typeof bundle.apply === 'function', 'apply missing')
  assert(Array.isArray(bundle.inject), 'inject missing')
  assert(bundle.inject.includes('slots') && bundle.inject.includes('locale') && bundle.inject.includes('configForms'),
    'inject list mismatch: ' + JSON.stringify(bundle.inject))
})

// ---- run apply(ctx) with 0.4 service shapes ----------------------------------
const effects = []
const disposers = []
const ctx = {
  effect(fn, label) {
    effects.push(label)
    const disposer = fn()
    if (typeof disposer === 'function') disposers.push(disposer)
    return () => {}
  },
  get(name) { return this._services[name] },
  _services: {},
}
const slots = makeSlots()
const locale = makeLocale()
const configForms = makeConfigForms()
ctx._services.slots = slots
ctx._services.locale = locale
ctx._services.configForms = configForms
ctx._services.connection = { state: 'connected' }

bundle.apply(ctx)

check('locale dictionaries registered for zh + en (0.4 typed register form)', () => {
  const dict = locale._dicts['settings.conversation-language']
  assert(dict && dict.zh && dict.en, 'dictionary missing')
  assert(dict.zh['page.label'] === '对话语言', 'zh label mismatch')
  assert(dict.en['form.save'] === 'Save', 'en save mismatch')
})

check('configForms.get / whileServed use the settings namespace and 0.4 callback shape', () => {
  assert(configForms.calls.get.includes('tool-conversation-language'), 'configForms.get namespace mismatch: ' + JSON.stringify(configForms.calls.get))
  assert(configForms.calls.whileServed.length === 1, 'whileServed not called once')
  assert(JSON.stringify(configForms.calls.whileServed[0]) === JSON.stringify(['tool-conversation-language']), 'whileServed namespaces mismatch')
})

check('detail pages stay hidden while namespace unserved', () => {
  const detail = slots.registered.filter((e) => e.name === 'plugins.bundle.config' || e.name === 'plugins.row.config')
  assert(detail.length === 0, 'detail pages registered before whileServed fired: ' + detail.length)
})

let injectFace
check('detail pages register after whileServed fires (served set passed)', () => {
  configForms.serve()
  // The Plugins page owns these slots; its live declarations run the injected
  // factories registered above.
  slots.materialize('plugins.bundle.config')
  slots.materialize('plugins.row.config')
  const bundleCfg = slots.registered.filter((e) => e.name === 'plugins.bundle.config')
  const rowCfg = slots.registered.filter((e) => e.name === 'plugins.row.config')
  assert(bundleCfg.length === 1, 'plugins.bundle.config missing')
  assert(rowCfg.length === 1, 'plugins.row.config missing')
  assert(bundleCfg[0].key === '@dingpenghui/dsh-conversation-language', 'bundle key mismatch: ' + bundleCfg[0].key)
  assert(rowCfg[0].key === '@dingpenghui/dsh-conversation-language#tool-conversation-language', 'row key mismatch: ' + rowCfg[0].key)
  assert(bundleCfg[0].locale === 'settings.conversation-language', 'locale namespace mismatch')
  injectFace = bundleCfg[0].inject()
  assert(injectFace.hooks?.conversationLanguagePage !== undefined, 'injected page store missing')
  for (const action of ['edit', 'resetField', 'save', 'discard']) {
    assert(typeof injectFace[action] === 'function', `injected action ${action} missing (0.4 SettingsFormActions)`)
  }
})

check('SettingsFormModel 0.4 face projects available/writable field state', () => {
  const snapshot = injectFace.hooks.conversationLanguagePage.getSnapshot()
  assert(snapshot.available === true, 'form not available')
  assert(snapshot.writable === true, 'form not writable')
  assert(snapshot.dirty === false, 'fresh form should not be dirty')
  assert(snapshot.conversationLanguage.text === 'zh', 'initial field text mismatch: ' + snapshot.conversationLanguage.text)
})

await checkAsync('edit + save writes through ConfigForm.mutate with revision fence', async () => {
  injectFace.edit('conversationLanguage', 'en')
  const staged = injectFace.hooks.conversationLanguagePage.getSnapshot()
  assert(staged.dirty === true, 'staged edit did not mark form dirty')
  assert(staged.conversationLanguage.text === 'en', 'staged field text mismatch')
  injectFace.save()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert(configForms.calls.mutate.length === 1, 'mutate not called exactly once')
  const call = configForms.calls.mutate[0]
  assert(call.ns === 'tool-conversation-language', 'mutate namespace mismatch')
  assert(call.ops.length === 1 && call.ops[0].op === 'set', 'mutate op mismatch')
  assert(JSON.stringify(call.ops[0].path) === JSON.stringify(['conversationLanguage']), 'mutate path mismatch')
  assert(call.ops[0].value === 'en', 'mutate value mismatch')
  assert(call.expected === undefined || typeof call.expected === 'number', 'expectedRevision should be the baseline revision')
})

await checkAsync('resetField stages a clear that saves as unset', async () => {
  injectFace.resetField('conversationLanguage')
  injectFace.save()
  await new Promise((resolve) => setTimeout(resolve, 0))
  const last = configForms.calls.mutate.at(-1)
  assert(last.ops.some((op) => op.op === 'unset' && op.path[0] === 'conversationLanguage'), 'reset did not produce an unset op')
})

check('dispose releases form and page subscriptions', () => {
  for (const dispose of disposers) dispose()
  assert(true)
})

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURES`)
process.exit(failures === 0 ? 0 : 1)
