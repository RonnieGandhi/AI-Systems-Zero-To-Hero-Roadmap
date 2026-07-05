import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";

export const metadata: Metadata = {
  title: "Contact Us – The Design Round",
  description: "Get in touch with The Design Round.",
  alternates: {
    canonical: "https://thedesignround.com/contact",
  },
};

export default function ContactPage() {
  return (
    <SiteShell showSectionSwitcher={false}>
      <article className="policy-container">
        <h1>Contact Us</h1>
        
        <p className="policy-lead">
          Have a question, feedback, or just want to say hi? We'd love to hear from you.
        </p>

        <h2>Email</h2>
        <p>
          You can reach us anytime at: <br/>
          <a href="mailto:contact@thedesignround.com" className="font-semibold text-[var(--accent-2)] hover:underline">contact@thedesignround.com</a>
        </p>

        <h2>Office Location</h2>
        <p>
          The Design Round<br/>
          The Innovation Pavilion Block B, Tech Horizon Campus<br/>
          Sarjapura Outer Ring Road, Bengaluru<br/>
          Karnataka 560103<br/>
          India
        </p>
      </article>
    </SiteShell>
  );
}
