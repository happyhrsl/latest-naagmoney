// Shared championships formatting helpers.
// Created to remove verbatim duplication of `fmtINR` between
// src/components/panels/championships/standings-table.tsx and
// src/components/panels/championships/player-status-card.tsx.

/** Format a chip count with Indian-locale digit grouping (e.g. 1,00,000). */
export function fmtINR(n: number): string {
  return n.toLocaleString('en-IN');
}
