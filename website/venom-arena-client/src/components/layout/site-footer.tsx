/**
 * Visible site footer with navigation links.
 * Server-rendered so AdSense reviewers + search engines can see it.
 * Players see it at the bottom of the page (below the game).
 */
export function SiteFooter() {
  return (
    <footer
      style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 9999,
        background: 'rgba(10, 10, 15, 0.95)',
        color: '#94a3b8',
        fontSize: '11px',
        padding: '4px 8px',
        textAlign: 'center',
        pointerEvents: 'auto',
        borderTop: '1px solid rgba(148, 163, 184, 0.2)',
      }}
    >
      <nav style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
        <a href="/" style={{ color: '#94a3b8', textDecoration: 'none' }}>NaagMoney</a>
        <span>|</span>
        <a href="/about" style={{ color: '#94a3b8', textDecoration: 'none' }}>About</a>
        <span>|</span>
        <a href="/privacy" style={{ color: '#94a3b8', textDecoration: 'none' }}>Privacy</a>
        <span>|</span>
        <a href="/terms" style={{ color: '#94a3b8', textDecoration: 'none' }}>Terms</a>
        <span>|</span>
        <a href="/contact" style={{ color: '#94a3b8', textDecoration: 'none' }}>Contact</a>
      </nav>
    </footer>
  );
}
