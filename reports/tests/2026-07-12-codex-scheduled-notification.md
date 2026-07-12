# Codex 定时任务微信通知测试报告

## 范围

- `chat-codex notify routes`
- `chat-codex notify send --route/--session`
- `chat-codex notify codex`
- 已配对 route 安全限制
- 超长结果截断
- Codex 完成回调 JSON 映射

## 定向测试

```bash
npm run build
node --test dist/tests/unit/notify-cli.test.js dist/tests/unit/cli-entry.test.js
```

结果：10 个测试全部通过。

另使用空隔离状态目录执行：

```bash
CHAT_CODEX_STATE_DIR=$(mktemp -d) node dist/src/cli.js notify routes --json
```

结果输出 `[]`，没有创建微信连接或 Codex app-server。

## 全量测试

```bash
npm test
```

- 测试总数：494
- 通过：493
- 失败：0
- 跳过：1（既有的本地 Codex schema inventory）
