import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";

export const metadata: Metadata = {
  title: "Terms of Service – The Design Round",
  description: "Terms of Service agreement for The Design Round users.",
  alternates: {
    canonical: "https://thedesignround.com/terms",
  },
};

export default function TermsOfServicePage() {
  return (
    <SiteShell showSectionSwitcher={false}>
      <article className="policy-container">
        <h1>Terms of Service</h1>
        <p className="policy-meta">Last updated: {new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</p>

        <p className="policy-lead">
          Welcome to The Design Round ("TDR")! These terms and conditions outline the rules and regulations for the use of our Website, located at <a href="https://thedesignround.com">https://thedesignround.com</a>.
        </p>

        <p>
          By accessing this website we assume you accept these terms and conditions in full. Do not continue to use The Design Round if you do not agree to take all of the terms and conditions stated on this page.
        </p>

        <h2>1. Intellectual Property Rights</h2>
        <p>
          Unless otherwise stated, TDR and/or its licensors own the intellectual property rights for all material on The Design Round. All intellectual property rights are reserved. You may access this from The Design Round for your own personal educational use subjected to restrictions set in these terms and conditions.
        </p>
        <p>You must not:</p>
        <ul>
          <li>Republish material, case studies, or design pattern articles from The Design Round</li>
          <li>Sell, rent or sub-license material from The Design Round</li>
          <li>Reproduce, duplicate, copy, or scrape material or architecture diagrams from The Design Round</li>
          <li>Redistribute content from The Design Round to competitive learning platforms or public repositories</li>
        </ul>

        <h2>2. User Accounts & Acceptable Use</h2>
        <p>
          When you authorize a session using our authentication providers, you agree to provide accurate and complete verified profile information. You are solely responsible for maintaining the privacy of your session and account details.
        </p>
        <p>
          You agree not to use the Website in any way that causes, or may cause, damage to the Website or impairment of the availability or accessibility of the Website. We reserve the right to suspend accounts, wipe entries, or block access if any user attempts malicious activities, reverse-engineering of our systems, spamming of requests, or scraping of resources.
        </p>

        <h2>3. User Generated Content & Notes</h2>
        <p>
          TDR allows users to write custom study notes on system design problems. You retain ownership of any notes you write, but you grant TDR a worldwide, irrevocable, non-exclusive, royalty-free license to store, transmit, and sync these notes on your behalf. Notes must not contain illegal, offensive, defamatory, or copyright-violating text.
        </p>

        <h2>4. Content Disclaimer & Limitation of Liability</h2>
        <p>
          The system design architectures, clean code templates, UML class diagrams, and distributed estimation guides hosted on TDR are for educational and interview preparation purposes only. Tech stacks and best practices evolve rapidly, and TDR does not guarantee the absolute accuracy of the information provided.
        </p>
        <p>
          To the maximum extent permitted by applicable law, we exclude all representations, warranties, and conditions relating to our website and the use of this website. We shall not be held liable for any direct, indirect, or consequential loss or damage arising under these terms and conditions or in connection with our website.
        </p>

        <h2>5. DMCA & Copyright Infringement</h2>
        <p>
          We respect the intellectual property rights of others. If you believe that your intellectual property right is infringed by any content on the site, please write to us at <strong>contact@thedesignround.com</strong> with a written description of the alleged infringement.
        </p>

        <h2>6. Dispute Resolution & Governing Law</h2>
        <p>
          These terms and conditions are governed by and construed in accordance with the laws of Karnataka, India. Any dispute arising out of or in connection with these terms shall be subject to the exclusive jurisdiction of the courts of Bengaluru, Karnataka, India. 
        </p>
        <p>
          If you access the Website from a location outside of India, you are responsible for compliance with all local laws.
        </p>

      </article>
    </SiteShell>
  );
}
