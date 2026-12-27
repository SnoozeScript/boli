/*
 * Boli is a platform for creating and running multilingual phone surveys.
 * Copyright (C) 2026 SnoozeScript
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import type { ModelProvider } from "../model-tasks";
import { tokenBase } from "./assistant";
import type { Send } from "./sarvam-models";

export class ModelError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 | 429 | 502 | 503 = 400,
  ) {
    super(message);
  }
}

export type ModelNetwork = { send: Send; resolve: (host: string) => Promise<string[]> };
export const modelNetwork: ModelNetwork = {
  send: fetch,
  resolve: async (host) => (await lookup(host, { all: true })).map(({ address }) => address),
};

const blocked = new BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["168.63.129.16", 32],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  blocked.addSubnet(ip, bits);
const unicast = new BlockList();
unicast.addSubnet("2000::", 3, "ipv6");
for (const [ip, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  blocked.addSubnet(ip, bits, "ipv6");

function publicIp(ip: string) {
  if (isIP(ip) === 4) return !blocked.check(ip);
  return (
    isIP(ip) === 6 && !ip.includes("%") && unicast.check(ip, "ipv6") && !blocked.check(ip, "ipv6")
  );
}

export function canonicalUrl(raw: string, provider: ModelProvider) {
  const invalid = () =>
    new ModelError(
      "Use a public HTTPS base URL without credentials, query parameters or fragments.",
    );
  if (!/^https:\/\//i.test(raw) || /[?#\\\s]/.test(raw) || !URL.canParse(raw)) throw invalid();
  const url = new URL(raw);
  const host = url.hostname;
  if (
    url.username ||
    url.password ||
    !host.includes(".") ||
    /(^|\.)(localhost|local|internal|home|lan|onion)\.?$/i.test(host)
  )
    throw invalid();
  const baseUrl = url.href
    .replace(/\/+$/, "")
    .replace(provider === "anthropic" ? /\/messages$/i : /\/chat\/completions$/i, "")
    .replace(/\/+$/, "");
  if (provider === "anthropic" && baseUrl === "https://api.anthropic.com") return `${baseUrl}/v1`;
  if (provider === "sarvam" && baseUrl !== tokenBase)
    throw new ModelError("Use the Sarvam Token Factory endpoint.");
  return baseUrl;
}
export async function resolvePublic(baseUrl: string, network: ModelNetwork) {
  const host = new URL(baseUrl).hostname;
  const addresses = isIP(host)
    ? [host]
    : await Promise.race([
        network.resolve(host),
        new Promise<never>((_, reject) => {
          setTimeout(reject, 5000).unref();
        }),
      ]).catch(() => []);
  if (!addresses.length) throw new ModelError("Could not resolve that host. Check the base URL.");
  if (!addresses.every(publicIp)) throw new ModelError("Use a public HTTPS endpoint.");
  return addresses.find((ip) => isIP(ip) === 4) ?? (addresses[0] as string);
}

// Never hand the SDK a fetch that can follow a redirect, re-resolve the hostname,
// or call another URL with this model's credentials.
export function modelTransport(
  baseUrl: string,
  network: ModelNetwork,
  provider: ModelProvider = "custom",
): Send {
  const endpoint = provider === "anthropic" ? "messages" : "chat/completions";
  return async (input, init) => {
    if (String(input) !== `${baseUrl}/models` && String(input) !== `${baseUrl}/${endpoint}`)
      throw new ModelError("Invalid endpoint.");
    const url = new URL(String(input));
    const options: BunFetchRequestInit = { ...init, redirect: "error" };
    if (provider !== "sarvam" || baseUrl !== tokenBase) {
      const ip = await resolvePublic(baseUrl, network);
      const headers = new Headers(init?.headers);
      headers.set("Host", url.host);
      options.headers = headers;
      options.keepalive = false;
      options.proxy = false;
      options.tls = { serverName: url.hostname, rejectUnauthorized: true };
      url.hostname = isIP(ip) === 6 ? `[${ip}]` : ip;
      if (url.hostname.replace(/^\[|\]$/g, "") !== ip) throw new ModelError("Invalid host.");
    }
    const response = await network.send(url, options);
    if (!response.ok || response.redirected || !response.body) {
      await response.body?.cancel();
      throw new ModelError("Request failed. Check the key, model and endpoint.", 502);
    }
    // Bound the decoded size, including chunked and compressed responses.
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2 * 1024 * 1024) {
        await reader.cancel();
        throw new ModelError("Provider response is too large.", 502);
      }
      chunks.push(value);
    }
    return new Response(Buffer.concat(chunks), { headers: { "Content-Type": "application/json" } });
  };
}
