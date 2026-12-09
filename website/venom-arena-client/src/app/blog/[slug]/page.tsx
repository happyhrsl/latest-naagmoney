import type { Metadata } from 'next';
import Link from 'next/link';
import { blogPosts, getPostBySlug, getAllSlugs } from '@/lib/blog-posts';
import { PageNav } from '@/components/layout/page-nav';

// Pre-render all blog posts at build time (SSG) for SEO
export function generateStaticParams() {
  return getAllSlugs().map((slug) => ({ slug }));
}

// Next.js 16: params is a Promise — must be awaited
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const post = getPostBySlug(slug);
  if (!post) return { title: 'Article Not Found — NaagMoney' };
  return {
    title: `${post.title} — NaagMoney`,
    description: post.description,
    alternates: { canonical: `https://naagmoney.com/blog/${post.slug}` },
    openGraph: {
      title: `${post.title} — NaagMoney`,
      description: post.description,
      url: `https://naagmoney.com/blog/${post.slug}`,
      type: 'article',
      publishedTime: post.date,
      authors: ['NaagMoney'],
    },
    other: {
      'article:published_time': post.date,
      'article:section': post.category,
    },
  };
}

// Next.js 16: params is a Promise — must be awaited
export default async function BlogArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = getPostBySlug(slug);
  if (!post) {
    return (
      <main className="min-h-screen bg-[#0f0700] text-slate-100 px-4 py-20">
        <div className="max-w-3xl mx-auto text-center">
          <h1 className="text-2xl font-bold mb-4">Article Not Found</h1>
          <Link href="/blog" className="text-[#fbbf24] hover:underline">← Back to Blog</Link>
        </div>
      </main>
    );
  }

  const idx = blogPosts.findIndex((p) => p.slug === post.slug);
  const prev = idx > 0 ? blogPosts[idx - 1] : null;
  const next = idx < blogPosts.length - 1 ? blogPosts[idx + 1] : null;

  return (
    <main className="min-h-screen bg-[#0f0700] text-slate-100 px-4 py-12 sm:py-20">
      <PageNav />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'Article',
            headline: post.title,
            description: post.description,
            datePublished: post.date,
            author: { '@type': 'Organization', name: 'NaagMoney' },
            publisher: {
              '@type': 'Organization',
              name: 'NaagMoney',
              url: 'https://naagmoney.com',
            },
            mainEntityOfPage: `https://naagmoney.com/blog/${post.slug}`,
          }),
        }}
      />
      <article className="max-w-3xl mx-auto">
        <div className="mb-4">
          <Link href="/blog" className="text-sm text-slate-500 hover:text-[#fbbf24]">
            ← Back to Blog
          </Link>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-500 mb-4">
          <span className="bg-[#3d2710] px-2 py-1 rounded text-[#fbbf24]">{post.category}</span>
          <span>{new Date(post.date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
          <span>·</span>
          <span>{post.readTime}</span>
        </div>

        <h1 className="text-3xl sm:text-4xl font-bold text-[#fbbf24] mb-6 leading-tight">
          {post.title}
        </h1>

        <p className="text-lg text-slate-300 mb-8 leading-relaxed">
          {post.description}
        </p>

        {/* Hero image — unique per article (original AI-generated illustration) */}
        <img
          src={`/blog/article-${post.slug}.png`}
          alt={post.title}
          className="w-full rounded-lg mb-8"
          width={1344}
          height={768}
          loading="eager"
        />

        {post.sections.map((section, i) => (
          <section key={i} className="mb-8">
            <h2 className="text-2xl font-semibold text-white mb-3">{section.heading}</h2>
            {section.paragraphs.map((para, j) => (
              <p key={j} className="text-slate-300 leading-relaxed mb-4">
                {para}
              </p>
            ))}
          </section>
        ))}

        {/* Author bio — EEAT signal for AdSense */}
        <div className="border-t border-[#3d2710] mt-8 pt-6 mb-8">
          <p className="text-sm text-slate-400 leading-relaxed">
            <strong className="text-[#fbbf24]">By the NaagMoney Team</strong> — The NaagMoney Team designs and operates the free multiplayer snake battle arena at naagmoney.com. We are game developers passionate about creating a fair, competitive, and fun gaming experience for players worldwide. All chips in NaagMoney are 100% virtual with no real-world value. No real money, no gambling, no crypto.
          </p>
        </div>

        <div className="border-t border-[#3d2710] mt-12 pt-8 flex justify-between gap-4">
          {prev ? (
            <Link href={`/blog/${prev.slug}`} className="text-sm text-slate-400 hover:text-[#fbbf24]">
              ← {prev.title}
            </Link>
          ) : <span />}
          {next ? (
            <Link href={`/blog/${next.slug}`} className="text-sm text-slate-400 hover:text-[#fbbf24] text-right">
              {next.title} →
            </Link>
          ) : <span />}
        </div>
      </article>
    </main>
  );
}
