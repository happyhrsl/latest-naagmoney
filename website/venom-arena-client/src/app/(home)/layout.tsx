/**
 * (home) layout — passthrough ONLY. It renders the page and nothing else.
 *
 * HISTORY (important — read before changing this file):
 * Until 2026-12-01 this layout appended a big editorial block below the game
 * ("What is NaagMoney?", "How to Play", FAQ, "Game Guides" links — the
 * `.nm-home-seo` section). Two reasons it was deleted, for EVERYONE
 * (logged-out visitors, logged-in players, crawlers — no exceptions):
 *
 * 1. User experience: the block sat below the login form and below the game
 *    tabs, so scrolling past the game revealed a wall of marketing text that
 *    does not belong inside the game screen.
 *
 * 2. It is NOT needed for AdSense and removing it is NOT cloaking: the same
 *    information lives on /about and /blog + 17 guide articles, every content
 *    page carries the root footer linking to About/Blog/Fair Play/Contact/
 *    Privacy/Terms/Time Pass Refunds, and /sitemap.xml lists all of them for
 *    crawlers. AdSense requires those pages to exist and be reachable — it
 *    does not require them duplicated below the game canvas.
 *
 * WARNING — the rule that must never be broken again (5 consecutive AdSense
 * "Low value content" rejections in Nov 2026, fixed on 2026-11-26 in c47290e8):
 * NEVER show different content to crawlers vs real users, and NEVER hide
 * content from some users via JS/CSS while keeping it in the HTML for Google.
 * If content should not be on a page, DELETE it for everyone — that is
 * legitimate; conditionally hiding it is cloaking and gets the site rejected.
 * The homepage stays content-rich for reviewers via the LandingPage
 * (Story / How to Play / FAQ sections) which renders immediately for every
 * logged-out visitor, crawler included.
 */

export default function HomeLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
