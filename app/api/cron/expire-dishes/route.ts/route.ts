import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { unauthorized } from "@/lib/middleware";

export const dynamic = "force-dynamic";

// Daily sweep (Vercel Cron; Hobby plans run crons at most once per day):
// expire dishes whose pickup window has closed. Only AVAILABLE dishes
// are touched, so RESERVED dishes and in-flight swaps are never affected.
// The swap route itself is the real guard against stale dishes; this
// endpoint is housekeeping only.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");
  if (!secret || authorization !== `Bearer ${secret}`) {
    return unauthorized();
  }

  const result = await prisma.dish.updateMany({
    where: { status: "AVAILABLE", pickupTo: { lt: new Date() } },
    data: { status: "EXPIRED" },
  });

  return NextResponse.json({ expired: result.count });
}
