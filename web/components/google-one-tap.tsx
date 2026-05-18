"use client";

import { useEffect, useState } from "react";

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    google?: any;
  }
}

export function GoogleOneTap() {
  const [user, setUser] = useState<{ name: string; email: string; picture: string } | null>(null);

  useEffect(() => {
    // 1. Inject the Google Identity Services script if not already present
    if (document.getElementById("google-gis-script")) {
      initGoogleOneTap();
      return;
    }

    const script = document.createElement("script");
    script.id = "google-gis-script";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      initGoogleOneTap();
    };
    document.body.appendChild(script);

    return () => {
      // Keep script loaded
    };
  }, []);

  function initGoogleOneTap() {
    if (!window.google?.accounts?.id) {
      console.warn("Google Identity Services SDK failed to load.");
      return;
    }

    // Default to the official demo OAuth client ID if local env isn't defined yet
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "1041938531065-defaultplaceholder.apps.googleusercontent.com";
    try {
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async (response: { credential: string }) => {
          console.log("Google One Tap credential received:", response.credential);
          
          // Send the credential token to our native Next.js API Route Handler
          try {
            const res = await fetch("/api/auth/google", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ credential: response.credential }),
            });
            const data = await res.json();
            if (data.success) {
              console.log("Authenticated successfully with backend:", data.user);
              setUser(data.user);
            } else {
              console.error("Backend auth failed:", data.message);
            }
          } catch (err) {
            console.error("Failed to connect to authentication backend:", err);
          }
        },
        auto_select: false,
        cancel_on_tap_outside: false,
      });

      // Display the One Tap prompt without blocking content
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      window.google.accounts.id.prompt((notification: any) => {
        if (notification.isNotDisplayed()) {
          console.log("One Tap prompt not displayed:", notification.getNotDisplayedReason());
        } else if (notification.isSkippedMoment()) {
          console.log("One Tap skipped:", notification.getSkippedReason());
        } else if (notification.isDismissedMoment()) {
          console.log("One Tap dismissed:", notification.getDismissedReason());
        }
      });
    } catch (e) {
      console.error("Error initializing Google One Tap:", e);
    }
  };

  if (!user) return null;

  return (
    <div className="user-profile-badge">
      <img src={user.picture} alt={user.name} className="user-avatar" />
      <div className="user-info">
        <span className="user-name">{user.name}</span>
        <span className="user-email">{user.email}</span>
      </div>
      <button 
        type="button"
        className="logout-btn" 
        onClick={() => {
          setUser(null);
          if (window.google?.accounts?.id) {
            window.google.accounts.id.disableAutoSelect();
            initGoogleOneTap();
          }
        }}
      >
        Sign Out
      </button>
    </div>
  );
}
