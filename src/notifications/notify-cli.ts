import { stdin } from "node:process";
import { ChannelActions } from "../cli/actions/channel-actions.js";
import type { ChannelAdapter, ChannelTarget } from "../protocol/channel.js";
import { FileStateStore } from "../state/file-state-store.js";
import type { RouteRecord } from "../state/persistent-state-types.js";

const MAX_NOTIFICATION_CHARS = 3_800;

export interface NotificationServiceOptions {
  state?: FileStateStore;
  channelActions?: ChannelActions;
  createAdapter?: (route: RouteRecord) => ChannelAdapter;
}

export interface SendNotificationInput {
  routeKey?: string;
  sessionId?: string;
  title?: string;
  status?: string;
  message: string;
}

export interface SendNotificationResult {
  routeKey: string;
  sessionId?: string;
  messageId: string;
  deliveredAt: string;
  truncated: boolean;
}

export class NotificationService {
  private readonly state: FileStateStore;
  private readonly channelActions: ChannelActions;
  private readonly createAdapter?: (route: RouteRecord) => ChannelAdapter;

  constructor(options: NotificationServiceOptions = {}) {
    this.channelActions = options.channelActions ?? new ChannelActions();
    this.state = options.state ?? new FileStateStore({ rootDir: this.channelActions.configStore.bridgeDir });
    this.createAdapter = options.createAdapter;
  }

  listRoutes(): RouteRecord[] {
    return this.state.listRoutes();
  }

  async send(input: SendNotificationInput): Promise<SendNotificationResult> {
    const route = this.resolveRoute(input);
    if (!this.state.getTrustedRoute(route.routeKey)) {
      throw new Error(`目标聊天尚未完成配对，拒绝外部通知: ${route.routeKey}`);
    }
    if ((route.channelType ?? inferChannelType(route.channelId)) !== "weixin") {
      throw new Error(`notify send 当前只支持微信 route: ${route.routeKey}`);
    }

    const adapter = this.createAdapter?.(route) ?? this.createWeixinAdapter(route);
    const formatted = formatNotificationText(input);
    const { text, truncated } = truncateNotification(formatted);
    const result = await adapter.sendText(targetFromRoute(route), text, {
      correlationId: `external-notify-${Date.now()}`,
      metadata: { source: "chat-codex-notify" },
    });
    return {
      routeKey: route.routeKey,
      sessionId: route.activeSessionId,
      messageId: result.messageId,
      deliveredAt: result.deliveredAt,
      truncated,
    };
  }

  private resolveRoute(input: Pick<SendNotificationInput, "routeKey" | "sessionId">): RouteRecord {
    if (input.routeKey) {
      const route = this.state.getRouteRecord(input.routeKey);
      if (!route) throw new Error(`没有找到 route: ${input.routeKey}`);
      return route;
    }
    if (input.sessionId) {
      const matches = this.state.listRoutes().filter((route) => route.activeSessionId === input.sessionId);
      if (matches.length === 0) throw new Error(`没有找到绑定到 Codex session 的聊天: ${input.sessionId}`);
      if (matches.length > 1) throw new Error(`Codex session 匹配到多个聊天，请改用 --route: ${input.sessionId}`);
      return matches[0];
    }
    throw new Error("必须指定 --route 或 --session");
  }

  private createWeixinAdapter(route: RouteRecord): ChannelAdapter {
    const record = this.channelActions.listChannelInstances().find((channel) => channel.id === route.channelId);
    if (!record) throw new Error(`没有找到 route 对应的渠道配置: ${route.channelId}`);
    if (!record.enabled) throw new Error(`route 对应的微信渠道已停用: ${route.channelId}`);
    return this.channelActions.createStatusAdapter(record);
  }
}

export async function runNotifyCli(args: string[]): Promise<void> {
  const [command, ...rest] = args;
  const service = new NotificationService();
  if (command === "routes") {
    printRoutes(service.listRoutes(), rest.includes("--json"));
    return;
  }
  if (command !== "send" && command !== "codex") {
    throw new Error("notify 子命令只能是 routes、send 或 codex");
  }

  const options = parseNotifyOptions(rest);
  const payloadText = options.stdin ? await readStdin() : options.payload;
  const input = command === "codex"
    ? notificationFromCodexPayload(payloadText, options)
    : notificationFromSendOptions(payloadText, options);
  const result = await service.send(input);
  console.log(JSON.stringify({ ok: true, ...result }, null, options.json ? 2 : 0));
}

interface ParsedNotifyOptions {
  routeKey?: string;
  sessionId?: string;
  title?: string;
  status?: string;
  message?: string;
  payload?: string;
  stdin: boolean;
  json: boolean;
}

function parseNotifyOptions(args: string[]): ParsedNotifyOptions {
  const options: ParsedNotifyOptions = { stdin: false, json: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--route") options.routeKey = requiredValue(args, ++index, arg);
    else if (arg === "--session") options.sessionId = requiredValue(args, ++index, arg);
    else if (arg === "--title") options.title = requiredValue(args, ++index, arg);
    else if (arg === "--status") options.status = requiredValue(args, ++index, arg);
    else if (arg === "--message" || arg === "-m") options.message = requiredValue(args, ++index, arg);
    else if (arg === "--stdin") options.stdin = true;
    else if (arg === "--json") options.json = true;
    else if (!arg.startsWith("-") && options.payload === undefined) options.payload = arg;
    else throw new Error(`未知 notify 参数: ${arg}`);
  }
  if (options.routeKey && options.sessionId) throw new Error("--route 和 --session 只能指定一个");
  return options;
}

function notificationFromSendOptions(payload: string | undefined, options: ParsedNotifyOptions): SendNotificationInput {
  const message = options.message ?? payload;
  if (!message?.trim()) throw new Error("notify send 需要 --message、--stdin 或位置消息参数");
  return routeSelection(options, {
    title: options.title,
    status: options.status,
    message: message.trim(),
  });
}

export function notificationFromCodexPayload(
  payload: string | undefined,
  options: Pick<ParsedNotifyOptions, "routeKey" | "sessionId" | "title" | "status" | "message">,
): SendNotificationInput {
  if (!payload?.trim()) throw new Error("notify codex 需要 Codex 回调 JSON 参数，或使用 --stdin");
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(payload) as Record<string, unknown>;
  } catch {
    throw new Error("Codex notify payload 不是有效 JSON");
  }
  const message = options.message
    ?? stringField(parsed, "last-assistant-message", "last_assistant_message", "message", "result")
    ?? "Codex 任务已结束，但回调中没有最终回复。";
  const callbackSession = stringField(parsed, "thread-id", "thread_id", "session-id", "session_id");
  const cwd = stringField(parsed, "cwd");
  const eventType = stringField(parsed, "type", "event") ?? "turn-ended";
  const details = [
    cwd ? `工作目录：${cwd}` : undefined,
    callbackSession ? `Codex Session：${callbackSession}` : undefined,
    "",
    message,
  ].filter((line): line is string => line !== undefined).join("\n");
  return routeSelection({ ...options, sessionId: options.sessionId ?? callbackSession }, {
    title: options.title ?? "Codex 定时任务完成",
    status: options.status ?? eventType,
    message: details,
  });
}

function routeSelection(
  options: Pick<ParsedNotifyOptions, "routeKey" | "sessionId">,
  content: Pick<SendNotificationInput, "title" | "status" | "message">,
): SendNotificationInput {
  return {
    routeKey: options.routeKey,
    sessionId: options.routeKey ? undefined : options.sessionId,
    ...content,
  };
}

function formatNotificationText(input: Pick<SendNotificationInput, "title" | "status" | "message">): string {
  const lines: string[] = [];
  if (input.title?.trim()) lines.push(`【${input.title.trim()}】`);
  if (input.status?.trim()) lines.push(`状态：${input.status.trim()}`);
  if (lines.length > 0) lines.push("");
  lines.push(input.message.trim());
  return lines.join("\n");
}

function truncateNotification(text: string): { text: string; truncated: boolean } {
  if (text.length <= MAX_NOTIFICATION_CHARS) return { text, truncated: false };
  const suffix = "\n\n……结果过长，已截断。请在 Codex 中查看完整输出。";
  return { text: `${text.slice(0, MAX_NOTIFICATION_CHARS - suffix.length)}${suffix}`, truncated: true };
}

function targetFromRoute(route: RouteRecord): ChannelTarget {
  const recipientId = route.identity?.lastSenderId ?? route.conversationId;
  return {
    channelId: route.channelId,
    routeKey: route.routeKey,
    accountId: route.accountId,
    conversation: { id: route.conversationId, kind: route.conversationKind, displayName: route.displayName },
    recipient: { id: recipientId, displayName: route.identity?.lastSenderDisplayName ?? route.displayName },
    context: { source: "external-notify" },
  };
}

function printRoutes(routes: RouteRecord[], json: boolean): void {
  if (json) {
    console.log(JSON.stringify(routes, null, 2));
    return;
  }
  if (routes.length === 0) {
    console.log("还没有可用聊天。请先启动 Chat-Codex，并从微信完成配对。");
    return;
  }
  for (const route of routes) {
    console.log(`${route.routeKey}${route.activeSessionId ? `  session=${route.activeSessionId}` : ""}${route.displayName ? `  ${route.displayName}` : ""}`);
  }
}

function requiredValue(args: string[], index: number, option: string): string {
  const value = args[index];
  if (!value || value.startsWith("--")) throw new Error(`${option} 需要参数`);
  return value;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf-8");
}

function stringField(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function inferChannelType(channelId: string): string {
  return channelId.split("-", 1)[0] || channelId;
}
