// ============================================================================
// NaagMoney — Centralized Profanity & Obscenity Filter
// ============================================================================

const BANNED_WORDS = [
  // Common profanity (English)
  'fuck', 'shit', 'asshole', 'bitch', 'dick', 'pussy', 'bastard', 'crap',
  'damn', 'whore', 'slut', 'nigger', 'nigga', 'fag', 'faggot', 'retard',
  'retarded', 'motherfucker', 'cock', 'cum', 'rape', 'porn', 'hentai',
  // Hindi/Hinglish profanity
  'chutiya', 'chod', 'chut', 'gaand', 'gandu', 'bhenchod', 'madarchod',
  'laude', 'lavde', 'randi', 'bsdk', 'mc', 'bc', 'bkc', 'lodu',
  // Off-topic / spam patterns
  'http://', 'https://',
];

/**
 * Returns true if the provided text contains any banned or offensive word.
 */
export function containsBannedWords(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase().trim();
  for (const word of BANNED_WORDS) {
    if (word.startsWith('http')) {
      if (lower.includes(word)) return true;
      continue;
    }
    const regex = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (regex.test(lower)) return true;
  }
  return false;
}
