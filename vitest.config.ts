import { defineConfig } from 'vitest/config'
import { resolve } from 'path'
import { realpathSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { browserTestFiles, integrationTestFiles } from './tests/helpers/test-suites'

// canonical temp paths and test groups — see weave:desktop-release-build-inputs
// https://github.com/libuv/libuv/issues/5010: watcher events expand 8.3 names,
// but affected libuv versions compare them against the unexpanded directory.
// Set these before workers start so real filesystem tests use long paths too.
if (process.platform === 'win32') {
  const temp = realpathSync.native(tmpdir())
  process.env.TEMP = temp
  process.env.TMP = temp
} else if (process.platform === 'darwin') {
  // macOS aliases /var to /private/var. Match the canonical roots used for workspace and Worker identity.
  process.env.TMPDIR = realpathSync.native(tmpdir())
}

// Keep CI's memory use bounded; serialization alone does not fix native watchers.
const isCI = process.env.CI === 'true'

export default defineConfig({
  resolve: {
    alias: [
      // Repository tests share root package identities, not a plugin's stale vendor installation.
      ...['agent-core', 'chat-core', 'harness-core', 'harness-node', 'janus-agent', 'node-hosts'].map(name => ({
        find: new RegExp(`^@janus-agent/${name}$`),
        replacement: resolve(__dirname, `node_modules/@janus-agent/${name}/dist/index.js`),
      })),
      { find: '@janusx/llm-core/mac-system-proxy', replacement: resolve(__dirname, 'packages/llm-core/src/utils/mac-system-proxy.ts') },
      { find: '@janusx/llm-core/model-registry', replacement: resolve(__dirname, 'packages/llm-core/src/registry/model-registry.ts') },
      { find: '@janusx/plugin-sdk/remote-notifications', replacement: resolve(__dirname, 'packages/plugin-sdk/src/remote-notifications.ts') },
      { find: '@janusx/plugin-sdk/native', replacement: resolve(__dirname, 'packages/plugin-sdk/src/native.ts') },
      { find: '@janusx/plugin-sdk', replacement: resolve(__dirname, 'packages/plugin-sdk/src/index.ts') },
      { find: '@', replacement: resolve(__dirname, 'src/renderer/src') },
    ],
  },
  test: {
    globals: true,
    environment: 'node',
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts'],
          exclude: [...browserTestFiles, ...integrationTestFiles],
        },
      },
      { extends: true, test: { name: 'integration', include: integrationTestFiles } },
      { extends: true, test: { name: 'browser', include: browserTestFiles } },
    ],
    allowOnly: !isCI,
    watch: false,
    pool: 'forks',
    maxWorkers: isCI ? 1 : Math.min(4, availableParallelism()),
    fileParallelism: !isCI,
    isolate: true,
    // Do not shuffle CI test files; duration caching can still affect ordering.
    sequence: {
      shuffle: false,
    },
    // 未处理的 rejection 直接 fail 而不是静默吞掉尾部报告；Windows 下 worker 崩溃时
    // 至少保留可归因的用例级错误，而不是只有一句 `Channel closed`。
    dangerouslyIgnoreUnhandledErrors: false,
    // CI runner 比本地慢，15s 会让"对全仓语料做真实投影"这类用例轮流撞天花板
    // （旧版 v2 语料可达、note-repair 整套替换都曾在 CI 上以 15.0s 超时）。
    // 放宽到 60s：通过中的用例不受影响，只有真正挂死的用例才等更久。
    testTimeout: 60000,
    hookTimeout: 60000,
    teardownTimeout: 5000,
  },
})
