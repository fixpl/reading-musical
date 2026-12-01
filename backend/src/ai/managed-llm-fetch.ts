import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import type { ClientOptions } from "openai";
import { stripEndpointPath } from "./ai-contract";

const blocked = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]
] as const) blocked.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  blocked.addSubnet(address, prefix, "ipv6");
}
const globalIpv6 = new BlockList();
globalIpv6.addSubnet("2000::", 3, "ipv6");

export function publicLlmAddress(address: string, family: number): boolean {
  if (address.includes("%") || isIP(address) !== family) return false;
  if (family === 4) return !blocked.check(address, "ipv4");
  return family === 6 && globalIpv6.check(address, "ipv6") && !blocked.check(address, "ipv6");
}

export function normalizeManagedLlmUrl(value: string): string {
  const url = new URL(value.trim());
  const hostname = url.hostname.replace(/\.$/, "");
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      !hostname.includes(".") || isIP(hostname) || /\.(?:localhost|local|internal|home\.arpa|onion)$/i.test(hostname) ||
      !/^[a-z0-9.-]+$/i.test(hostname) || /[\u0000-\u0020\\?#]/.test(value.trim())) {
    throw new Error("Base URL은 공개 DNS 이름을 사용하는 HTTPS 주소여야 합니다.");
  }
  url.hostname = hostname;
  url.pathname = stripEndpointPath(url.pathname) || "/";
  return url.href.replace(/\/$/, "");
}

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

/** Resolve and pin the address used by this TLS connection. Native HTTPS does not follow redirects. */
export function managedLlmFetch(baseUrl: string): NonNullable<ClientOptions["fetch"]> {
  const base = new URL(baseUrl);
  return async (input, init) => {
    const url = new URL(String(input));
    if (url.origin !== base.origin || init?.method !== "POST" || typeof init.body !== "string") {
      throw new Error("Invalid AI provider request");
    }
    init.signal?.throwIfAborted();
    const addresses = await lookup(base.hostname, { all: true });
    if (!addresses.length || addresses.some(({ address, family }) => !publicLlmAddress(address, family))) {
      throw new Error("AI provider address is unavailable");
    }
    const { address, family } = addresses.find(candidate => candidate.family === 4) ?? addresses[0];
    const payload = init.body;
    const headers = new Headers(init.headers);
    headers.set("accept-encoding", "identity");
    headers.set("content-length", String(Buffer.byteLength(payload)));
    return new Promise<Response>((resolve, reject) => {
      const outgoing = request(url, {
        method: "POST", headers: Object.fromEntries(headers), signal: init.signal ?? undefined,
        agent: false, family, lookup: (_hostname, _options, callback) => callback(null, address, family)
      }, (incoming) => {
        const status = incoming.statusCode ?? 502;
        if (status >= 300 && status < 400) {
          incoming.destroy();
          reject(new Error("AI provider redirects are disabled"));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        incoming.on("error", reject);
        incoming.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) incoming.destroy(new Error("AI provider response exceeds the size limit"));
          else chunks.push(chunk);
        });
        incoming.on("end", () => {
          const responseHeaders = new Headers();
          for (const [key, value] of Object.entries(incoming.headers)) {
            for (const item of [value ?? []].flat()) responseHeaders.append(key, item);
          }
          const body = status === 204 || status === 205 ? null : new Uint8Array(Buffer.concat(chunks, size));
          resolve(new Response(body, { status, headers: responseHeaders }));
        });
      });
      outgoing.on("error", reject);
      outgoing.end(payload);
    });
  };
}
