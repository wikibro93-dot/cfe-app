import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import * as jwt from "jsonwebtoken";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Global setup: wipes the test database and seeds three users, then mints
 * a `cfe_token` JWT for each and writes them to tests/e2e/.e2e-state.json
 * (gitignored) for the specs to read.
 *
 * DATABASE ISOLATION — READ THIS BEFORE CHANGING ANYTHING:
 * The setup deletes every row in the target database, so it refuses to run
 * unless DATABASE_URL points at a local throwaway Postgres (the CI service
 * container or a dev machine's localhost). Any other host — in particular
 * any Neon host — throws and the suite does not run. This guard exists so
 * the suite can never wipe production data, even if the wrong DATABASE_URL
 * is ever passed in.
 *
 * Seeded users deliberately have NO saved city, country or coordinates:
 * - dish city/country must come from the pin's reverse-geocode, never from
 *   a profile fallback, so the post/edit tests prove the pin pipeline;
 * - with no device location and no saved area, no distance is shown and
 *   the radius filter does not run, so the distance tests assert exactly
 *   that (there is no city-centre fallback any more).
 */
const STATE_PATH = join(__dirname, ".e2e-state.json");

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`E2E global setup: ${name} is not set.`);
  return value;
}

function assertLocalDatabaseUrl(raw: string): void {
  let host: string;
  try {
    host = new URL(raw).hostname;
  } catch {
    throw new Error("E2E global setup: DATABASE_URL is not a valid URL.");
  }
  const allowed = new Set(["localhost", "127.0.0.1", "postgres"]);
  if (!allowed.has(host)) {
    throw new Error(
      `E2E global setup: refusing to run against DATABASE_URL host "${host}". ` +
        "E2E tests only run against a local throwaway Postgres " +
        "(localhost / 127.0.0.1 / postgres). This guard exists so the suite " +
        "can never wipe production data.",
    );
  }
}

export default async function globalSetup(): Promise<void> {
  const databaseUrl = requireEnv("DATABASE_URL");
  const jwtSecret = requireEnv("JWT_SECRET");
  assertLocalDatabaseUrl(databaseUrl);
  if (jwtSecret.length < 32) {
    throw new Error(
      "E2E global setup: JWT_SECRET must be at least 32 characters (same rule as the app).",
    );
  }

  const pool = new Pool({ connectionString: databaseUrl });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

  // Fresh throwaway database: wipe in child-first order.
  await prisma.chatMessage.deleteMany();
  await prisma.rating.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.creditTransaction.deleteMany();
  await prisma.swap.deleteMany();
  await prisma.dish.deleteMany();
  await prisma.oTP.deleteMany();
  await prisma.user.deleteMany();

  // Same shape as lib/jwt.ts signToken: { userId, role }, HS256, 7 days.
  const mintToken = (userId: string, role: string): string =>
    jwt.sign({ userId, role }, jwtSecret, {
      algorithm: "HS256",
      expiresIn: "7d",
    });

  const cook = await prisma.user.create({
    data: {
      name: "E2E Cook",
      email: "e2e-cook@test.local",
      emailVerified: true,
      authProvider: "GOOGLE",
      role: "COOK",
      credits: 100,
      phone: "+923001111111",
    },
  });
  const buyer = await prisma.user.create({
    data: {
      name: "E2E Buyer",
      email: "e2e-buyer@test.local",
      emailVerified: true,
      authProvider: "GOOGLE",
      role: "BUYER",
      credits: 100,
      phone: "+923002222222",
    },
  });
  const noDish = await prisma.user.create({
    data: {
      name: "E2E Carol",
      email: "e2e-nodish@test.local",
      emailVerified: true,
      authProvider: "GOOGLE",
      role: "BUYER",
      credits: 100,
      phone: "+923003333333",
    },
  });

  const state = {
    users: {
      cook: {
        id: cook.id,
        name: cook.name,
        email: cook.email,
        credits: cook.credits,
        token: mintToken(cook.id, cook.role),
      },
      buyer: {
        id: buyer.id,
        name: buyer.name,
        email: buyer.email,
        credits: buyer.credits,
        token: mintToken(buyer.id, buyer.role),
      },
      noDish: {
        id: noDish.id,
        name: noDish.name,
        email: noDish.email,
        credits: noDish.credits,
        token: mintToken(noDish.id, noDish.role),
      },
    },
  };
  mkdirSync(dirname(STATE_PATH), { recursive: true });
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));

  await prisma.$disconnect();
  await pool.end();
}
