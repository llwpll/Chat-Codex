import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MockChannelAdapter } from "../../src/channels/mock/mock-channel-adapter.js";
import { NotificationService, notificationFromCodexPayload } from "../../src/notifications/notify-cli.js";
import { FileStateStore } from "../../src/state/file-state-store.js";

const routeKey = "weixin-abc-im-bot:abc-im-bot:direct:user-1@im.wechat";

function fixture(options: { trusted?: boolean; messageLength?: number } = {}) {
  const state = new FileStateStore({ rootDir: fs.mkdtempSync(path.join(os.tmpdir(), "chat-codex-notify-")) });
  state.recordRouteMessage({
    id: "in-1",
    routeKey,
    channelId: "weixin-abc-im-bot",
    accountId: "abc-im-bot",
    sender: { id: "user-1@im.wechat", displayName: "用户一" },
    conversation: { id: "user-1@im.wechat", kind: "direct", displayName: "用户一" },
    text: "hello",
    timestamp: new Date().toISOString(),
  });
  state.bindSession(routeKey, {
    id: "session-1",
    title: "scheduled task",
    cwd: "/repo",
    createdAt: new Date().toISOString(),
  });
  if (options.trusted ?? true) {
    const now = new Date().toISOString();
    state.trustRoute({
      routeKey,
      channelId: "weixin-abc-im-bot",
      accountId: "abc-im-bot",
      conversationKind: "direct",
      conversationId: "user-1@im.wechat",
      trustedAt: now,
      trustedBySenderId: "user-1@im.wechat",
      trustMethod: "pairing_code",
      createdAt: now,
      updatedAt: now,
    });
  }
  const channel = new MockChannelAdapter({ id: "weixin-abc-im-bot" });
  const service = new NotificationService({ state, createAdapter: () => channel });
  return { state, channel, service };
}

test("NotificationService sends a result to the route bound to a Codex session", async () => {
  const { channel, service } = fixture();
  const result = await service.send({
    sessionId: "session-1",
    title: "定时任务完成",
    status: "success",
    message: "测试全部通过",
  });

  assert.equal(result.routeKey, routeKey);
  assert.equal(channel.sentMessages.length, 1);
  assert.equal(channel.sentMessages[0].target.recipient.id, "user-1@im.wechat");
  assert.match(channel.sentMessages[0].text, /【定时任务完成】/);
  assert.match(channel.sentMessages[0].text, /状态：success/);
  assert.match(channel.sentMessages[0].text, /测试全部通过/);
});

test("NotificationService refuses to send to an untrusted route", async () => {
  const { service } = fixture({ trusted: false });
  await assert.rejects(
    service.send({ routeKey, message: "should not send" }),
    /尚未完成配对/,
  );
});

test("NotificationService truncates oversized task output", async () => {
  const { channel, service } = fixture();
  const result = await service.send({ routeKey, message: "x".repeat(5_000) });
  assert.equal(result.truncated, true);
  assert.match(channel.sentMessages[0].text, /已截断/);
  assert.ok(channel.sentMessages[0].text.length <= 3_800);
});

test("notificationFromCodexPayload maps the Codex callback JSON", () => {
  const result = notificationFromCodexPayload(JSON.stringify({
    type: "agent-turn-complete",
    "thread-id": "session-1",
    cwd: "/repo",
    "last-assistant-message": "任务完成",
  }), {});

  assert.equal(result.sessionId, "session-1");
  assert.equal(result.title, "Codex 定时任务完成");
  assert.equal(result.status, "agent-turn-complete");
  assert.match(result.message, /工作目录：\/repo/);
  assert.match(result.message, /任务完成/);
});

test("an explicit route overrides the callback thread mapping", () => {
  const result = notificationFromCodexPayload(JSON.stringify({
    "thread-id": "other-session",
    "last-assistant-message": "done",
  }), { routeKey });
  assert.equal(result.routeKey, routeKey);
  assert.equal(result.sessionId, undefined);
});
