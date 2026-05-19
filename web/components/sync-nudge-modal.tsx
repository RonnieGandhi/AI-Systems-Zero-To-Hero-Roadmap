"use client";

import { useEffect, useState } from "react";

export function SyncNudgeModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);

  useEffect(() => {
    const handleShowNudge = () => {
      // Verify the user is a guest (not logged in) and hasn't permanently opted out
      const storedUser = localStorage.getItem("tdr_user");
      const hideNudge = localStorage.getItem("tdr_hide_sync_nudge") === "true";
      if (!storedUser && !hideNudge) {
        setIsOpen(true);
      }
    };

    window.addEventListener("tdr-show-login-nudge", handleShowNudge);
    return () => {
      window.removeEventListener("tdr-show-login-nudge", handleShowNudge);
    };
  }, []);

  useEffect(() => {
    if (isOpen && window.google?.accounts?.id) {
      try {
        // Retrieve dynamic client ID just like GoogleOneTap does
        const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "1041938531065-defaultplaceholder.apps.googleusercontent.com";

        // Re-render standard official Google button inside our modal's safe container!
        window.google.accounts.id.renderButton(
          document.getElementById("google-nudge-btn-container"),
          {
            theme: "outline",
            size: "large",
            width: 260,
            shape: "pill",
          }
        );
      } catch (e) {
        console.error("Failed to render Google button inside nudge modal:", e);
      }
    }
  }, [isOpen]);

  // Listen for login changes to automatically close the modal if they sign in!
  useEffect(() => {
    if (!isOpen) return;
    const handleAuthChange = () => {
      const stored = localStorage.getItem("tdr_user");
      if (stored) {
        setIsOpen(false);
      }
    };
    window.addEventListener("tdr-auth-change", handleAuthChange);
    return () => {
      window.removeEventListener("tdr-auth-change", handleAuthChange);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleContinueAsGuest = () => {
    if (dontShowAgain) {
      localStorage.setItem("tdr_hide_sync_nudge", "true");
    }
    setIsOpen(false);
  };

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-filter backdrop-blur-md"
      style={{ background: "rgba(0, 0, 0, 0.45)" }}
    >
      <div 
        className="relative w-full max-w-md p-7 text-center rounded-2xl border shadow-2xl flex flex-col items-center gap-5 transition-all animate-in fade-in zoom-in-95 duration-200"
        style={{ 
          background: "color-mix(in srgb, var(--bg-panel), transparent 4%)",
          borderColor: "var(--line)",
          color: "var(--fg)"
        }}
      >
        {/* Elegant Header Graphic */}
        <div 
          className="w-16 h-16 rounded-full flex items-center justify-center text-3xl shadow-sm border"
          style={{
            background: "color-mix(in srgb, var(--accent-2), transparent 90%)",
            borderColor: "color-mix(in srgb, var(--accent-2), transparent 70%)"
          }}
        >
          🚀
        </div>

        {/* Title */}
        <div>
          <h2 
            className="font-bold text-xl leading-snug tracking-tight"
            style={{ fontFamily: "var(--font-sans), sans-serif" }}
          >
            Sync Your Progress Across Devices
          </h2>
          <p 
            className="text-sm mt-3 leading-relaxed"
            style={{ color: "var(--muted)" }}
          >
            Great work! You have checked off <strong>5 items</strong>. We are saving your progress locally in this browser, but to sync across your phone and laptop and guarantee you never lose it, sign in in 1-click.
          </p>
        </div>

        {/* Official Secure Google Sign-In Button */}
        <div className="w-full flex justify-center py-1">
          <div id="google-nudge-btn-container" style={{ minHeight: "44px" }}></div>
        </div>

        {/* Don't show again Checkbox */}
        <label className="flex items-center gap-2 cursor-pointer select-none text-sm mt-2">
          <input 
            type="checkbox"
            checked={dontShowAgain}
            onChange={(e) => setDontShowAgain(e.target.checked)}
            className="accent-emerald-600 rounded border-gray-300 focus:ring-emerald-500"
            style={{ 
              accentColor: "var(--accent-2)",
              width: "16px",
              height: "16px"
            }}
          />
          <span style={{ color: "var(--muted)" }}>Don't show this message again</span>
        </label>

        {/* Secondary Continue Action */}
        <button
          onClick={handleContinueAsGuest}
          className="text-xs font-semibold hover:underline cursor-pointer transition-colors"
          style={{ 
            color: "var(--accent-2)",
            background: "none",
            border: "none",
            padding: "4px 8px"
          }}
        >
          Continue as Guest
        </button>
      </div>
    </div>
  );
}
