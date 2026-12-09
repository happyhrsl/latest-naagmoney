import type { Metadata } from "next";
import { PageNav } from "@/components/layout/page-nav";
import { SupportEmailLink } from '@/components/support-email-link';

export const metadata: Metadata = {
  title: "Cancellation & Refund Policy — NaagMoney",
  description: "NaagMoney Cancellation & Refund Policy. All purchases are final. Virtual chips and cosmetics are non-refundable. No real money involved.",
  alternates: { canonical: "https://naagmoney.com/cancellation" },
};

export default function CancellationPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-12">
      <PageNav />
      <div className="max-w-2xl mx-auto">
        <h1 className="text-3xl font-bold mb-6">Cancellation & Refund Policy</h1>
        <p className="text-slate-400 mb-6">Last updated: October 27, 2026</p>

        <p className="text-slate-300 mb-6">
          NaagMoney is a free-to-play multiplayer snake battle arena. All in-game
          currency is <strong>virtual chips</strong> — they have no real-world value,
          cannot be purchased with real money, and cannot be cashed out. This policy
          applies to any purchases made on naagmoney.com.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">1. No Real Money Transactions</h2>
        <p className="text-slate-300 mb-6">
          NaagMoney does not involve real money. Players use <strong>virtual chips</strong>
          (earned through gameplay) to participate in arenas. There is no purchase,
          subscription, or payment required to play. Any payments made through Stripe
          are for optional cosmetic items (skins, season passes) and ad-free upgrades —
          not for virtual chips.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">2. Virtual Items & Cosmetics</h2>
        <p className="text-slate-300 mb-6">
          Cosmetic purchases (skins, backgrounds, season pass tiers, ad-free time) are
          <strong>digital goods delivered instantly</strong> to your account. Due to the
          instant digital nature of these items, all purchases are final and
          non-refundable.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">3. Cancellation Policy</h2>
        <p className="text-slate-300 mb-6">
          Since all purchases are digital and delivered instantly, there is no
          cancellation period. Once a purchase is completed via Stripe, the digital
          item is immediately added to your account and cannot be cancelled or reversed.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">4. Refund Policy</h2>
        <p className="text-slate-300 mb-6">
          <strong>All sales are final. Refunds are not available</strong> for:
        </p>
        <ul className="list-disc list-inside text-slate-300 mb-6 space-y-1">
          <li>Cosmetic skins and customization items</li>
          <li>Season Pass purchases (Free or Elite tracks)</li>
          <li>Ad-free time upgrades</li>
          <li>Any other digital goods purchased on naagmoney.com</li>
        </ul>

        <h2 className="text-xl font-semibold mt-8 mb-3">5. Exception: Technical Failures</h2>
        <p className="text-slate-300 mb-6">
          If a payment is charged but the digital item is NOT delivered to your account
          due to a technical error on our end, you may request a refund within 7 days of
          the failed transaction. Email{" "}
          <SupportEmailLink className="text-emerald-400 underline" />{" "}
          with your transaction ID and a description of the issue. Approved refunds will
          be processed back to your original payment method within 5-10 business days.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">6. Chargebacks</h2>
        <p className="text-slate-300 mb-6">
          Initiating a chargeback through your bank or card issuer for a valid digital
          purchase may result in account suspension until the dispute is resolved. We
          encourage you to contact support first — we will work with you to resolve any
          billing issue.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">7. Account Bans</h2>
        <p className="text-slate-300 mb-6">
          If your account is banned for violating our Terms of Service, you are not
          entitled to a refund for any purchases made prior to the ban. Banned accounts
          retain their purchased cosmetics but lose access to the game.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">8. Subscription Cancellation (Ad-Free)</h2>
        <p className="text-slate-300 mb-6">
          Ad-Free time is purchased in fixed durations (e.g., 30 days, 90 days). There
          is no recurring subscription — your Ad-Free status expires automatically at the
          end of the purchased period. No cancellation is needed. Unused Ad-Free time is
          non-refundable.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">9. Indian Consumer Protection Laws</h2>
        <p className="text-slate-300 mb-6">
          This policy complies with applicable Indian consumer protection laws. For any
          grievances, contact us at{" "}
          <SupportEmailLink className="text-emerald-400 underline" />{" "}
          or the address listed in your account settings. We will respond within 48 hours.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">10. Contact Us</h2>
        <p className="text-slate-300 mb-6">
          For any billing or refund questions, email{" "}
          <SupportEmailLink className="text-emerald-400 underline" />
          . Include your account name, transaction ID, and a clear description of the issue.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">Related Links</h2>
        <ul className="list-disc list-inside text-slate-300 mb-6 space-y-1">
          <li><a href="/terms" className="text-emerald-400 underline">Terms of Service</a></li>
          <li><a href="/privacy" className="text-emerald-400 underline">Privacy Policy</a></li>
          <li><a href="/about" className="text-emerald-400 underline">About NaagMoney</a></li>
          <li><a href="/contact" className="text-emerald-400 underline">Contact Us</a></li>
        </ul>
      </div>
    </main>
  );
}
