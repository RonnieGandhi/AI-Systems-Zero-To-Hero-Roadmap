import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";

export const metadata: Metadata = {
  title: "Privacy Policy – The Design Round",
  description: "Privacy Policy and user data protection details for The Design Round.",
  alternates: {
    canonical: "https://thedesignround.com/privacy",
  },
};

export default function PrivacyPolicyPage() {
  return (
    <SiteShell showSectionSwitcher={false}>
      <article className="policy-container">
        <h1>Privacy Policy</h1>
        <p className="policy-meta">Last updated: {new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</p>
        
        <p className="policy-lead">
          At The Design Round ("TDR", "we", "us", or "our"), accessible from <a href="https://thedesignround.com">https://thedesignround.com</a>, one of our main priorities is the privacy of our visitors. This Privacy Policy document contains types of information that is collected and recorded by TDR and how we use it, in compliance with global data protection regulations including GDPR, CCPA, and others.
        </p>

        <h2>1. Information We Collect</h2>
        <p>
          We want to make your experience as frictionless as possible. We collect and process the following categories of information:
        </p>
        <ul>
          <li>
            <strong>Authentication & Profile Data:</strong> When you sign in using our third-party authentication providers, we verify your identity token. This securely shares your sub-ID, display name, verified email address, and profile photo URL.
          </li>
          <li>
            <strong>Usage & Technical Data:</strong> We may log internet protocol (IP) addresses, browser type, Internet Service Provider (ISP), date and time stamp, referring/exit pages, and the number of clicks. 
          </li>
          <li>
            <strong>User-Generated Content:</strong> Your interview prep progress, stars, bookmarks, custom notes, and interactions with our learning paths.
          </li>
        </ul>

        <h2>2. How We Use Your Information</h2>
        <p>We use the information we collect in various ways, including to:</p>
        <ul>
          <li>Provide, operate, and maintain our technical prep platform</li>
          <li>Improve, personalize, and expand our system design and LLD contents</li>
          <li>Understand and analyze how you interact with our worksheets and sheets</li>
          <li>Sync your learning progress and custom notes across devices securely</li>
          <li>Send you essential updates, roadmap milestones, or product newsletter communications (only if you subscribe)</li>
          <li>Prevent spam, security exploits, and fraudulent activities</li>
        </ul>

        <h2>3. Cookies and Local Storage</h2>
        <p>
          TDR uses "cookies" and local browser storage to optimize your experience. These are used to store your preferences, authentication tokens, and offline prep progress. You can choose to disable cookies through your individual browser options, though this may prevent some features of our site from functioning properly.
        </p>

        <h2>4. Third-Party Services & International Transfers</h2>
        <p>
          We integrate standard, high-performance third-party tools. Your data may be transferred to, and processed in, countries other than the country in which you are resident.
        </p>
        <ul>
          <li>
            <strong>Google Analytics:</strong> We use Google Analytics to measure site activity. You can choose to block Google Analytics via your browser settings.
          </li>
          <li>
            <strong>Cloud Database Providers:</strong> Your profile data is stored securely on cloud database infrastructure. We rely on legally-provided mechanisms (like Standard Contractual Clauses) to lawfully transfer data across borders.
          </li>
        </ul>

        <h2>5. Global Data Privacy Rights (GDPR, CCPA, & More)</h2>
        <p>
          We fully respect your data privacy rights under international regulations. Depending on your location, you may be entitled to the following:
        </p>
        <ul>
          <li><strong>Right to Know & Access:</strong> You can request copies of your personal data stored in our database.</li>
          <li><strong>Right to Rectification:</strong> You can request that we correct any information you believe is inaccurate or incomplete.</li>
          <li><strong>Right to Erasure ("Right to be Forgotten"):</strong> You can request that we delete all your user profile records and generated content from our databases.</li>
          <li><strong>Right to Restrict Processing & Data Portability:</strong> You can request limits on how we use your data, and request your data in a structured, commonly used format.</li>
          <li><strong>Right to Opt-Out (CCPA):</strong> We do not "sell" your personal information as defined by the CCPA.</li>
        </ul>
        <p>
          If you wish to exercise any of these rights, please contact us directly at: <strong>contact@thedesignround.com</strong>. We have one month to respond to your request.
        </p>

        <h2>6. Children's Information</h2>
        <p>
          Our platform is intended for professional development. We do not knowingly collect any Personal Identifiable Information from children under the age of 16. If you think that your child provided this kind of information on our website, we strongly encourage you to contact us immediately and we will do our best efforts to promptly remove such information from our records.
        </p>

        <h2>7. Consent & Updates</h2>
        <p>
          By using our website, you hereby consent to our Privacy Policy and agree to its terms. We may update this policy periodically. We will notify you of any changes by posting the new Privacy Policy on this page.
        </p>
      </article>
    </SiteShell>
  );
}
