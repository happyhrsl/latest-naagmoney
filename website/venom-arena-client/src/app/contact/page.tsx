import type { Metadata } from "next";
import { PageNav } from "@/components/layout/page-nav";
import { SupportEmailLink } from '@/components/support-email-link';

export const metadata: Metadata = {
  title: "Contact NaagMoney — Support & Inquiries",
  description: "Contact the NaagMoney team for support, bug reports, partnership inquiries, or press. We respond within 48 hours.",
  alternates: { canonical: "https://naagmoney.com/contact" },
};

export default function ContactPage() {
  return (
    <main className="min-h-screen bg-[#0f0700] text-slate-100 px-4 py-12">
        <PageNav />
      <div className="max-w-2xl mx-auto">
        <h1 className="text-3xl font-bold mb-6">Contact NaagMoney</h1>

        <p className="text-slate-300 mb-6">
          Have a question, bug report, or partnership inquiry? We&apos;d love to hear from you.
          NaagMoney is a free multiplayer snake battle arena played for virtual chips —
          no real money, no gambling, no crypto.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">Support Email</h2>
        <p className="text-slate-300 mb-6">
          For account issues, bug reports, or gameplay questions, email us at{" "}
          <SupportEmailLink className="text-[#fbbf24] underline" />
          . We respond within 48 hours.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">Press &amp; Partnerships</h2>
        <p className="text-slate-300 mb-6">
          For press inquiries, content creator partnerships, or business opportunities,
          email{" "}
          <SupportEmailLink className="text-[#fbbf24] underline" />
          .
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">Bug Reports</h2>
        <p className="text-slate-300 mb-6">
          Found a bug? Please include the following in your email:
        </p>
        <ul className="list-disc list-inside text-slate-300 mb-6 space-y-1">
          <li>Your browser and device (e.g., Chrome on Android, Safari on iPhone)</li>
          <li>What you were doing when the bug occurred</li>
          <li>What you expected to happen vs. what actually happened</li>
          <li>A screenshot if possible</li>
        </ul>

        <h2 className="text-xl font-semibold mt-8 mb-3">Response Time</h2>
        <p className="text-slate-300 mb-6">
          We aim to respond to all inquiries within 48 hours. Complex issues (like account
          recovery) may take up to 5 business days.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">About the Operator</h2>
        <p className="text-slate-300 mb-3">
          NaagMoney is an independent, solo-developed project built and operated from
          Maharashtra, India. There is no parent company or outside agency behind it;
          every line of code, every arena, and every support reply comes from a single
          developer based in the Panvel / Mumbai region.
        </p>
        <p className="text-slate-300 mb-3">
          The game servers and primary database are hosted in India (Mumbai). The
          service is governed by the laws of the Republic of India, with exclusive
          jurisdiction of the courts in Panvel / Mumbai, Maharashtra, India (see our{' '}
          <a href="/terms" className="text-[#fbbf24] underline">Terms of Service</a>, Section 9).
        </p>
        <p className="text-slate-300 mb-6">
          New to the game? Browse our{' '}
          <a href="/blog" className="text-[#fbbf24] underline">Game Guides &amp; Strategy</a>{' '}
          — 17 original articles on gameplay, tiers, clans, and tactics, written by the developer.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">Privacy &amp; Terms</h2>
        <p className="text-slate-300">
          Review our{" "}
          <a href="/privacy" className="text-[#fbbf24] underline">Privacy Policy</a>{" "}
          and{" "}
          <a href="/terms" className="text-[#fbbf24] underline">Terms of Service</a>
          .
        </p>
      </div>
    </main>
  );
}
