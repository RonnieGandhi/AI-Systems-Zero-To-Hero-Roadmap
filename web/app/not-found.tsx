import Link from "@/components/link";
import { SiteShell } from "@/components/site-shell";

export default function NotFound() {
  return (
    <SiteShell showSectionSwitcher={false}>
      <div className="not-found-container" style={{ 
        display: "flex", 
        flexDirection: "column", 
        alignItems: "center", 
        justifyContent: "center", 
        minHeight: "60vh",
        textAlign: "center",
        padding: "2rem"
      }}>
        <h1 style={{ fontSize: "6rem", fontWeight: "800", marginBottom: "1rem", color: "var(--color-text)" }}>404</h1>
        <h2 style={{ fontSize: "2rem", fontWeight: "600", marginBottom: "1.5rem", color: "var(--color-text-muted)" }}>Page Not Found</h2>
        <p style={{ fontSize: "1.1rem", marginBottom: "2rem", color: "var(--color-text-muted)", maxWidth: "500px" }}>
          We couldn't find the page you were looking for. It might have been moved, renamed, or deleted.
        </p>
        <Link 
          prefetch={false}
          href="/" 
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "0.75rem 1.5rem",
            backgroundColor: "var(--color-brand)",
            color: "#fff",
            fontWeight: "600",
            borderRadius: "0.5rem",
            textDecoration: "none",
            transition: "opacity 0.2s ease"
          }}
        >
          Return to Home
        </Link>
      </div>
    </SiteShell>
  );
}
