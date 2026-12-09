/**
 * Simple navigation bar for content pages (About, Privacy, Terms, Contact).
 * Lets users navigate between pages + back to the game without replaying intro.
 */
export function PageNav() {
  return (
    <nav
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 100,
        background: 'rgba(10, 10, 15, 0.95)',
        borderBottom: '1px solid rgba(148, 163, 184, 0.2)',
        padding: '8px 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '8px',
      }}
    >
      <a
        href="/?skip_intro=1"
        style={{
          color: '#22c55e',
          textDecoration: 'none',
          fontWeight: 'bold',
          fontSize: '16px',
        }}
      >
        ← NaagMoney
      </a>
      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
        <a href="/about" style={{ color: '#94a3b8', textDecoration: 'none', fontSize: '13px' }}>About</a>
        <a href="/blog" style={{ color: '#94a3b8', textDecoration: 'none', fontSize: '13px' }}>Blog</a>
        <a href="/fair-play" style={{ color: '#94a3b8', textDecoration: 'none', fontSize: '13px' }}>Fair Play</a>
        <a href="/privacy" style={{ color: '#94a3b8', textDecoration: 'none', fontSize: '13px' }}>Privacy</a>
        <a href="/terms" style={{ color: '#94a3b8', textDecoration: 'none', fontSize: '13px' }}>Terms</a>
        <a href="/contact" style={{ color: '#94a3b8', textDecoration: 'none', fontSize: '13px' }}>Contact</a>
      </div>
    </nav>
  );
}
