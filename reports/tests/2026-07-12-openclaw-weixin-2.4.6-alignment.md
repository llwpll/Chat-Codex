# openclaw-weixin 2.4.6 对齐测试报告

## 范围

- 默认微信协议参考版本从 2.4.4 更新到 2.4.6。
- 增加 DNS、TCP、TLS、timeout 和 unknown 网络错误分类。
- 网络错误中的 URL query 参数脱敏。
- 将 `-14` 的状态语义改为 stale token。
- 保留 Chat-Codex 已有的 `ret` + `errcode` 严格响应校验。

## 定向验证

```bash
npm run build
node --test \
  dist/tests/unit/weixin-api.test.js \
  dist/tests/integration/weixin-adapter-api.test.js \
  dist/tests/integration/weixin-adapter-shell.test.js
```

结果：23 个测试全部通过。

覆盖点：

- 2.4.6 默认参考版本。
- 网络错误分类。
- URL 敏感参数脱敏。
- 分类后的错误仍保留 `AbortError` 语义。
- `sendmessage` 非零响应拒绝、限速重试和 context token fallback。
- `getupdates -14` 转为 stale-token 登录提示。

## 全量验证

```bash
npm test
```

第一次全量运行中，一个与本次微信改动无关的 app-server RPC 测试在 1 秒初始化窗口超时；该用例单独复跑通过。随后再次执行全量测试：

- 测试总数：489
- 通过：488
- 失败：0
- 跳过：1（既有的本地 Codex schema inventory）
