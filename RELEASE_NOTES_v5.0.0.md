# dsh-conversation-language v5.0.0

**适配 DSH 0.4.0-rc.1 的破坏性升级**

> ⚠️ 本版本**不兼容 DSH 0.3.x 及更早版本**。`engines.dsh` 已收窄为 `^0.4.0-rc.1`；
> 仍在使用 DSH 0.2.2 的用户请继续使用 `v4.0.0`。

## 为什么必须升 major

从插件上一版验证基线 DSH `0.2.2-rc.3` 到 `0.4.0-rc.1`，插件实际用到的 DSH 表面发生了
多处不兼容变化。仅放宽 `engines.dsh` 无法让插件工作，因此发布 `5.0.0`。

## 根因与适用升级指南

| 升级指南 | 对插件的影响 | 修复 |
|---|---|---|
| `v0.2.2-rc.2/client-module-metadata`（Client 模块元信息） | 0.4 的 Client bundle 不再在 `factory()` 执行时安装运行期 CSS；编译后的 CSS 改由注册信息的 `meta().stylesheets` 提供，renderer 负责安装并随模块卸载移除。旧构建在 0.4 下样式不会随禁用作废。 | `tsdown.config.ts`：样式加载钩子把编译后的 CSS 记录到 `meta` 工厂；Client 注册形态改为 `window.__ModuleLoader__.load({ id, factory, meta })`；移除 `data-plugin-css` 注入。 |
| `v0.2.3-alpha.2/client-packages-dynamic-plugins`（三个 Client 包改为动态插件） | `ui-primitives` / `ui-slots` 等推荐改为从 `<包名>/client` 导入；`ui-primitives`、`ui-slots` 是共享基座模块，`dsh-client-store` 是静态平台模块、不是动态包行。 | 所有客户端跨包值/类型导入迁到 `/client`（`ui-primitives/client`、`ui-slots/client`）；`slot-contract.d.ts` 改为扩展 `@deepseek-ai/dsh-client-ui-slots/client`；`dsh.client.inject` 仅保留真实动态包行（locale / renderer / ui-settings / ui-plugin-manager），不包含 `dsh-client-store`。 |
| `v0.2.3-alpha.2/react-19-client-runtime`（React 19） | Client 运行时由 React 18 改为 React 19，插件需按 React 19 类型编译。 | `react` → `^19.3.1`，`@types/react` → `~19.3.4`（dev + peer）；bundle 保持 React external；组件代码本身无需移除 React 18 API。`tsc --noEmit` 在 React 19 类型下通过。 |
| DSH 0.4 `SettingsFormActions` 表面 | UI primitives 的 `SettingsFormActions.clear` 已改名为 `resetField`；旧控制器直接透传 `form.actions()`，编译期才能发现差异。 | 控制器继续透传 0.4 `SettingsFormModel.actions()`（`edit` / `resetField` / `save` / `discard`）；契约测试改为断言 0.4 动作集合并验证 `resetField` 生成 `unset` 写入。 |
| `v0.3.0-rc.4/tool-registry-selector`（直接挂载工具注册表） | 插件只使用 `defineTool` + `ctx.tools.register()`，不引用被移除的 `dsh-agent-tool-presentation`；但 0.4 的 `ToolsService` 需要显式根注册表，且 `SystemPrompt` 新增 `sessionProjections` 注入。 | 插件源码无需改动；宿主运行时回归改为挂载真实 `NativeToolRegistry`（`ctx.tools.setRoot(...)`）并提供最小 `sessionProjections`，验证 `ctx.tools.execute()` 真正执行查询工具。 |
| `v0.2.2-rc.5/system-prompt-integrations` | section 名称与注册生命周期规则变化。插件使用稳定独立名称 `conversation-language:instruction` 并在活跃期间保持注册，符合新契约。 | 无需改动；回归验证 section 位置、实时切换与重复装配不叠加。 |
| Cordis / Schemastery 版本线 | DSH 0.4.0-rc.1 使用 Cordis `4.3.0`、Schemastery `3.21.0`。 | peer/dev 依赖对齐：`@deepseek-ai/cordis` `~4.3.0`、`@deepseek-ai/schemastery` `~3.21.0`；DSH 包 devDependencies 钉到 `0.4.0-rc.1`，peer 为 `^0.4.0-rc.1`。 |

**依赖版本变化**（package.json / pnpm-lock.yaml）

- `engines.dsh`：`>=0.2.2-rc.1 <0.3.0-0` → `^0.4.0-rc.1`
- `@deepseek-ai/cordis`：`^4.1.0` → `~4.3.0`
- `@deepseek-ai/dsh-*`（10 个包）：peer `^0.2.2-rc.1` → `^0.4.0-rc.1`；dev 精确 `0.2.2-rc.3` → `0.4.0-rc.1`
- `@deepseek-ai/schemastery`：`^3.19.0` → `~3.21.0`
- `react`：`^18.2.0` → `^19.3.1`（optional peer + dev）
- `@types/react`：`^18.3.12` → `~19.3.4`
- 其余开发工具保持：`typescript ^5.9.3`（锁定 5.9.3）、`tsdown ^0.22.14`、`lightningcss ^1.29.2`（锁定 1.33.0）

## 修复与变更

- **Host**：`src/index.ts` 使用的 `Config` schema（volatile）、`ctx.systemPrompt.section()`、
  `ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX')`、`defineTool` 输出
  `schema/render` 在 0.4.0-rc.1 类型与运行时下均保持兼容，无需改动。
- **Client**：
  - `src/client/plugin-detail-page.tsx`、`plugin-detail-controller.ts`：导入改为
    `@deepseek-ai/dsh-client-ui-primitives/client`、`@deepseek-ai/dsh-client-ui-slots/client`。
  - `tsdown.config.ts`：Client bundle 的 CSS 从 factory 内注入迁移到
    `meta: () => ({ stylesheets: { "src/client/PluginDetailPage.module.css": { text: () => "..." } } })`；
    `/client` 规格符加入 external 列表；CSS Modules 哈希格式为 `<hash>_<local>`。
  - `slot-contract.d.ts`：`LocaleNamespaceMap` 扩展目标改为 `@deepseek-ai/dsh-client-ui-slots/client`。
- **构建/验证脚本**：
  - `runtime-verify.mjs` 改用 0.4 API：真实 `SystemPrompt` + `ToolsService` + `NativeToolRegistry`
    （`setRoot`），并验证工具执行与 `zh`/`en` 实时切换。
  - `contract-test.mjs` 重写为 0.4 契约：`__ModuleLoader__.load({ id, factory, meta })`、
    `meta().stylesheets`、`/client` 模块、`configForms.whileServed(namespaces, served => …)`、
    `SettingsFormModel` 0.4 动作（含 `resetField`）与 `ConfigForm.mutate(ops, expectedRevision)`。
  - `client-verify.mjs` 重写为 0.4 bundle 结构检查；删除已不再适用的
    `client-verify-0.1.7.mjs`（0.1.7 已被 `engines.dsh` 拒绝）。
  - `build-and-verify.mjs` 串联 build、`tsc --noEmit`、engines-check、runtime-verify、
    client-verify、contract-test；`engines-check.mjs` 更新为 `^0.4.0-rc.1` 及依赖对齐检查。
- **发布元数据**：版本号 `4.0.0` → `5.0.0`；`files` 收录本文件；新增 `typecheck` /
  `verify` script。

## 验证

在 DSH `0.4.0-rc.1`（Electron 内置 Node `24.22.3`）下执行：

- `pnpm install --no-frozen-lockfile`：成功，真实安装 `@deepseek-ai/*@0.4.0-rc.1`、
  `cordis@4.3.0`、`schemastery@3.21.0`、`react@19.3.1`、`@types/react@19.3.4`。
- `pnpm run build` / `tsdown`：成功（Host ESM + `lib/index.d.ts`；Client 9.7 kB，含 `meta` 样式）。
- `pnpm run typecheck`（`tsc --noEmit`）：通过。
- `node runtime-verify.mjs`（Electron Node）：10/10 PASS，工具经真实 `NativeToolRegistry`
  执行返回 `当前对话语言：中文 (zh)`。
- `node client-verify.mjs`：9/9 PASS（0.4 注册形态、`meta` 样式、`/client` 依赖、无宿主包值导入）。
- `node contract-test.mjs`：11/11 PASS（详情页 slot、`whileServed`、词典、表单读写）。
- `node engines-check.mjs`：通过（`engines.dsh = ^0.4.0-rc.1`）。
- **临时 profile 实机加载**（隔离 `DSH_HOME`，未触碰 `desktop` profile）：
  `dsh --profile lang-test --from-default-profile web` + `dsh plugin add` 后，
  `--dump-config` 含 `tool-conversation-language` 行；
  `dsh --profile lang-test --port 64350 --no-open` 启动成功，页面 boot graph 含本插件条目
  与同步配置 `{"conversationLanguage":"zh"}`；插件 `client.js` 以 `200` 提供；
  无头 Edge 打开页面并进入 **插件 → 本插件详情页**，语言表单（中文 / English / 保存）
  正常渲染，无 console error / exception；切换到 English 保存后临时 profile 的
  `cordis.patch.yml` 出现 `conversationLanguage: en`，再切回中文并保存成功。

## 未在真机验证的风险

- 未在真实 Desktop 窗口（用户 desktop profile）内验证；真机验证使用隔离的临时
  `DSH_HOME`/profile 与无头 Edge，未修改用户正在使用的 profile。
- 未对真实模型对话进行端到端验证（语言指令是否被模型遵守取决于模型；工具执行已通过
  真实 `ctx.tools.execute()` 验证）。
- 未验证 LiveShare 非 owner Peer 的同步配置行为（插件只依赖 `whileServed` 与同步
  volatile 字段，未改动该路径）。
- 0.5.0 及以上 DSH 未来版本未验证；`engines.dsh` 允许 0.4.x 线上的后续版本。
