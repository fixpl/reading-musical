const assert = require("node:assert/strict");
const dns = require("node:dns/promises");
const https = require("node:https");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");

const host = "mvp-model.example.test";
const address = "93.184.216.34";
const lookup = dns.lookup;
const request = https.request;
dns.lookup = (hostname, options) => hostname === host
  ? Promise.resolve([{ address, family: 4 }])
  : lookup(hostname, options);
https.request = (url, options, receive) => {
  if (!(url instanceof URL) || url.hostname !== host) return request(url, options, receive);
  assert.equal(url.pathname, "/v1/chat/completions");
  options.lookup(host, {}, (error, selected, family) => {
    assert.ifError(error);
    assert.equal(selected, address);
    assert.equal(family, 4);
  });
  const outgoing = new EventEmitter();
  outgoing.end = (payload) => {
    const input = JSON.parse(payload);
    const authorized = options.headers.authorization === "Bearer synthetic-mvp-ai-key";
    const assistant = input.messages.some(message => message.role === "system");
    const probeTool = input.tools?.find(tool => tool.function?.name === "request_connection_check");
    const probeResult = input.messages.some(message => message.role === "tool");
    const draftInput = input.messages.find(message => message.role === "user" && /^\[L1\]/.test(message.content));
    const draftLines = draftInput?.content.split("\n").flatMap(row => {
      const match = row.match(/^\[L(\d+)\](?: \[startMs=[^\]]+\])? (.+)$/);
      if (!match) return [];
      const dialogue = match[2].startsWith("배우: 문을 열기 전에");
      return [{ sourceLine: Number(match[1]), kind: dialogue ? "대사" : "지문", speaker: dialogue ? "배우" : null,
        text: dialogue ? "문을 열기 전에" : match[2], seconds: 5 }];
    });
    const draftContent = draftLines && JSON.stringify({ acts: [{ title: "리허설 준비", scenes: [{ title: "무대 점검", lines: draftLines, cues: [] }] }] });
    const content = draftContent ?? (probeResult ? '{"status":"ok"}' : assistant ? JSON.stringify({
      answer: "별빛극장 초안을 준비했어요.",
      draft: { title: "별빛극장", venue: "", startDate: "", synopsis: "" },
      scheduleQuestion: false, reviewRequested: false, clarification: null
    }) : "OK");
    const message = probeTool ? { role: "assistant", content: null, tool_calls: [{ id: "connection-probe", type: "function", function: { name: "request_connection_check", arguments: '{"marker":"connection-check"}' } }] }
      : { role: "assistant", content };
    const body = authorized
      ? { model: input.model, choices: [{ finish_reason: probeTool ? "tool_calls" : "stop", message }] }
      : { error: { message: "Synthetic key rejected" } };
    const incoming = Object.assign(new PassThrough(), {
      statusCode: authorized ? 200 : 401,
      headers: { "content-type": "application/json" }
    });
    receive(incoming);
    incoming.end(JSON.stringify(body));
  };
  return outgoing;
};
