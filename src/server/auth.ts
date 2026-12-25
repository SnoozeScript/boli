import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import type { Database } from "./db";
import * as schema from "./schema";

export function authentication(db: Database, origin: string, secret: string) {
  if (secret.length < 32) throw new Error("Set BETTER_AUTH_SECRET to a random secret");
  return betterAuth({
    baseURL: origin,
    secret,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    rateLimit: { enabled: true },
    advanced: { cookiePrefix: "boli", ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
  });
}
export type Auth = ReturnType<typeof authentication>;
