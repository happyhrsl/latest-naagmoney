import type { Metadata } from 'next';
import Link from 'next/link';
import { blogPosts } from '@/lib/blog-posts';
import { PageNav } from '@/components/layout/page-nav';

export const metadata: Metadata = {
  title: 'Blog — NaagMoney Snake Game Guides & Strategy',
  description: 'Guides, strategy tips, and articles for NaagMoney — the free multiplayer snake battle arena. Learn how to play, master pro tips, understand tiers, and dominate the arena.',
  alternates: { canonical: 'https://naagmoney.com/blog' },
  openGraph: {
    title: 'NaagMoney Blog — Snake Game Guides & Strategy',
    description: 'Learn how to play NaagMoney with our complete guides, pro tips, and strategy articles.',
    url: 'https://naagmoney.com/blog',
    type: 'website',
  },
};

export default function BlogIndexPage() {
  return (
    <main className="min-h-screen bg-[#0f0700] text-slate-100 px-4 py-12 sm:py-20">
      <PageNav />
      <div className="max-w-3xl mx-auto">
        <h1 className="text-3xl sm:text-4xl font-bold text-[#fbbf24] mb-4">
          NaagMoney Blog
        </h1>
        <p className="text-slate-400 mb-10 leading-relaxed">
          Guides, strategy tips, and articles to help you master the free multiplayer
          snake battle arena. 100% free-to-play — virtual chips only.
        </p>

        <img src="/blog/blog-hero.png" alt="NaagMoney Snake Battle Arena" className="w-full rounded-lg mb-10" width={1344} height={768} />

        <div className="space-y-6">
          {blogPosts.map((post) => (
            <article key={post.slug} className="border border-[#3d2710] rounded-lg p-6 hover:border-[#fbbf24] transition-colors">
              <div className="flex items-center gap-3 text-xs text-slate-500 mb-2">
                <span className="bg-[#3d2710] px-2 py-1 rounded text-[#fbbf24]">{post.category}</span>
                <span>{new Date(post.date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
                <span>·</span>
                <span>{post.readTime}</span>
              </div>
              <h2 className="text-xl font-semibold text-white mb-2">
                <Link href={`/blog/${post.slug}`} className="hover:text-[#fbbf24] transition-colors">
                  {post.title}
                </Link>
              </h2>
              <p className="text-slate-400 leading-relaxed mb-3">{post.description}</p>
              <Link href={`/blog/${post.slug}`} className="text-[#fbbf24] text-sm hover:underline">
                Read more →
              </Link>
            </article>
          ))}
        </div>
      </div>
    </main>
  );
}
