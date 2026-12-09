'use client';

import { ChevronLeft } from 'lucide-react';

type TabItem = {
  id: string;
  label: string;
  icon: typeof ChevronLeft;
  activeColor: string;
};

interface ScrollTabStripProps {
  tabs: TabItem[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
}

/**
 * Desktop station nav — all tabs wrapped and visible at once.
 * Replaces the old horizontal-scroll strip (no arrows, no fades, no scrolling):
 * tabs flow onto extra rows when they don't fit, so every station is
 * one click away with zero hidden navigation.
 */
export function ScrollTabStrip({ tabs, activeTab, onTabChange }: ScrollTabStripProps) {
  return (
    <div
      className="w-full flex flex-wrap items-center justify-center gap-1 md:gap-1.5 bg-slate-950 md:p-0.5 p-1 rounded-xl border border-slate-800/60"
      role="tablist"
      aria-label="Station navigation"
    >
      {tabs.map((tab) => {
        const isActive = activeTab === tab.id;
        const TabIcon = tab.icon;
        return (
          <button
            key={tab.id}
            data-tab-id={tab.id}
            role="tab"
            aria-selected={isActive}
            onClick={() => onTabChange(tab.id)}
            className={`px-3 md:py-1 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 border border-transparent shrink-0 ${
              isActive ? `${tab.activeColor} border` : 'text-slate-500 hover:text-slate-300'
            }`}
          >
            <TabIcon className="w-3.5 h-3.5" />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
