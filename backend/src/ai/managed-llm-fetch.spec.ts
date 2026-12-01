import dns from "node:dns/promises";
import https from "node:https";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { managedLlmFetch, normalizeManagedLlmUrl, publicLlmAddress } from "./managed-llm-fetch";

const endpoint = "https://gateway.example.com/v1";
const call = () => managedLlmFetch(endpoint)(endpoint + "/chat/completions", {
  method: "POST", body: '{"model":"test"}', headers: { authorization: "Bearer synthetic" }
});

afterEach(() => jest.restoreAllMocks());

test.each([
  ["127.0.0.1", 4], ["169.254.169.254", 4], ["100.64.0.1", 4], ["10.1.2.3", 4],
  ["::1", 6], ["::ffff:127.0.0.1", 6], ["fc00::1", 6], ["2002::1", 6]
])("blocks non-public address %s", (address, family) => expect(publicLlmAddress(address, family)).toBe(false));

test("validates the URL and normalizes trailing slashes", () => {
  expect(normalizeManagedLlmUrl(" https://GATEWAY.example.com/v1/ ")).toBe(endpoint);
  expect(normalizeManagedLlmUrl("https://gateway.example.com/v1/chat/completions")).toBe(endpoint);
  for (const value of ["http://gateway.example.com", "https://127.0.0.1/v1", "https://user:secret@gateway.example.com", endpoint + "?key=secret"]) {
    expect(() => normalizeManagedLlmUrl(value)).toThrow(/공개 DNS/);
  }
});

function stubHttps(status: number) {
  const implementation = (_url: URL, options: {
    lookup: (hostname: string, options: object, callback: (error: unknown, address: string) => void) => void;
  }, callback: (response: PassThrough) => void) => {
    const outgoing = new EventEmitter() as EventEmitter & { end: (body: string) => void };
    outgoing.end = () => {
      const response = Object.assign(new PassThrough(), { statusCode: status, headers: { "content-type": "application/json" } });
      callback(response);
      response.end('{"choices":[{}]}');
    };
    options.lookup("gateway.example.com", {}, (_error: unknown, address: string) => {
      expect(address).toBe("93.184.216.34");
    });
    return outgoing;
  };
  return jest.spyOn(https, "request").mockImplementation(implementation as unknown as typeof https.request);
}

test("pins the checked DNS result and reads the response without a network call", async () => {
  jest.spyOn(dns, "lookup").mockResolvedValue([{ address: "93.184.216.34", family: 4 }] as never);
  const request = stubHttps(200);
  expect(await (await call()).json()).toEqual({ choices: [{}] });
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0][1]).toMatchObject({ headers: { authorization: "Bearer synthetic" }, agent: false, family: 4 });
});

test("terminates redirects and refuses a hostname with any private DNS answer", async () => {
  const lookup = jest.spyOn(dns, "lookup").mockResolvedValue([{ address: "93.184.216.34", family: 4 }] as never);
  const request = stubHttps(307);
  await expect(call()).rejects.toThrow(/redirect/);
  expect(request).toHaveBeenCalledTimes(1);
  lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }, { address: "10.1.2.3", family: 4 }] as never);
  await expect(call()).rejects.toThrow(/unavailable/);
  expect(request).toHaveBeenCalledTimes(1);
});
