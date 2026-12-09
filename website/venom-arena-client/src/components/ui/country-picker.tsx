'use client';

/**
 * CountryPicker — shared, searchable country selector.
 *
 * Extracted from the auth gate (Tasks 42/43): renders the FULL 197-country
 * list with alias + ranked type-to-search via searchCountries() — "america"
 * finds United States, "england" finds United Kingdom. Used by the
 * guest/register gate, the leaderboard National tab and the Agent Profile
 * identity editor so every country selector in the app shares one UX.
 */

import { useEffect, useState } from 'react';
import { Globe, Zap } from 'lucide-react';
import { Input } from '@/components/ui/input';
import {
  COUNTRIES,
  REGION_NAMES,
  regionOf,
  searchCountries,
} from '@/lib/game-config';

interface CountryPickerProps {
  /** Currently selected ISO code ('' = nothing selected). */
  selected: string;
  /** Called with the picked ISO code ('' when cleared). */
  onSelect: (code: string) => void;
  /** Optional label rendered above the trigger. */
  label?: string;
  /** Red asterisk after the label (required fields). */
  requiredMark?: boolean;
  /** Show a "Clear selection" row when a country is picked. */
  allowClear?: boolean;
  /** Show the "Region: X — you'll play on the nearest server" badge. */
  showRegionBadge?: boolean;
  /** Trigger text when nothing is selected. */
  placeholder?: string;
  /** Extra classes for the trigger button (width control). */
  triggerClassName?: string;
}

export function CountryPicker({
  selected,
  onSelect,
  label,
  requiredMark = false,
  allowClear = false,
  showRegionBadge = false,
  placeholder = 'Choose your country…',
  triggerClassName = 'w-full',
}: CountryPickerProps) {
  const [search, setSearch] = useState('');
  const [showPicker, setShowPicker] = useState(false);
  const [pickerRef, setPickerRef] = useState<HTMLDivElement | null>(null);

  // Ranked search over official names + ISO codes + common aliases (america,
  // england, holland, burma, ...). ALL matches are shown — never truncated.
  const filtered = searchCountries(search);

  const selectedCountry = COUNTRIES.find(c => c.code === selected);
  const playerRegion = selected ? regionOf(selected) : null;
  const regionName = playerRegion ? REGION_NAMES[playerRegion] : null;

  // Close picker on outside click
  useEffect(() => {
    if (!showPicker) return;
    const handler = (e: MouseEvent) => {
      if (pickerRef && !pickerRef.contains(e.target as Node)) {
        setShowPicker(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showPicker, pickerRef]);

  return (
    <div className="space-y-1" ref={setPickerRef}>
      {label && (
        <label className="flex items-center gap-1 text-[11px] font-medium text-foreground">
          <Globe className="w-3 h-3 text-primary" />
          {label}
          {requiredMark && <span className="text-destructive">*</span>}
        </label>
      )}
      <div className="relative">
        <button
          type="button"
          onClick={() => setShowPicker(!showPicker)}
          aria-haspopup="listbox"
          aria-expanded={showPicker}
          className={`${triggerClassName} flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-xs text-left transition ${
            selected
              ? 'border-primary/50 bg-primary/5'
              : 'border-border bg-background hover:bg-accent/50'
          }`}
        >
          {selectedCountry ? (
            <span className="flex items-center gap-1.5">
              <span className="text-base">{selectedCountry.flag}</span>
              <span className="font-medium">{selectedCountry.name}</span>
            </span>
          ) : (
            <span className="text-muted-foreground">{placeholder}</span>
          )}
        </button>

        {showPicker && (
          <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-card border border-border rounded-md shadow-lg overflow-hidden">
            <div className="p-1.5 border-b border-border">
              <Input
                placeholder="Search country..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="h-7 text-[11px]"
                autoFocus
              />
            </div>
            <div className="max-h-56 overflow-y-auto va-scroll">
              {filtered.length === 0 ? (
                <div className="px-2.5 py-3 text-[11px] text-muted-foreground text-center">
                  No country matches &ldquo;{search}&rdquo;
                </div>
              ) : (
                filtered.map(c => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => { onSelect(c.code); setShowPicker(false); setSearch(''); }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1 text-[11px] text-left hover:bg-accent/50 transition ${selected === c.code ? 'bg-primary/10 text-primary' : ''}`}
                  >
                    <span>{c.flag}</span>
                    <span>{c.name}</span>
                    {selected === c.code && <span className="ml-auto text-[9px]">✓</span>}
                  </button>
                ))
              )}
            </div>
            <div className="px-2.5 py-1 border-t border-border text-[9px] text-muted-foreground">
              {search
                ? `${filtered.length} match${filtered.length === 1 ? '' : 'es'} · ${COUNTRIES.length} countries total`
                : `All ${COUNTRIES.length} countries · scroll or type to search`}
            </div>
            {allowClear && selected && (
              <button
                type="button"
                onClick={() => { onSelect(''); setSearch(''); }}
                className="w-full text-center py-1 text-[10px] text-muted-foreground hover:text-foreground border-t border-border transition"
              >
                Clear selection
              </button>
            )}
          </div>
        )}
      </div>

      {/* Region badge — shows after a country is selected */}
      {showRegionBadge && selectedCountry && regionName && (
        <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-primary/10 text-[10px] text-primary">
          <Zap className="w-3 h-3" />
          <span>Region: <strong>{regionName}</strong> — You&apos;ll play on the nearest server</span>
        </div>
      )}
    </div>
  );
}
