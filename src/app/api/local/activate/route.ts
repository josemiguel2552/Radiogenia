import { NextResponse } from "next/server";
import { checkLicense } from "@/lib/license";
import { readLocalLicense, writeLocalLicense } from "@/lib/local-license";
import { isLocalMode } from "@/lib/local-mode";

/**
 * Stores a licence on this machine, once it has been verified.
 *
 * Only reachable in the downloadable build: on the hosted product there is
 * no licence file to write and no caller who should be writing one, so the
 * route does not exist there at all.
 */
/** What the installed copy is licensed for, for the account panel. */
export async function GET() {
  if (!isLocalMode()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const check = checkLicense(readLocalLicense());
  return NextResponse.json({
    valid: check.valid,
    reason: check.reason,
    email: check.payload?.email ?? null,
    plan: check.payload?.plan ?? null,
    daysLeft: check.daysLeft,
  });
}

export async function POST(request: Request) {
  if (!isLocalMode()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let token = "";
  try {
    const body = (await request.json()) as { token?: string };
    token = body.token || "";
  } catch {
    return NextResponse.json({ valid: false, reason: "malformed" }, { status: 400 });
  }

  const check = checkLicense(token);
  if (!check.valid) {
    // The reason travels so the screen can say something the user can act
    // on — renew, re-copy, reinstall — instead of "invalid licence".
    return NextResponse.json({ valid: false, reason: check.reason }, { status: 400 });
  }

  try {
    writeLocalLicense(token);
  } catch {
    return NextResponse.json({ valid: false, reason: "save" }, { status: 500 });
  }

  return NextResponse.json({
    valid: true,
    email: check.payload?.email,
    plan: check.payload?.plan,
    daysLeft: check.daysLeft,
  });
}
