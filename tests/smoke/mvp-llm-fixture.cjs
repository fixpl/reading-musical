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
    const content = assistant ? JSON.stringify({
      answer: "별빛극장 초안을 준비했어요.",
      draft: { title: "별빛극장", venue: "", startDate: "", synopsis: "" },
      scheduleQuestion: false, reviewRequested: false
    }) : "OK";
    const body = authorized
      ? { model: input.model, choices: [{ finish_reason: "stop", message: { role: "assistant", content } }] }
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
