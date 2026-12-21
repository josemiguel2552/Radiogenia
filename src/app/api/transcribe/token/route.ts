export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { checkDictationLimit } from "@/lib/auth-helpers";
import { verifyRemoteDictationToken, REMOTE_DICTATION_HEADER } from "@/lib/remote-dictation";
import { toErrorResponse } from "@/lib/api-error";

const TEMP_KEY_TTL = 120;

async function createTemporaryKey(apiKey: string): Promise<string> {
  const projectRes = await fetch("https://api.deepgram.com/v1/projects", {
    headers: { Authorization: `Token ${apiKey}` },
  });
  if (!projectRes.ok) throw new Error("Failed to fetch Deepgram projects");
  const { projects } = await projectRes.json();
  if (!projects?.length) throw new Error("No Deepgram projects found");
  const projectId = projects[0].project_id;

  const keyRes = await fetch(`https://api.deepgram.com/v1/projects/${projectId}/keys`, {
    method: "POST",
    headers: {
      Authorization: `Token ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      comment: `radiogenia-temp-${Date.now()}`,
      scopes: ["usage:write"],
      time_to_live_in_seconds: TEMP_KEY_TTL,
    }),
  });
  if (!keyRes.ok) throw new Error("Failed to create temporary Deepgram key");
  const { key } = await keyRes.json();
  return key;
}

/**
 * Short-lived access token, for provider accounts whose key may not create
 * other keys. Presented by the browser as "bearer" instead of "token".
 */
async function createGrantToken(apiKey: string): Promise<string> {
  const res = await fetch("https://api.deepgram.com/v1/auth/grant", {
    method: "POST",
    headers: { Authorization: `Token ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ttl_seconds: TEMP_KEY_TTL }),
  });
  if (!res.ok) throw new Error(`Grant refused (${res.status})`);
  const { access_token } = await res.json();
  if (!access_token) throw new Error("Grant returned no token");
  return access_token;
}

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    const userId = user?.id
      || verifyRemoteDictationToken(req.headers.get(REMOTE_DICTATION_HEADER))?.userId;
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const dgKey = process.env.DEEPGRAM_API_KEY;
    if (!dgKey) {
      console.error("[transcribe/token] DEEPGRAM_API_KEY is not configured");
      return NextResponse.json({ error: "Dictation service unavailable", code: "DICTATION_UNAVAILABLE" }, { status: 503 });
    }

    const quota = await checkDictationLimit(userId);
    if (!quota.allowed && quota.reason === "org_disabled") {
      // Not a quota: this hospital has dictation switched off.
      return NextResponse.json({
        error: "Voice dictation is not enabled for your hospital",
        code: "DICTATION_DISABLED",
      }, { status: 403 });
    }
    if (!quota.allowed) {
      return NextResponse.json({
        error: "Dictation limit reached",
        code: "DICTATION_LIMIT",
      }, { status: 429 });
    }

    // The browser only ever gets a credential that expires in minutes. The
    // account key must never be the fallback: it does not expire, and anyone
    // with the page open could read it and spend on it.
    let key: string;
    let scheme: "token" | "bearer" = "token";
    try {
      key = await createTemporaryKey(dgKey);
    } catch (keyError) {
      try {
        key = await createGrantToken(dgKey);
        scheme = "bearer";
      } catch (grantError) {
        console.error(
          "[transcribe/token] could not issue a temporary credential — check that DEEPGRAM_API_KEY has permission to create keys:",
          keyError instanceof Error ? keyError.message : keyError,
          "|",
          grantError instanceof Error ? grantError.message : grantError,
        );
        return NextResponse.json({ error: "Dictation service unavailable", code: "DICTATION_UNAVAILABLE" }, { status: 503 });
      }
    }

    return NextResponse.json({
      key,
      scheme,
      expiresInSeconds: TEMP_KEY_TTL,
      quota: {
        usedSeconds: quota.usedSeconds,
        limitSeconds: quota.limitSeconds,
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
