import type { Metadata } from "next";
import { ContactLink, LegalPage, List, Section } from "@/components/LegalPage";
import { KEEP_ACTIONS_DAYS, KEEP_ADDRESS_DAYS } from "@/lib/db/tidy";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `What ${LEGAL.product} collects, why, who processes it, and how to have it deleted.`,
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro={`${LEGAL.product} (${LEGAL.site}) maps public GitHub repositories and creates software designs and UML diagrams. It is run by ${LEGAL.operator}, an individual developer in India ("we", "us"). This policy explains what we collect when you use ${LEGAL.product}, why, who else processes it, and how you can have it removed.`}
    >
      <Section title="Repository Ask">
        <p>We send each question, repository context and selected excerpts of public files at the analysed commit to our AI provider to answer it. Your recent questions and answers about the same repository and commit are sent with your next question so answers can follow up. Avoid sharing credentials or personal information. We record usage, including IP address, time and cost, to apply limits.</p>
        <p>Guest questions and answers are kept in this browser’s local storage (up to 20 per repository and commit). Anyone using this browser profile may see them. Signed-in history is stored in your account until you clear it or delete the account. The last 20 answers appear on the page.</p>
        <p>When you send feedback, we store your message, optional rating, page path, browser information and account email or optional guest email. We use a hashed network address to limit submissions. We link map and answer ratings to your account or guest cookie. Guest answer ratings reference a usage event without storing your question or answer text.</p>
        <p>Use Clear history in Ask to remove history for the displayed commit. Clearing site data removes all guest history in that browser. Clearing answers does not reset usage limits or delete usage records. Backups expire on the schedule below.</p>
        <p>We may use your questions, answers and feedback to improve the service and train or tune the models that power it. We do not sell your personal data, and we do not use it for advertising.</p>
        <p>If you choose "Use your own AI", your question and the public source files it needs go from your browser to the AI account you sign in with, through TensorPass AI Connect. That provider's privacy policy applies.</p>
      </Section>
      <Section title="What we collect">
        <List>
          <li>
            <strong>Account details:</strong> your name and email address. If you sign in with Google or GitHub, we receive your name, your
            verified email address and your account ID from that provider; we never see your Google or GitHub password. If you sign up with an
            email and password, we store only a one-way hash of your password, never the password itself.
          </li>
          <li>
            <strong>What you create:</strong> the prompts and follow-up messages you send, and the designs, diagrams and explanations generated
            for them, including earlier versions.
          </li>
          <li>
            <strong>Repository diagrams:</strong> when you click &ldquo;Generate diagram&rdquo; for a public GitHub repository, we record that the
            analysis was started (by your account, or your guest ID and IP address) to apply the daily limits. The diagram itself is about
            the public repository, not about you, and is shown publicly to anyone who opens that repository&apos;s page.
          </li>
          <li>
            <strong>Feedback:</strong> thumbs up or down, tags and comments you leave on diagrams.
          </li>
          <li>
            <strong>Usage and security data:</strong> the IP address and time of each generation (to enforce usage limits and prevent abuse),
            and standard server logs. We also record important account actions (signing in, wrong passwords, password resets and deleting
            an account) with the time and network address, never a password or code.
          </li>
          <li>
            <strong>Error reports:</strong> when something breaks in the app or on our server, a technical report of the error (what failed,
            the page, and your browser and device type). We turn off the collection of IP addresses and cookies for these reports.
          </li>
          <li>
            <strong>Product analytics:</strong> which pages are visited and which features are used (for example that a design was made, an
            export downloaded or a share link created), with your browser type and rough location. It is linked to your account ID when you
            are signed in, never to your email, and never includes your prompts or diagrams.
          </li>
          <li>
            <strong>If you use {LEGAL.product} without an account (guest mode):</strong> we do not store your prompts or diagrams. Your chat
            stays in your browser tab and is gone when you close it, unless you sign in and choose to save it. To count your free designs we
            record a random guest ID (kept in a cookie), your IP address and the time of each generation.
          </li>
        </List>
      </Section>

      <Section title="How we use it">
        <List>
          <li>To sign you in, keep your chats together and show you your history.</li>
          <li>To generate designs and diagrams from your prompts.</li>
          <li>To send you service emails, such as sign-up verification and password-reset codes. We do not send marketing email.</li>
          <li>To enforce usage limits, keep the service secure and fix problems.</li>
          <li>To understand which features are used and where people get stuck, so we can improve {LEGAL.product}.</li>
          <li>
            To evaluate and improve {LEGAL.product}: diagrams you rate, with their prompts and feedback, may be used to measure quality and to
            train or tune the models that power {LEGAL.product}.
          </li>
        </List>
        <p>
          We do not sell your personal data, and we do not use it for advertising.
        </p>
      </Section>

      <Section title="Who else processes it">
        <p>We use a small number of service providers, each only for the purpose listed:</p>
        <List>
          <li>
            <strong>AI model provider (currently OpenAI):</strong> your prompts and the design being worked on are sent to generate the design
            and diagrams. For repository diagrams, the public repository&apos;s file names, README and some of its files are sent instead.
          </li>
          <li>
            <strong>GitHub:</strong> we read public repositories&apos; details and files from GitHub when a repository diagram is made or
            checked for newer commits. We never read private repositories.
          </li>
          <li>
            <strong>Amazon Web Services:</strong> hosting of the app and database (Sydney, Australia) and sending of service emails (Amazon SES).
          </li>
          <li>
            <strong>Google and GitHub:</strong> only if you choose to sign in with them.
          </li>
          <li>
            <strong>Cloudflare Turnstile:</strong> when you generate without an account, Cloudflare checks that the request comes from a
            real browser and not an automated script. It sees technical details of your browser and your IP address for this check only,
            and does not use them for advertising.
          </li>
          <li>
            <strong>Sentry (EU region):</strong> receives the error reports described above, to help us find and fix problems.
          </li>
          <li>
            <strong>PostHog (US region):</strong> receives the product analytics described above. It does not set cookies or store anything
            in your browser for us.
          </li>
        </List>
        <p>
          This means your data is stored and processed outside India, including in Australia, the European Union and the United States. We may also disclose data
          if the law requires it.
        </p>
      </Section>

      <Section title="Share links">
        <p>
          If you create a share link for a design, anyone who has the link can view that design version (its request, summary,
          requirements and diagrams) and download its files, without signing in, until you turn the link off or delete the chat. A
          shared page never shows your name, email, other versions or other chats. Shared pages are hidden from search engines, but
          apps you paste the link into (for example a chat app) may fetch it to show a preview.
        </p>
      </Section>

      <Section title="Cookies">
        <p>
          We use two essential cookies: one keeps you signed in, and one holds a random guest ID so free designs without an account can be
          counted (it lasts 30 days and contains nothing about you). We do not use advertising or tracking cookies. Our analytics
          (PostHog) runs without cookies and stores nothing in your browser.
        </p>
      </Section>

      <Section title="How long we keep it">
        <List>
          <li>Account details, chats and designs are kept while your account exists.</li>
          <li>
            Deleting a chat removes it from your history. We may keep a copy of deleted chats and their feedback to improve {LEGAL.product},
            unless you ask us to erase your data (see below).
          </li>
          <li>
            Deleting your account (Settings, then Delete account) erases it at once with all its chats, including deleted ones, designs,
            feedback, share links and sign-in methods. Records of when designs were made stay, without your account, for rate limits and
            costs. So does a record that an account was deleted, with a code made from your email that cannot be turned back into it. Usage
            statistics already sent to PostHog stay there under your former account ID, which no longer leads to a name or an email.
          </li>
          <li>Network addresses in usage records are erased after {KEEP_ADDRESS_DAYS} days. Records of account actions are deleted after {KEEP_ACTIONS_DAYS} days.</li>
          <li>Database backups are kept for up to 14 days and then deleted.</li>
          <li>Sign-in and password-reset codes expire within minutes and are stored only as hashes.</li>
        </List>
      </Section>

      <Section title="Your choices and rights">
        <p>
          You can ask us to show you the personal data we hold about you, correct it, or erase your account and everything linked to it,
          including deleted chats and feedback; you can erase your account yourself under Settings. You can also withdraw your consent to our use of your data at any time by asking us to erase it.
          Email <ContactLink /> from the address on your account and we will respond within 30 days. These rights include those under India&apos;s
          Digital Personal Data Protection Act, 2023.
        </p>
      </Section>

      <Section title="Security">
        <p>
          Connections to {LEGAL.product} use HTTPS. Passwords and one-time codes are stored only as hashes, the database is not reachable from
          the internet, and access to it is limited to the operator. No system is perfectly secure, so please do not put passwords, API keys or
          other secrets in your prompts.
        </p>
      </Section>

      <Section title="Children">
        <p>{LEGAL.product} is meant for people aged 18 and over. We do not knowingly collect data from children.</p>
      </Section>

      <Section title="Changes to this policy">
        <p>
          If we change this policy, we will update the date at the top of this page, and for significant changes we will tell signed-in users
          before the change takes effect.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          Questions or requests about your data: <ContactLink />.
        </p>
      </Section>
    </LegalPage>
  );
}
