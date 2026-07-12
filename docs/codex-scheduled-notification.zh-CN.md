# Codex 定时任务微信通知

## 目标

把 Codex CLI 或 Codex 自动化任务结束时产生的最终结果推送到指定 Chat-Codex 微信私聊，同时不开放未配对 route，不把微信 token 放进 Codex 配置或命令行。

## 使用前提

1. 已通过 Chat-Codex 扫码登录微信。
2. 目标微信联系人已经向 Chat-Codex 发过消息并完成 `/pair`。
3. `chat-codex notify routes` 能看到目标 route。

## CLI

列出已知聊天：

```bash
chat-codex notify routes
chat-codex notify routes --json
```

按 route 发送：

```bash
chat-codex notify send \
  --route "weixin-<account>:<account>:direct:<user>@im.wechat" \
  --title "每日检查" \
  --status success \
  --message "检查完成，没有发现异常"
```

按当前绑定的 Codex session 发送：

```bash
chat-codex notify send \
  --session "<codex-session-id>" \
  --message "检查完成"
```

从标准输入读取长文本，避免 Shell 转义问题：

```bash
some-command | chat-codex notify send \
  --route "<route-key>" \
  --title "命令结果" \
  --stdin
```

## Codex notify 回调

固定推送到指定微信聊天：

```toml
notify = [
  "/absolute/path/to/chat-codex",
  "notify",
  "codex",
  "--route",
  "<route-key>",
]
```

Codex 会把完成事件 JSON 作为最后一个命令行参数附加。Chat-Codex 支持以下字段及常见 snake_case 兼容名：

- `type`
- `thread-id`
- `cwd`
- `last-assistant-message`

如果不写 `--route`，回调中的 `thread-id` 会作为 Codex session ID 查找当前绑定 route：

```toml
notify = [
  "/absolute/path/to/chat-codex",
  "notify",
  "codex",
]
```

这种模式只适用于自动化执行的 session 已经绑定到一个 Chat-Codex 微信聊天。对固定收件人的定时任务，推荐显式配置 `--route`。

## 保留已有 notify 回调

Codex 当前只配置一个外部 notify 命令。若本机已经有通知程序，需要创建一个包装脚本，由包装脚本依次调用原通知程序和 Chat-Codex；两个通知分支都应独立容错，微信发送失败不能阻断原通知。

示意：

```bash
#!/usr/bin/env bash
set +e

payload="${1:-}"
/path/to/existing-notifier turn-ended "$payload"
/absolute/path/to/chat-codex notify codex --route "<route-key>" "$payload"
exit 0
```

实际参数需要按原通知程序的约定调整。包装器不应打印或记录微信 token；Chat-Codex 会从自己的状态目录读取凭证。

## 安全与运行边界

- 只允许投递到已经完成配对的 route。
- 当前外部通知入口只支持微信，暂不允许任意渠道类型。
- 目标渠道必须处于启用状态。
- 单条结果最多保留 3800 个字符，超出部分截断。
- `notify send` 是低频、短生命周期的出站调用，不启动微信 long-poll，也不启动 Codex app-server。
- 当前版本直接复用本地微信账号凭证发送，不经过常驻 Bridge IPC；适合定时任务完成通知，不适合高频事件流。
