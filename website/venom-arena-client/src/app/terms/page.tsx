import type { Metadata } from 'next';
import { ScrollText, ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { PageNav } from "@/components/layout/page-nav";
import { SupportEmailLink } from '@/components/support-email-link';

export const metadata: Metadata = {
  title: 'Terms of Service — NaagMoney',
  description: 'Terms and Conditions governing the use of NaagMoney, virtual currency, and passes.',
  alternates: { canonical: 'https://naagmoney.com/terms' },
};

// Hard-coded revision date — dynamic new Date() is reviewer-flaggable (matches privacy page pattern).
// P1-LEGAL-TEXT: added §9 Governing Law & Dispute Resolution and §10 Entire Agreement / Changes to Terms
// on 2026-10-01 to close App Store 3.0.1 + Play Terms-validity gaps. Update this literal on every edit.
const UPDATED = 'October 01, 2026';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/30 p-5 sm:p-6">
      <h2 className="text-sm sm:text-base font-bold uppercase tracking-wider text-slate-200 mb-3 flex items-center gap-2">
        <span className="w-1 h-4 rounded-full bg-emerald-500 inline-block" />
        {title}
      </h2>
      <div className="space-y-3 text-[13px] sm:text-sm leading-relaxed text-slate-400">{children}</div>
    </section>
  );
}

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-300">
        <PageNav />
      <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14 space-y-5">
        {/* Header */}
        <div className="text-center space-y-3 mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-700 shadow-lg shadow-emerald-500/20">
            <ScrollText className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            Terms of Service
          </h1>
          <p className="text-sm text-slate-400">
            NaagMoney — Championship Multiplayer io Game
          </p>
          <p className="text-xs text-slate-500 font-mono">Last updated: {UPDATED}</p>
        </div>

        <Section title="1. Acceptance of Terms">
          <p>
            By downloading, accessing, or playing NaagMoney (&quot;the Game&quot;, &quot;the Service&quot;),
            you agree to be bound by these Terms of Service. If you do not agree, please do not access or use the Game.
          </p>
          <p>
            You must be at least 13 years of age (or the minimum legal age of digital consent in your jurisdiction)
            to use the Service.
          </p>
        </Section>

        <Section title="2. Virtual Currency & In-Game Items">
          <p>
            The Game features virtual currencies and tokens including <strong className="text-slate-200">Chips</strong> and{' '}
            <strong className="text-slate-200">Virtual Tickets</strong>.
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>
              Chips and tickets are strictly virtual amusement tokens. They have{' '}
              <strong className="text-slate-200">zero monetary value</strong> and cannot be redeemed, exchanged, or cash-settled for real-world fiat currency.
            </li>
            <li>
              Trading, transferring, or selling virtual chips, accounts, or items outside official in-game mechanisms is strictly prohibited.
            </li>
            <li>
              <strong className="text-slate-200">Season Resets:</strong> Chip wallets and rankings are subject to scheduled championship resets (published annually, resetting on January 1) to maintain competitive fairness.
            </li>
          </ul>
        </Section>

        <Section title="3. In-App Purchases & Time Passes">
          <p>
            NaagMoney provides optional in-app purchases (IAP) of ad-free Time Passes, billed via
            Google Play Billing on Android or the Apple App Store (StoreKit) on iOS. Chips and Virtual
            Tickets are earned through gameplay, rewards, and optional ads — they are never sold for real money.
          </p>
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 text-emerald-200 font-medium text-xs sm:text-sm">
            <strong>Refund Policy:</strong> All purchases are subject to the refund policies of the applicable
            app store (Google Play / Apple App Store). Google Play users may request a refund within 48 hours
            of purchase; Apple users have applicable statutory withdrawal rights (e.g., 14 days in the EU/UK).
            Refund eligibility, chargebacks, and disputes are governed by the store&apos;s terms, not these Terms.
          </div>
          <p>
            Each Time Pass bundles a fixed allotment of Virtual Tickets that is credited to your account upon
            successful server-side verification of the purchase receipt. A Time Pass grants a time-limited
            ad-free entitlement that stacks from the purchase date or your current pass expiry, whichever is later.
          </p>
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-amber-200 font-medium text-xs sm:text-sm">
            <strong>Account Closure:</strong> If your account is closed, deleted, or banned for cheating,
            remaining unexpired Time Pass time and unused Virtual Tickets are forfeited without liability. This does not
            affect your statutory refund rights through the app store.
          </div>
          <p>
            Pricing and billing terms are presented before purchase in your local currency as determined by your app store provider.
            You can restore previous non-consumable purchases (such as active Time Passes) via the
            <strong className="text-slate-200"> Restore Purchases</strong> button in the Go Ad-Free panel.
          </p>
        </Section>

        <Section title="4. Fair Play & Prohibited Conduct">
          <p>
            To protect our community and competitive arena integrity, players agree not to:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Use bots, automated scripts, aim assists, speedhacks, or modified clients.</li>
            <li>Exploit network glitches, coordinate match-fixing, or engage in chip-dumping rings.</li>
            <li>Harass, threaten, impersonate, or abuse other players or administrators.</li>
            <li>Reverse engineer, decompile, or intercept server protocol communications.</li>
          </ul>
          <p>
            Violations will result in immediate penalty, chip forfeiture, or permanent account ban.
          </p>
        </Section>

        <Section title="5. User Content">
          <p>
            The Game may let you create and share content with other players — for example clan chat messages
            and gameplay Clips (a title, a description, and a link to your external channel, or an
            auto-generated match card). You remain the owner of the content you create.
          </p>
          <p>
            By posting or submitting content, you grant NaagMoney a worldwide, royalty-free,
            non-exclusive license to host, store, reproduce, display, and distribute that content solely for
            the purpose of operating, showcasing, and moderating the Game (including the Clips gallery and
            in-game features). This license ends when you delete the content or your account, except for
            content already shared with other players or retained in routine backups for a limited period.
          </p>
          <p>
            You must not post content that is unlawful, hateful, harassing, sexually explicit, or that
            infringes anyone&apos;s rights. User clips are reviewed by our moderation team before they become
            publicly visible, and clan chat may be monitored to enforce these Terms. We may remove any
            content and restrict any account that violates these rules.
          </p>
          <p>
            To report offensive content or abusive players, contact us at{' '}
            <SupportEmailLink className="text-emerald-400 hover:text-emerald-300 font-mono underline underline-offset-2" />{' '}
            — include the player&apos;s Ledger Tag and a screenshot or link if possible. We review every report.
          </p>
        </Section>

        <Section title="6. Account Management & Deletion">
          <p>
            You are responsible for safeguarding your login credentials. You may terminate and delete your account
            at any time directly in the app via <strong className="text-slate-200">Profile → Delete Account</strong> or by
            contacting support.
          </p>
          <p>
            Upon account deletion, all personal identifiers, match records, inventory, banked chips, and passes are
            permanently erased or anonymized.
          </p>
        </Section>

        <Section title="7. Limitation of Liability">
          <p>
            NaagMoney is provided &quot;AS IS&quot; without warranties of any kind. We do not guarantee uninterrupted,
            lag-free, or error-free gameplay. Under no circumstances shall the operators or developers be liable for
            any indirect, incidental, or consequential damages resulting from your use of the Game.
          </p>
        </Section>

        <Section title="8. Contact Us">
          <p>
            For questions regarding these Terms or support requests, please contact us at:{' '}
            <SupportEmailLink className="text-emerald-400 hover:text-emerald-300 font-mono underline underline-offset-2" />
          </p>
        </Section>

        <Section title="9. Governing Law & Dispute Resolution">
          <p>
            This Section 9 applies to any dispute arising out of or relating to these Terms or the Game.
            The parties agree to attempt informal resolution first and, failing that, to resolve disputes
            by binding arbitration, subject to the carve-outs below.
          </p>

          <h3 className="text-slate-200 font-semibold text-sm sm:text-base mt-2">9.1 Governing Law</h3>
          <p>
            These Terms and any non-contractual obligations arising out of or in connection with them are
            governed by the <strong className="text-slate-200">laws of the Republic of India</strong>,
            without regard to its conflict-of-laws principles. The operator is based in Maharashtra, India.
          </p>

          <h3 className="text-slate-200 font-semibold text-sm sm:text-base mt-2">9.2 Jurisdiction / Courts</h3>
          <p>
            Subject to Section 9.4 (Arbitration) and to any mandatory consumer-protection rule that gives you
            a non-waivable right to bring a claim in your local courts, the parties submit to the{' '}
            <strong className="text-slate-200">exclusive jurisdiction</strong> of the{' '}
            <strong className="text-slate-200">courts in Panvel / Mumbai, Maharashtra, India</strong> for any
            dispute that is not subject to arbitration under Section 9.4 or that is brought in the
            &quot;small-claims&quot; or equivalent summary track.
          </p>

          <h3 className="text-slate-200 font-semibold text-sm sm:text-base mt-2">9.3 Informal Dispute Resolution</h3>
          <p>
            Before initiating arbitration or a court claim (other than for injunctive relief), both parties
            agree to first attempt to resolve the dispute informally. You must contact us at{' '}
            <SupportEmailLink className="text-emerald-400 hover:text-emerald-300 font-mono underline underline-offset-2" />{' '}
            with the subject &quot;Dispute Notice&quot; and a clear description of the issue, your account
            Ledger Tag, and the relief you want. We will respond within <strong className="text-slate-200">30
            days</strong> of receiving the notice. If we cannot resolve the dispute in that period, either
            party may proceed to arbitration under Section 9.4.
          </p>

          <h3 className="text-slate-200 font-semibold text-sm sm:text-base mt-2">9.4 Arbitration</h3>
          <p>
            Any dispute that is not resolved informally under Section 9.3 — except (a) disputes that may be
            brought in small-claims / equivalent summary courts where the claim is within the small-claims
            limit, and (b) disputes over the validity, scope, or enforceability of this arbitration clause,
            which are reserved for a court of competent jurisdiction — will be resolved by{' '}
            <strong className="text-slate-200">binding arbitration</strong> administered under the{' '}
            <strong className="text-slate-200">Arbitration and Conciliation Act, 1996 (India)</strong>,
            by one (1) arbitrator, seated in <strong className="text-slate-200">Mumbai, Maharashtra, India</strong>,
            and conducted in the <strong className="text-slate-200">English</strong> language. The arbitrator&apos;s
            award is final and binding, and judgment may be entered on it in any court of competent jurisdiction.
          </p>
          <p>
            <strong className="text-slate-200">Right to opt out of arbitration.</strong> You may opt out of
            this arbitration clause by sending an email to{' '}
            <SupportEmailLink className="text-emerald-400 hover:text-emerald-300 font-mono underline underline-offset-2" />{' '}
            with the subject line <strong className="text-slate-200">&quot;Arbitration Opt-Out&quot;</strong>{' '}
            within <strong className="text-slate-200">30 days</strong> of the date you first agree to these
            Terms (or to a materially amended version of these Terms). If you opt out on time, Section 9.4
            will not apply to you and any dispute will instead be resolved in the courts of competent
            jurisdiction under Section 9.2.
          </p>

          <h3 className="text-slate-200 font-semibold text-sm sm:text-base mt-2">9.5 Class-Action Waiver</h3>
          <p>
            To the maximum extent permitted by applicable law, you and we agree that any arbitration or
            court proceeding will be conducted <strong className="text-slate-200">only on an individual
            basis</strong> and not as a class action, class arbitration, representative action, or
            consolidated action. Neither party may bring a claim as a plaintiff or class member in any
            class, representative, or consolidated proceeding, and any dispute may not be joined with the
            dispute of any other person.
          </p>
          <p>
            <strong className="text-slate-200">Severability of this Section 9.5.</strong> If a court or
            arbitrator holds that this class-action waiver is unenforceable in whole or in part as to a
            particular claim (for example, because consumer-protection law in your jurisdiction does not
            allow class-action waivers), then that particular claim may proceed in court as a representative
            or class action to that limited extent, but the rest of this Section 9 (including individual
            arbitration for all other claims) remains in force.
          </p>

          <h3 className="text-slate-200 font-semibold text-sm sm:text-base mt-2">9.6 Severability</h3>
          <p>
            If any provision of these Terms (or any part of a provision) is held by a court or arbitrator of
            competent jurisdiction to be invalid, illegal, or unenforceable, that provision will be
            modified to the minimum extent necessary to make it enforceable, or — if it cannot be so
            modified — severed from these Terms. The remaining provisions will continue in full force and
            effect.
          </p>

          <h3 className="text-slate-200 font-semibold text-sm sm:text-base mt-2">9.7 Limitation Period</h3>
          <p>
            No claim, cause of action, or dispute may be brought against the operator under these Terms
            more than <strong className="text-slate-200">one (1) year</strong> after the date the cause of
            action first arose. Where a shorter statutory limitation period applies in your jurisdiction,
            that shorter period governs; where a longer mandatory statutory limitation period applies that
            the parties cannot shorten by agreement (for example, certain consumer claims in some
            jurisdictions), the statutory period governs. The limitation period is tolled during the
            informal-resolution period under Section 9.3.
          </p>
        </Section>

        <Section title="10. Entire Agreement & Changes to These Terms">
          <p>
            <strong className="text-slate-200">Entire agreement.</strong> These Terms, together with the
            documents expressly referenced in them (including the Privacy Policy, the in-app refund notices,
            and the published championship rules and season-reset schedule), constitute the entire and
            exclusive agreement between you and the operator regarding the Game and supersede all prior or
            contemporaneous agreements, representations, and understandings, whether written or oral.
          </p>
          <p>
            <strong className="text-slate-200">Changes to these Terms.</strong> We may update these Terms
            from time to time. We will notify you of material changes by posting the new Terms at{' '}
            <span className="font-mono text-slate-300">https://naagmoney.com/terms</span> and, where the
            change is material, by an in-app announcement or an email to the address on file for your
            account. The &quot;Last updated&quot; date at the top of the page reflects the latest revision.
          </p>
          <p>
            <strong className="text-slate-200">Acceptance of changes.</strong> Your continued access to or
            use of the Game after the &quot;Last updated&quot; date of a revised version constitutes your
            acceptance of the updated Terms. If you do not agree to the updated Terms, you must stop using
            the Game and delete your account as described in the Privacy Policy.
          </p>
        </Section>

        <div className="pt-4 flex flex-wrap justify-center gap-4 text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl border border-slate-700 text-slate-300 hover:text-white hover:border-slate-500 transition text-xs font-bold uppercase tracking-wider"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Arena
          </Link>
        </div>
      </div>
    </main>
  );
}
