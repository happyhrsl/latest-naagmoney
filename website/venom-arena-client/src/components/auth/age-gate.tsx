'use client';

import Link from 'next/link';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

// ---------------------------------------------------------------------------
// AgeGate — reusable 13+ age + Terms/Privacy confirmation block.
// Used by both RegisterForm and GuestPlaySection so the App Store / Play
// Families / GDPR Art. 8 age-gate requirement is satisfied on every account
// creation path. (Audit item P0-AGE-GATE — fixes Apple 4.8 + GDPR Art. 8.)
// ---------------------------------------------------------------------------

export interface AgeGateValue {
  age: boolean;
  terms: boolean;
}

export interface AgeGateProps {
  /** Controlled state — parent owns { age, terms }. */
  value: AgeGateValue;
  /** Fired with the next value on any checkbox change. */
  onChange: (next: AgeGateValue) => void;
  /** Unique id prefix so two AgeGates on the same page don't collide. */
  idPrefix?: string;
  /** Optional wrapper className. */
  className?: string;
}

export function AgeGate({
  value,
  onChange,
  idPrefix = 'ag',
  className,
}: AgeGateProps) {
  return (
    <div
      className={cn(
        'space-y-1.5 rounded-md border border-border/60 bg-muted/20 p-2',
        className,
      )}
      data-age-gate
    >
      {/* 1) Age confirmation — required, 13+ */}
      <div className="flex items-start gap-2">
        <input
          id={`${idPrefix}-age`}
          type="checkbox"
          checked={value.age}
          onChange={(e) => onChange({ ...value, age: e.target.checked })}
          className="peer sr-only"
        />
        <label
          htmlFor={`${idPrefix}-age`}
          aria-label="I am 13 years of age or older"
          className="mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center rounded border border-input bg-background transition-colors hover:border-primary/60 peer-focus-visible:ring-1 peer-focus-visible:ring-ring"
        >
          <Check
            className={cn(
              'h-2.5 w-2.5 text-foreground transition-opacity',
              value.age ? 'opacity-100' : 'opacity-0',
            )}
          />
        </label>
        <label
          htmlFor={`${idPrefix}-age`}
          className="flex-1 cursor-pointer text-xs leading-snug text-foreground/90"
        >
          I am 13 years of age or older.
        </label>
      </div>

      {/* 2) Terms + Privacy acceptance — required */}
      <div className="flex items-start gap-2">
        <input
          id={`${idPrefix}-terms`}
          type="checkbox"
          checked={value.terms}
          onChange={(e) => onChange({ ...value, terms: e.target.checked })}
          className="peer sr-only"
        />
        <label
          htmlFor={`${idPrefix}-terms`}
          aria-label="I agree to the Terms of Service and Privacy Policy"
          className="mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center rounded border border-input bg-background transition-colors hover:border-primary/60 peer-focus-visible:ring-1 peer-focus-visible:ring-ring"
        >
          <Check
            className={cn(
              'h-2.5 w-2.5 text-foreground transition-opacity',
              value.terms ? 'opacity-100' : 'opacity-0',
            )}
          />
        </label>
        {/* NOTE: text is a <span>, not a <label>, so clicking the
            Terms/Privacy links navigates without also toggling the
            checkbox (which would otherwise both navigate and flip
            the controlled state when the link opens in a new tab). */}
        <span className="flex-1 text-xs leading-snug text-foreground/90">
          I agree to the{' '}
          <Link
            href="/terms"
            className="text-primary hover:text-primary/80 underline-offset-2 hover:underline"
          >
            Terms of Service
          </Link>
          {' '}and{' '}
          <Link
            href="/privacy"
            className="text-primary hover:text-primary/80 underline-offset-2 hover:underline"
          >
            Privacy Policy
          </Link>
          .
        </span>
      </div>
    </div>
  );
}

/** Convenience: returns true only if BOTH checkboxes are ticked. */
export function ageGateComplete(v: AgeGateValue): boolean {
  return v.age === true && v.terms === true;
}
