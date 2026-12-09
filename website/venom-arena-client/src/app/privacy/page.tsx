import type { Metadata } from 'next';
import { ShieldCheck } from 'lucide-react';
import { PageNav } from "@/components/layout/page-nav";
import { SupportEmailLink } from '@/components/support-email-link';

export const metadata: Metadata = {
  title: 'Privacy Policy — NaagMoney',
  description:
    'How we collect, use, and protect your data in NaagMoney.',
  alternates: { canonical: 'https://naagmoney.com/privacy' },
};

// Hard-coded revision date — dynamic new Date() is reviewer-flaggable (audit fix 2026-09-14).
// P1-LEGAL-TEXT: expanded 2026-10-01 with GDPR legal basis, retention periods, international
// transfers, data-subject rights catalogue, EU representative, CCPA opt-out, cookie/tracker
// policy, and expanded children's-privacy section. Update this literal string on every edit.
const UPDATED = 'October 01, 2026';

function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="rounded-xl border border-slate-800 bg-slate-900/30 p-5 sm:p-6">
      <h2 className="text-sm sm:text-base font-bold uppercase tracking-wider text-slate-200 mb-3 flex items-center gap-2">
        <span className="w-1 h-4 rounded-full bg-primary inline-block" />
        {title}
      </h2>
      <div className="space-y-3 text-[13px] sm:text-sm leading-relaxed text-slate-400">{children}</div>
    </section>
  );
}

// Small helper for GDPR legal-basis mapping rows so we don't repeat Tailwind boilerplate.
function LegalBasisRow({
  purpose,
  basis,
  note,
}: {
  purpose: string;
  basis: string;
  note?: string;
}) {
  return (
    <li className="rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2">
      <div className="flex flex-col gap-0.5">
        <span className="text-slate-200 font-semibold">{purpose}</span>
        <span className="text-gold font-mono text-xs">{basis}</span>
        {note && <span className="text-slate-500 text-xs">{note}</span>}
      </div>
    </li>
  );
}

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-300">
        <PageNav />
      <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14 space-y-5">
        {/* Header */}
        <div className="text-center space-y-3 mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 shadow-lg shadow-emerald-500/20">
            <ShieldCheck className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            Privacy Policy
          </h1>
          <p className="text-sm text-slate-400">
            NaagMoney — a global multiplayer championship snake game by{' '}
            <span className="text-slate-200 font-semibold">NaagMoney</span>
          </p>
          <p className="text-xs text-slate-500 font-mono">Last updated: {UPDATED}</p>
        </div>

        <Section title="1. Who We Are">
          <p>
            NaagMoney (&quot;the Game&quot;) is operated by <strong className="text-slate-200">NaagMoney</strong>{' '}
            (&quot;we&quot;, &quot;us&quot;, the &quot;controller&quot;). This policy explains what data the Game
            collects, why, and the choices you have. It applies to the web version and the
            mobile app.
          </p>
          <p>
            You can reach us at any time for privacy questions or data requests at{' '}
            <SupportEmailLink className="text-gold hover:text-gold-bright font-mono underline underline-offset-2" />{' '}
            — this address also serves as our privacy contact for GDPR, CCPA, and UK GDPR
            requests. See Section 11 (EU Representative) for the EU contact where required.
          </p>
        </Section>

        <Section title="2. Data We Collect">
          <p>
            <strong className="text-slate-200">Account data.</strong> When you create an account we store your
            chosen Challenger Handle, a permanent Ledger Tag, and — if you register with email — your email
            address, a hashed password (we never store or see your plain password), and an optional 6-digit
            security PIN used only for password recovery. You may optionally add a country, profile picture,
            and public social handles (Instagram, YouTube, Twitch).
          </p>
          <p>
            <strong className="text-slate-200">Guest players.</strong> If you play as a guest, a randomly
            generated player identifier is created for you. No email or password is required.
          </p>
          <p>
            <strong className="text-slate-200">Gameplay data.</strong> Match results (score, kills, duration,
            chips carried and banked), your in-game wallet balances (chips, tickets, season pass state),
            leaderboard placements, clan memberships, cosmetic inventory, and referral activity. This data
            is what makes the global championship, leaderboards, and economy work — it is tied to your
            player identity and is visible to other players in the form of ranks, scores, and public profiles.
          </p>
          <p>
            <strong className="text-slate-200">Community content.</strong> If you join a clan, the messages
            you send in clan chat are stored so members can read them and so we can moderate abuse. If you
            submit a gameplay Clip, we store its title, description and link (or the auto-generated match
            card) together with your player identity and its moderation status — clips are reviewed by our
            moderation team before they appear publicly. Clips and clan messages are removed when you delete
            them or your account.
          </p>
          <p>
            <strong className="text-slate-200">Technical data.</strong> Your IP address is used at signup to
            auto-detect your country/region (via a country-lookup service) and to route your connection to
            the nearest game server region. We also keep minimal connection logs for integrity and abuse
            prevention.
          </p>
          <p>
            <strong className="text-slate-200">On-device settings.</strong> Preferences you choose in Settings
            (music, sound, vibration, orientation, performance mode) are stored locally on your device via
            browser local storage. They are not uploaded to our servers.
          </p>
        </Section>

        <Section title="3. Virtual Currency">
          <p>
            Chips and tickets are virtual in-game items. They have no real-world monetary value and cannot be
            exchanged for cash. Chip wallets are subject to the published season reset (January 1 each year),
            which is part of the championship design and disclosed in-game.
          </p>
        </Section>

        <Section title="4. Ads, Tracking and In-App Purchases">
          <p>
            <strong className="text-slate-200">Rewarded ads.</strong> The Game may offer optional rewarded
            video ads. On the mobile app these are served through Google AdMob, which receives device
            information (such as advertising identifiers: GAID on Android and IDFA on iOS subject to App Tracking
            Transparency consent) to serve, measure, and attribute ads. Ad delivery is governed by Google&apos;s
            own privacy policy. Watching rewarded ads is always optional.
          </p>
          <p>
            <strong className="text-slate-200">In-app purchases.</strong> Time Passes are processed
            securely by the Google Play Billing system on Android and Apple App Store (StoreKit) on iOS.
            We receive only the cryptographic purchase receipt/token needed to authenticate and credit your
            account (order ID, product ID, and purchase status). We never see, process, or store your credit card or
            banking information.
          </p>
        </Section>

        <Section title="5. How We Use Data">
          <p>We use the data described above to:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Operate the Game: matches, matchmaking, economy, extraction, and season progression;</li>
            <li>Rank players on leaderboards and run the global championship;</li>
            <li>Keep the economy fair: anti-cheat, anti-abuse, and integrity investigations;</li>
            <li>Provide support when you contact us, including issue reports you email us;</li>
            <li>Process purchases and ad rewards you explicitly choose to trigger.</li>
          </ul>
          <p>
            We do not sell your personal data, and we do not use it for third-party advertising profiles
            beyond the ad SDK described in Section 4.
          </p>
        </Section>

        <Section title="6. Legal Basis for Processing (GDPR Art. 6)" id="legal-basis">
          <p>
            For users in the European Economic Area, the United Kingdom, and Switzerland (the &quot;EEA&quot;),
            we process personal data only where we have a lawful basis under Article 6 of the UK GDPR / EU
            GDPR. The table below maps each processing purpose to its legal basis.
          </p>
          <ul className="space-y-2">
            <LegalBasisRow
              purpose="Account creation (email, password, name, country, security PIN)"
              basis="Contractual necessity — Art. 6(1)(b)"
              note="Required to enter into and perform the player agreement with you."
            />
            <LegalBasisRow
              purpose="Gameplay state, scores, chips, inventory, season progression"
              basis="Contractual necessity — Art. 6(1)(b)"
              note="Required to deliver the matches and economy you signed up for."
            />
            <LegalBasisRow
              purpose="Matchmaking and global leaderboards"
              basis="Legitimate interest — Art. 6(1)(f)"
              note="Our interest in running a fair global championship. Balancing test: the ranking/matchmaking uses only gameplay data needed for fair play; the impact on your privacy is limited because no sensitive personal data is processed for this purpose, and you can object (see Section 10)."
            />
            <LegalBasisRow
              purpose="Analytics and crash reporting"
              basis="Consent — Art. 6(1)(a)"
              note="Opt-in via the platform consent flow; you can withdraw consent any time in Settings without losing access to the Game."
            />
            <LegalBasisRow
              purpose="Advertising (AdMob / AdSense — rewarded ads)"
              basis="Consent — Art. 6(1)(a)"
              note="Consent is collected via Google&apos;s User Messaging Platform (UMP) on native and Funding Choices on web, plus Apple App Tracking Transparency (ATT) on iOS. You can withdraw consent in your device privacy settings."
            />
            <LegalBasisRow
              purpose="Anti-cheat and content moderation"
              basis="Legitimate interest — Art. 6(1)(f)"
              note="Our interest in protecting competitive integrity and the community from abuse. Balancing test: we process only gameplay signals, chat content, and minimal network identifiers (IP), and only authorized staff access it."
            />
            <LegalBasisRow
              purpose="Marketing emails (if you opt in)"
              basis="Consent — Art. 6(1)(a)"
              note="Only sent where you explicitly opt in; you can unsubscribe at any time via the link in every email or by contacting us."
            />
            <LegalBasisRow
              purpose="Legal, tax, and accounting record-keeping"
              basis="Legal obligation — Art. 6(1)(c)"
              note="Where we are required to retain records (e.g. payment/tax records) under applicable law."
            />
          </ul>
          <p>
            Where we rely on consent, you may withdraw it at any time without affecting the lawfulness of
            processing carried out before withdrawal. Where we rely on legitimate interests, you have the
            right to object (see Section 10).
          </p>
        </Section>

        <Section title="7. Sharing">
          <p>
            We only share data with: (a) infrastructure and service providers that host the Game servers and
            databases; (b) Google (AdMob for optional ads, Google Play for purchases); (c) the country-lookup
            service used once at signup for region detection; and (d) authorities where required by law.
            Service providers are bound to process data only on our instructions.
          </p>
          <p>
            We do <strong className="text-slate-200">not</strong> sell your personal data, and we do not
            &quot;share&quot; it for cross-context behavioral advertising as defined by California law (CCPA),
            except in the limited sense that ad SDKs listed in Section 4 may use device identifiers to serve
            ads based on your consent given through the UMP / ATT flow.
          </p>
        </Section>

        <Section title="8. International Data Transfers (GDPR Art. 44-49)" id="transfers">
          <p>
            <strong className="text-slate-200">Where your data is stored.</strong> The primary Game database
            and the game servers run in <strong className="text-slate-200">India (Mumbai)</strong>{' '}
            (the &quot;Primary Region&quot;). Account, gameplay, and chat data are stored in the Primary Region;
            crash reports and analytics may be processed by sub-processors in their own regions as listed below.
          </p>
          <p>
            <strong className="text-slate-200">Transfers outside the EEA / UK / Switzerland.</strong> Where
            personal data is transferred to a country outside the EEA / UK / Switzerland that has not been
            the subject of an adequacy decision, the transfer is made under the European Commission&apos;s
            Standard Contractual Clauses (SCCs) (or the UK International Data Transfer Agreement / Addendum,
            as applicable) together with supplementary measures including encryption in transit (TLS 1.2+) and
            at rest. Where a transfer is to a country that has received an adequacy decision, no further
            safeguards are required.
          </p>
          <p>
            <strong className="text-slate-200">Sub-processors.</strong> We use the following categories of
            sub-processors to operate the Game: (a) <em>cloud infrastructure / hosting</em>, (b){' '}
            <em>database</em>, (c) <em>advertising</em> (Google AdMob on native, Google AdSense + Funding
            Choices on web), (d) <em>analytics</em>, and (e) <em>crash reporting</em>. A current list of
            named sub-processors (with their processing locations) is available on request from the privacy
            contact at the top of this policy. We require every sub-processor to be bound by a written
            agreement imposing obligations no less protective than those in this policy.
          </p>
        </Section>

        <Section title="9. Retention and Deletion" id="retention">
          <p>
            We keep your data only as long as we need it for the purpose for which it was collected, including
            for the purposes of satisfying any legal, accounting, or reporting requirements. The table below
            sets out our standard retention periods.
          </p>
          <ul className="space-y-2">
            <LegalBasisRow
              purpose="Active account data (profile, wallet, inventory, gameplay state)"
              basis="Retained while the account is active + 30 days after a deletion request"
              note="The 30-day window is the abuse-fight window; after it, the data is hard-deleted."
            />
            <LegalBasisRow
              purpose="Match history and leaderboard scores"
              basis="24 months rolling, then aggregated / anonymized"
              note="Aggregated, non-identifying statistics may be kept longer for the championship history."
            />
            <LegalBasisRow
              purpose="Authentication tokens"
              basis="7 days without &quot;Remember me&quot;; 30 days with &quot;Remember me&quot;"
              note="In-game session JWT lifetime: 1 hour; refreshed while you are actively playing."
            />
            <LegalBasisRow
              purpose="IP addresses (anti-abuse / connection integrity)"
              basis="90 days rolling"
              note="Used for region routing, rate limiting, and abuse investigations."
            />
            <LegalBasisRow
              purpose="Crash and analytics data"
              basis="90 days"
              note="Aggregated insights may be kept longer; raw event records are deleted."
            />
            <LegalBasisRow
              purpose="Banned-account evidence (chat, gameplay, IP, device fingerprints)"
              basis="2 years from the ban"
              note="Statutory dispute-limitation period for enforcing the ban and contest claims."
            />
            <LegalBasisRow
              purpose="Payment records (Time Pass purchases, receipts)"
              basis="7 years"
              note="Tax and legal-records retention obligation; the records contain no card data."
            />
          </ul>
          <p>
            You can delete your account yourself at any time:{' '}
            <strong className="text-slate-200">Profile → Delete Account</strong>. This erases your account,
            wallet, inventory, match records, clan messages, and clips (subject to the limited retention
            periods above, e.g. for fraud evidence or tax records). You can also email{' '}
            <SupportEmailLink className="text-gold hover:text-gold-bright font-mono underline underline-offset-2" />{' '}
            with the subject &quot;Data Request&quot; for access, correction, export, or deletion of your
            data — we respond personally and within the statutory time limits (one month under GDPR, 45 days
            under CCPA).
          </p>
        </Section>

        <Section title="10. Your Data Protection Rights (GDPR Art. 15-22)" id="rights">
          <p>
            If you are in the EEA, UK, or Switzerland, you have the following rights over your personal data.
            To exercise any of them, email the privacy contact at the top of this policy with the subject
            &quot;Data Request&quot; and we will verify your identity before responding.
          </p>
          <ul className="space-y-2">
            <LegalBasisRow
              purpose="Right of access (Art. 15)"
              basis="Find out what data we hold about you"
              note="You can request a copy of your personal data and details of how it is processed."
            />
            <LegalBasisRow
              purpose="Right to rectification (Art. 16)"
              basis="Correct inaccurate or incomplete data"
              note="Tell us what is wrong and what should be changed."
            />
            <LegalBasisRow
              purpose="Right to erasure (Art. 17 — &quot;right to be forgotten&quot;)"
              basis="Ask us to delete your personal data"
              note="Subject to exemptions (e.g. legal retention, fraud evidence — see Section 9)."
            />
            <LegalBasisRow
              purpose="Right to restriction of processing (Art. 18)"
              basis="Ask us to limit how we use your data"
              note="For example, while a rectification request is being verified."
            />
            <LegalBasisRow
              purpose="Right to data portability (Art. 20)"
              basis="Receive your data in a structured, machine-readable format"
              note="Applies to data you provided and that we process by consent or contract (e.g. your account profile and gameplay history)."
            />
            <LegalBasisRow
              purpose="Right to object (Art. 21)"
              basis="Object to processing based on legitimate interests or for direct marketing"
              note="For direct marketing, you can object any time; we will stop immediately."
            />
            <LegalBasisRow
              purpose="Rights regarding automated decision-making, including profiling (Art. 22)"
              basis="Not be subject to solely-automated decisions with legal/similar effect"
              note="We do not use solely-automated profiling for such decisions; matchmaking uses gameplay signals only."
            />
            <LegalBasisRow
              purpose="Right to withdraw consent (Art. 7(3))"
              basis="Withdraw consent for any consent-based processing"
              note="Withdrawal does not affect lawfulness of processing before withdrawal."
            />
            <LegalBasisRow
              purpose="Right to lodge a complaint with a supervisory authority (Art. 77)"
              basis="Complain to your local data-protection authority"
              note="You can do this without first contacting us, but we hope you will let us try to fix the issue first."
            />
          </ul>
          <p>
            Your rights may be limited where an exemption applies — for example, where processing is necessary
            for compliance with a legal obligation (e.g. tax-record retention), for the establishment, exercise
            or defense of legal claims, or for reasons of public interest. Where an exemption applies, we will
            tell you and explain why.
          </p>
        </Section>

        <Section title="11. EU Representative (GDPR Art. 27)" id="eu-rep">
          <p>
            NaagMoney is not established in the European Union. For EEA, UK, and Swiss data subjects,
            we will designate an EU Representative under Article 27 of the UK GDPR / EU GDPR before launching
            the Game in the EEA. You can contact the EU Representative for any matter arising from this policy
            or to exercise your rights.
          </p>
          <p>
            <strong className="text-slate-200">EU Representative:</strong> Not currently appointed (operated
            from India; EEA/UK privacy inquiries are handled directly via{' '}
            <SupportEmailLink className="text-gold hover:text-gold-bright font-mono underline underline-offset-2" />).
          </p>
          <p>
            Until the EU Representative is appointed, please contact us directly at{' '}
            <SupportEmailLink className="text-gold hover:text-gold-bright font-mono underline underline-offset-2" />.
          </p>
        </Section>

        <Section title="12. California Privacy Rights (CCPA / CPRA)" id="ccpa">
          <p>
            If you are a California resident, the California Consumer Privacy Act (as amended by the CPRA)
            gives you the rights described in this section. Our privacy contact for California requests is{' '}
            <SupportEmailLink className="text-gold hover:text-gold-bright font-mono underline underline-offset-2" />.
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>
              <strong className="text-slate-200">Right to know</strong> what personal information we collect,
              use, share, or sell, and to whom (Cal. Civ. Code § 1798.130).
            </li>
            <li>
              <strong className="text-slate-200">Right to delete</strong> your personal information (§ 1798.105),
              subject to the exemptions in Section 9 (e.g. fraud evidence, tax records).
            </li>
            <li>
              <strong className="text-slate-200">Right to correct</strong> inaccurate personal information
              (§ 1798.106).
            </li>
            <li>
              <strong className="text-slate-200">Right to opt out of the &quot;sale&quot; or &quot;sharing&quot;</strong>{' '}
              of personal information for cross-context behavioral advertising (§ 1798.120, § 1798.140(ag)).
            </li>
            <li>
              <strong className="text-slate-200">Right to limit the use of sensitive personal information</strong>{' '}
              (§ 1798.121). The Game does not knowingly collect the categories of sensitive PI listed in the
              CCPA other than account-credential data needed to operate your account.
            </li>
            <li>
              <strong className="text-slate-200">Right to non-discrimination</strong> for exercising any of
              these rights (§ 1798.125).
            </li>
          </ul>
          <p>
            <strong className="text-slate-200">Do Not Sell or Share My Personal Information.</strong> The Game
            does <strong className="text-slate-200">not</strong> sell your personal data and does not share it
            for cross-context behavioral advertising other than via the ad SDKs in Section 4 — which only
            receive device identifiers after you have given consent through the UMP / ATT flow. To opt out
            at any time, email us at{' '}
            <SupportEmailLink className="text-gold hover:text-gold-bright font-mono underline underline-offset-2" />{' '}
            with the subject &quot;Do Not Sell or Share&quot;, or submit a request through the in-app privacy
            form (Profile → Privacy Requests). We will honor opt-out signals under the Global Privacy Control
            (GPC) browser signal where applicable.
          </p>
          <p>
            <strong className="text-slate-200">Shine the Light requests.</strong> California Civil Code
            § 1798.83 lets you ask us once per calendar year what personal information we have shared with
            third parties for their direct-marketing purposes during the preceding year. To make a
            &quot;Shine the Light&quot; request, email the privacy contact above with the subject
            &quot;Shine the Light Request&quot;.
          </p>
          <p>
            <strong className="text-slate-200">Authorized agents.</strong> You may submit a request through an
            authorized agent; we will require proof that the agent is authorized to act on your behalf and
            may verify your identity directly.
          </p>
        </Section>

        <Section title="13. Cookie and Tracker Policy" id="cookies">
          <p>
            The web version of the Game and the marketing site use a small number of cookies and equivalent
            storage technologies. On native (iOS / Android) the equivalent SDK storage is used; on web,
            consent for advertising cookies is collected via Google&apos;s Funding Choices consent message,
            and on native via the User Messaging Platform (UMP) and Apple App Tracking Transparency (ATT).
            The categories are:
          </p>
          <ul className="space-y-2">
            <LegalBasisRow
              purpose="Authentication cookies / tokens"
              basis="Strictly necessary (1st party)"
              note="Session and CSRF cookies that keep you signed in and protect your account. Lifetime: the session lifetime in Section 9. Not optional — the Game cannot function without them."
            />
            <LegalBasisRow
              purpose="Preference cookies / local storage"
              basis="Strictly necessary (1st party, on-device)"
              note="Music, sound, vibration, orientation, performance-mode settings stored on your device. Lifetime: until you clear them. Never uploaded to our servers."
            />
            <LegalBasisRow
              purpose="Advertising cookies / SDK storage (AdMob / AdSense)"
              basis="Marketing — consent required (3rd party)"
              note="Set by Google ad SDKs only after you consent via UMP (native) or Funding Choices (web). Used to serve, measure, and attribute ads. Lifetime: up to 13 months, refreshed on activity. You can withdraw consent in your device settings."
            />
            <LegalBasisRow
              purpose="Analytics cookies (if enabled)"
              basis="Analytics — consent required (1st or 3rd party)"
              note="Aggregate, pseudonymous traffic and crash analytics. Lifetime: up to 14 months. Disabled unless you opt in via the platform consent flow."
            />
            <LegalBasisRow
              purpose="Infrastructure / CDN cookies"
              basis="Strictly necessary (1st party or trusted 3rd party)"
              note="Used by our cloud infrastructure and CDN for load balancing and abuse prevention. Lifetime: typically 30 minutes to 24 hours. No personal data is stored in these cookies."
            />
          </ul>
          <p>
            Most browsers let you refuse or delete cookies via the browser settings; the &quot;Help&quot; menu
            of your browser explains how. Restricting cookies may affect some features (for example, staying
            signed in across pages).
          </p>
          <p>
            <strong className="text-slate-200">Google AdSense third-party advertising cookies.</strong> The web
            version of the Game displays ads served by Google AdSense. Google, as a third-party vendor, uses
            cookies (including the DoubleClick DART cookie) to serve ads to you based on your prior visits to
            this and other websites on the Internet. These advertising cookies allow Google and its partners to
            measure ad performance and serve ads that are relevant to your interests. Users may opt out of
            personalised advertising by visiting{' '}
            <a
              href="https://adssettings.google.com"
              target="_blank"
              rel="noopener noreferrer"
              className="text-gold hover:text-gold-bright font-mono underline underline-offset-2"
            >
              Google Ads Settings
            </a>
            . You can also disable the DoubleClick cookie by visiting the{' '}
            <a
              href="https://policies.google.com/technologies/ads"
              target="_blank"
              rel="noopener noreferrer"
              className="text-gold hover:text-gold-bright font-mono underline underline-offset-2"
            >
              Google Advertising Cookies page
            </a>
            , or manage cookie preferences for this site via the Funding Choices consent banner shown on first
            visit. We do not control and are not responsible for the cookies set by Google or its partners;
            their use of cookies is governed by Google&apos;s privacy policies.
          </p>
        </Section>

        <Section title="14. Children's Privacy (GDPR Art. 8 + COPPA)" id="children">
          <p>
            The Game is a general-audience product and is <strong className="text-slate-200">not directed to
            children under 13</strong> (or under the higher age of digital consent in your EEA member state —
            13 to 16 depending on the country). We do not knowingly collect personal information from children
            below that age.
          </p>
          <p>
            <strong className="text-slate-200">Signup age gate.</strong> At registration, every new player is
            required to confirm that they are 13 years of age or older (or the minimum legal age of digital
            consent in their jurisdiction) and to accept these Terms and this Privacy Policy. The age
            confirmation is recorded with the account.
          </p>
          <p>
            <strong className="text-slate-200">EEA member states with a higher digital-consent age.</strong> In
            EEA member states where the age of digital consent is set above 13 (for example 16), players below
            that age are required to obtain parental consent before creating an account. If you are a parent
            or guardian and believe your child has provided personal data without consent, contact us at{' '}
            <SupportEmailLink className="text-gold hover:text-gold-bright font-mono underline underline-offset-2" />{' '}
            and we will delete the data promptly.
          </p>
          <p>
            <strong className="text-slate-200">Accounts of under-age users.</strong> If we learn that an
            account has been created by a child under the applicable age (or without parental consent where
            required), we will delete the account and associated personal data on notice. We may also use age
            signals provided by the platform (e.g. Google Play &quot;Age Range&quot; or Apple Family Sharing
            signals) to enforce this rule.
          </p>
          <p>
            For U.S. users, this section operates as our COPPA notice. We do not knowingly collect personal
            information from children under 13 within the meaning of COPPA; if you believe a child has
            provided personal data, contact us and we will delete it.
          </p>
        </Section>

        <Section title="15. Security">
          <p>
            Passwords are stored as salted hashes, sessions use signed tokens, and all traffic between your
            device and our game servers travels over the network in encrypted form where the platform
            supports it. No system is perfectly secure, but we design the Game to collect the minimum data
            needed to run it, and we review access regularly.
          </p>
        </Section>

        <Section title="16. Changes to This Policy">
          <p>
            If we change this policy, we will update the date above and, for material changes, announce it
            inside the Game. Continued play after a change means you accept the updated policy.
          </p>
        </Section>

        <Section title="17. Contact">
          <p>
            <strong className="text-slate-200">NaagMoney</strong>
            <br />
            Support &amp; privacy:{' '}
            <SupportEmailLink className="text-gold hover:text-gold-bright font-mono underline underline-offset-2" />
          </p>
        </Section>

        <div className="pt-4 flex flex-wrap justify-center gap-4 text-center">
          <a
            href="/"
            className="inline-block px-5 py-2.5 rounded-xl border border-slate-700 text-slate-300 hover:text-white hover:border-slate-500 transition text-xs font-bold uppercase tracking-wider"
          >
            ← Back to NaagMoney
          </a>
          <a
            href="/terms"
            className="inline-block px-5 py-2.5 rounded-xl border border-slate-700 text-slate-300 hover:text-white hover:border-slate-500 transition text-xs font-bold uppercase tracking-wider"
          >
            Terms of Service
          </a>
        </div>
      </div>
    </main>
  );
}
