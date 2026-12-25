import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import type { Database } from "./db";
import * as schema from "./schema";

function displayName(name: string) {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80)
    throw new APIError("BAD_REQUEST", { message: "Enter a name between 1 and 80 characters." });
  return trimmed;
}

export function authentication(db: Database, origin: string, secret: string) {
  if (secret.length < 32) throw new Error("Set BETTER_AUTH_SECRET to a random secret");
  return betterAuth({
    appName: "Boli",
    baseURL: origin,
    secret,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    databaseHooks: {
      user: {
        create: { before: async (user) => ({ data: { ...user, name: displayName(user.name) } }) },
        update: {
          before: async (user) => ({
            data: user.name === undefined ? user : { ...user, name: displayName(user.name) },
          }),
        },
      },
    },
    rateLimit: { enabled: true },
    advanced: { cookiePrefix: "boli", ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
  });
}
export type Auth = ReturnType<typeof authentication>;
