# openclaw-weixin 2.4.6 对齐说明

## 对比范围

本次逐文件比较 npm 发布包：

- `@tencent-weixin/openclaw-weixin@2.4.4`
- `@tencent-weixin/openclaw-weixin@2.4.6`

2.4.6 相对 2.4.4 的有效 TypeScript 源码变化集中在六个文件：API、API 类型、session guard、CDN 上传、远程媒体下载和 monitor。发布包还移除了 2.4.4 tarball 中未被当前源码使用的一批遗留构建产物；Chat-Codex 本来就不依赖这些 OpenClaw runtime 文件，因此不需要迁移。

## 上游变化与 Chat-Codex 映射

| 上游变化 | Chat-Codex 状态 | 本次处理 |
| --- | --- | --- |
| `sendMessage` 解析响应并拒绝非零 `ret` | 已同时校验 `ret` 和 `errcode` | 保留现有更严格实现 |
| fetch 错误分类为 DNS/TCP/TLS/timeout/unknown | 原来只保留原始错误文本 | 增加同语义分类，并写入可见错误信息 |
| API、CDN、远程下载日志对 URL 脱敏 | 原实现错误通常不带 URL，但缺少统一保护 | 增加 URL query 脱敏，网络诊断只包含脱敏 URL |
| `SESSION_EXPIRED_ERRCODE` 重命名为 `STALE_TOKEN_ERRCODE` | 使用旧语义命名 | 改为 stale token 语义和用户提示 |
| OpenClaw peer dependency 提升到 `>=2026.5.12` | Chat-Codex 不运行 OpenClaw host | 不适用，不引入 OpenClaw 依赖 |

## 兼容结论

2.4.6 没有增加新的微信 HTTP 接口，也没有改变二维码登录、消息结构、媒体加密或 typing 协议。现有账号文件和 route/session 绑定无需迁移。Chat-Codex 的 `sendmessage` 校验、出站限速、重试与 `context_token` fallback 已覆盖并超过上游 2.4.6 的基础发送行为。
