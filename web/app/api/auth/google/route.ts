import { NextResponse } from "next/server";
import { OAuth2Client } from "google-auth-library";
import { createClient } from "@supabase/supabase-js";
import { createHmac, createHash } from "crypto";

function signSession(userId: string): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error("SESSION_SECRET environment variable is missing.");
  }
  const sig = createHmac("sha256", secret)
    .update(userId)
    .digest("hex");
  return `${userId}.${sig}`;
}
const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "1041938531065-defaultplaceholder.apps.googleusercontent.com";
const client = new OAuth2Client(GOOGLE_CLIENT_ID);

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

// Create Supabase client
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

if (!supabase) {
  console.warn("⚠️ SUPABASE_URL or SUPABASE_KEY is missing in Next.js environment. Database integrations will run in mock mode.");
}

export async function POST(request: Request) {
  try {
    const { credential } = await request.json();

    if (!credential) {
      return NextResponse.json(
        { success: false, message: "No Google ID token credential provided." },
        { status: 400 }
      );
    }

    // Verify the Google ID token securely

    try {
      // Verify the Google ID token securely
      const ticket = await client.verifyIdToken({
        idToken: credential,
        audience: GOOGLE_CLIENT_ID,
      });

      const payload = ticket.getPayload();

      if (!payload) {
        return NextResponse.json(
          { success: false, message: "Failed to parse Google ID token payload." },
          { status: 400 }
        );
      }

      const { sub: userId, email, name, picture } = payload;
      // User successfully verified

      // Asynchronously upsert/save the captured user email profile in Supabase
      let resolvedUsername = "";
      if (supabase) {
        try {
          // Check if user already exists
          const { data: existingUser } = await supabase
            .from("users")
            .select("username")
            .eq("id", userId)
            .single();

          if (existingUser) {
            resolvedUsername = existingUser.username || "";
            // Update existing user (preserve their custom username)
            const { error } = await supabase
              .from("users")
              .update({
                email,
                name,
                image_url: picture,
                last_login_at: new Date().toISOString(),
              })
              .eq("id", userId);

            if (error) console.error("❌ Supabase DB user update failed:", error.message);
          } else {
            // New user: generate a clean, URL-safe, collision-proof default username
            // Formula matches SQL: <clean_alphanumeric_name>_<5_char_md5_hash>
            let rawSource = "";
            if (name && name.trim()) {
              rawSource = name;
            } else if (email && email.trim()) {
              // Strip any bot prefix if present
              rawSource = email.split("@")[0].replace(/^bot[0-9]*\./i, "");
            } else {
              rawSource = "user";
            }

            // Lowercase, strip all non-alphanumeric characters, and cap at 14 chars
            const cleanBase = rawSource
              .toLowerCase()
              .trim()
              .replace(/[^a-z0-9]/g, "")
              .slice(0, 14) || "user";

            // Standard MD5 hash matching PostgreSQL's SUBSTRING(MD5(id) FROM 1 FOR 5)
            const hashSuffix = createHash("md5").update(userId).digest("hex").slice(0, 5);
            let candidateUsername = `${cleanBase}_${hashSuffix}`;

            // Check if username is already taken to ensure 100% collision safety
            const { data: collisionUser } = await supabase
              .from("users")
              .select("id")
              .eq("username", candidateUsername)
              .maybeSingle();

            if (collisionUser) {
              const randomSalt = Math.random().toString(36).slice(2, 6);
              candidateUsername = `${candidateUsername.slice(0, 15)}_${randomSalt}`;
            }

            resolvedUsername = candidateUsername;
            
            const { error } = await supabase
              .from("users")
              .insert({
                id: userId,
                email,
                name,
                username: resolvedUsername,
                image_url: picture,
                last_login_at: new Date().toISOString(),
              });

            if (error) console.error("❌ Supabase DB user insert failed:", error.message);
          }
        } catch (dbError) {
          console.error("❌ Database connection error saving to Supabase:", dbError);
        }
      } else {
        console.warn("⚠️ Supabase is not configured. User email capture bypassed (running in edge mock mode).");
      }

      const response = NextResponse.json({
        success: true,
        message: "Authentication successful",
        user: {
          id: userId,
          email,
          name,
          picture,
          username: resolvedUsername,
        },
      });

      response.cookies.set("tdr_session", signSession(userId), {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: 60 * 60 * 24 * 30, // 30 days
        path: "/",
      });

      return response;
    } catch (verifyError: unknown) {
      console.error("Google ID token verification failed:", verifyError);
      const errorMsg = verifyError instanceof Error ? verifyError.message : String(verifyError);

      // Support simulated offline development bypass
      if (credential === "mock-google-token-hld-prep" && process.env.NODE_ENV !== "production") {
        const response = NextResponse.json({
          success: true,
          message: "Mock Authentication successful",
          user: {
            id: "mock-12345",
            email: "ronnie.gandhi@thedesignround.com",
            name: "Ronnie Gandhi",
            picture: "https://lh3.googleusercontent.com/a/default-user=s96-c",
          },
        });

        response.cookies.set("tdr_session", signSession("mock-12345"), {
          httpOnly: true,
          secure: false, // We know it's not production because of the if-check above
          sameSite: "lax",
          maxAge: 60 * 60 * 24 * 30, // 30 days
          path: "/",
        });

        return response;
      }

      return NextResponse.json(
        { success: false, message: "Invalid Google ID token.", error: errorMsg },
        { status: 401 }
      );
    }
  } catch (err: unknown) {
    console.error("API error inside /api/auth/google Route Handler:", err);
    const errorMsg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { success: false, message: "Server error during authentication.", error: errorMsg },
      { status: 500 }
    );
  }
}
