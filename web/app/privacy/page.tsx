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
        <p className="policy-meta">Last updated: May 19, 2026</p>
        
        <p className="policy-lead">
          At The Design Round (TDR), accessible from <a href="https://thedesignround.com">https://thedesignround.com</a>, one of our main priorities is the privacy of our visitors. This Privacy Policy document contains types of information that is collected and recorded by TDR and how we use it.
        </p>

        <h2>1. Information We Collect</h2>
        <p>
          We want to make your experience as frictionless as possible. We collect and process the following categories of information:
        </p>
        <ul>
          <li>
            <strong>Authentication Data:</strong> When you sign in using Google One Tap or select another account, we verify your Google ID token. This securely shares your Google account sub-ID, display name, verified email address, and profile photo URL.
          </li>
          <li>
            <strong>Local Browser Storage:</strong> To track your interview prep progress, stars, bookmarks, and custom notes offline without friction, we use your browser's local storage capabilities.
          </li>
          <li>
            <strong>Database Storage (Supabase):</strong> We store your verified user profiles (name, email, avatar image, and last login events) in a secure, administrative database powered by Supabase.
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

        <h2>3. Log Files</h2>
        <p>
          TDR follows a standard procedure of using log files. These files log visitors when they visit websites. The information collected by log files includes internet protocol (IP) addresses, browser type, Internet Service Provider (ISP), date and time stamp, referring/exit pages, and possibly the number of clicks. These are not linked to any information that is personally identifiable.
        </p>

        <h2>4. Third-Party Services & Analytics</h2>
        <p>
          We integrate standard, high-performance third-party tools to analyze usage and verify sessions:
        </p>
        <ul>
          <li>
            <strong>Google Analytics:</strong> We use Google Analytics to measure site activity, popular questions, and sheets engagement. You can choose to block Google Analytics via your browser settings.
          </li>
          <li>
            <strong>Supabase:</strong> Your profile data is stored on secure Supabase cloud nodes. Their privacy practices are governed by their respective standard agreements.
          </li>
        </ul>

        <h2>5. CCPA & GDPR Rights</h2>
        <p>
          We fully respect your data privacy rights under international regulations. You are entitled to the following:
        </p>
        <ul>
          <li><strong>The right to access:</strong> You can request copies of your personal data stored in our database.</li>
          <li><strong>The right to rectification:</strong> You can request that we correct any information you believe is inaccurate.</li>
          <li><strong>The right to erasure ("Right to be Forgotten"):</strong> You can request that we delete all your user profile records from our databases.</li>
        </ul>
        <p>
          If you wish to exercise any of these rights or request complete deletion of your account records, please contact us directly at our administrative console email: <strong>creatermanagementapp@gmail.com</strong>.
        </p>

        <h2>6. Consent</h2>
        <p>
          By using our website, you hereby consent to our Privacy Policy and agree to its terms.
        </p>
      </article>
    </SiteShell>
  );
}
