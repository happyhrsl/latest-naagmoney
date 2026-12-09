'use client';

import { useState } from 'react';
import {
  Shield, Users, Castle, BookOpen, Search, UserPlus, Settings, LayoutDashboard,
  ShieldCheck, History, Coins, Activity, DollarSign, Award,
  Megaphone, Trophy, Server, AlertTriangle, Eye,
} from 'lucide-react';
import { PlayersTab } from '@/components/panels/admin/players-tab';
import { ClipsTab } from '@/components/panels/admin/clips-tab';
import GuideTab from '@/components/panels/admin/guide-tab';
import ClansTab from '@/components/panels/admin/clans-tab';
import { AuditTab } from '@/components/panels/admin/audit-tab';
import { EconomyTab } from '@/components/panels/admin/economy-tab';
import { MonitorTab } from '@/components/panels/admin/monitor-tab';
import {
  RevenueTab, AnalyticsTab, EconomyHealthTab, PassTab,
  AdPerformanceTab, CheatTab, ChampionshipTab, ClanTab as ClanAnalyticsTab,
  ArenaTab, ErrorTab, ModerationTab,
} from '@/components/panels/admin/analytics-tabs';
import type { ToastFn } from './_panel-primitives';

const tabs = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'monitor', label: 'Monitor', icon: Activity },
  { id: 'revenue', label: 'Revenue', icon: DollarSign },
  { id: 'analytics', label: 'Player Stats', icon: Users },
  { id: 'economy-health', label: 'Economy Health', icon: Coins },
  { id: 'pass', label: 'Pass', icon: Award },
  { id: 'ads', label: 'Ads', icon: Megaphone },
  { id: 'cheat', label: 'Cheat Log', icon: Shield },
  { id: 'championship', label: 'Championship', icon: Trophy },
  { id: 'clan-stats', label: 'Clan Stats', icon: Castle },
  { id: 'arena-util', label: 'Arenas', icon: Server },
  { id: 'errors', label: 'Errors', icon: AlertTriangle },
  { id: 'moderation', label: 'Moderation', icon: Eye },
  { id: 'clips', label: 'Clips', icon: ShieldCheck },
  { id: 'players', label: 'Players', icon: Users },
  { id: 'clans', label: 'Clans', icon: Castle },
  { id: 'economy', label: 'Transactions', icon: Coins },
  { id: 'audit', label: 'Audit', icon: History },
  { id: 'guide', label: 'Guide', icon: BookOpen },
] as const;

type TabId = (typeof tabs)[number]['id'];

function OverviewContent({ onToast, onTabChange }: { onToast?: ToastFn; onTabChange: (tab: TabId) => void }) {
  const quickActions = [
    {
      icon: ShieldCheck,
      title: 'Moderate Clips',
      description: 'Review pending user-submitted highlights, approve or reject.',
      onClick: () => onTabChange('clips'),
    },
    {
      icon: UserPlus,
      title: 'Promote Player',
      description: 'Grant admin privileges or change player roles.',
      onClick: () => onTabChange('players'),
    },
    {
      icon: Search,
      title: 'Search Players',
      description: 'Look up player profiles, stats, and activity.',
      onClick: () => onTabChange('players'),
    },
    {
      icon: BookOpen,
      title: 'View Guide',
      description: 'Read the admin guide for commands and policies.',
      onClick: () => onTabChange('guide'),
    },
    {
      icon: Settings,
      title: 'Game Config',
      description: 'Configure game settings, rates, and features.',
      onClick: () => onToast?.('Game config is managed via /admin route.', 'info'),
    },
  ];

  return (
    <div className="space-y-6 lg:space-y-1">
      {/* Welcome banner */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-6 lg:p-2">
        <h3 className="text-lg font-semibold text-slate-100 lg:text-[11px]">Welcome, Administrator</h3>
        <p className="mt-1 lg:mt-0 text-sm text-slate-400 lg:text-[11px]">
          Use this dashboard to manage players, clans, and game settings. Select a quick action below or
          navigate using the tabs above.
        </p>
      </div>

      {/* Quick actions grid */}
      <div>
        <h4 className="mb-3 lg:mb-0.5 text-sm font-medium uppercase tracking-wider text-slate-500 lg:text-[11px]">Quick Actions</h4>
        <div className="grid grid-cols-1 gap-4 lg:gap-1 sm:grid-cols-2">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.title}
                onClick={action.onClick}
                className="group rounded-xl border border-slate-800 bg-slate-900/60 p-5 lg:p-1.5 text-left transition-all hover:border-emerald-500/50 hover:bg-slate-800/80"
              >
                <div className="flex items-start gap-4 lg:gap-2">
                  <div className="flex h-10 w-10 lg:h-6 lg:w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400 transition-colors group-hover:bg-emerald-500/20">
                    <Icon className="h-5 w-5 lg:h-3 lg:w-3" />
                  </div>
                  <div className="min-w-0">
                    <h5 className="font-medium text-slate-200 transition-colors group-hover:text-emerald-400 lg:text-[11px]">
                      {action.title}
                    </h5>
                    <p className="mt-1 text-sm text-slate-500 lg:text-[11px]">{action.description}</p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Info cards row */}
      <div className="grid grid-cols-1 gap-4 lg:gap-1 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:p-1.5">
          <div className="flex items-center gap-3 lg:gap-1">
            <div className="flex h-9 w-9 lg:h-6 lg:w-6 items-center justify-center rounded-lg bg-red-500/10 text-red-400">
              <ShieldCheck className="h-4 w-4 lg:h-3 lg:w-3" />
            </div>
            <div>
              <p className="text-xs text-slate-500">Content Moderation</p>
              <p className="text-sm font-medium text-slate-300 lg:text-[11px]">Review & approve clips</p>
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:p-1.5">
          <div className="flex items-center gap-3 lg:gap-1">
            <div className="flex h-9 w-9 lg:h-6 lg:w-6 items-center justify-center rounded-lg bg-info/10 text-info">
              <Users className="h-4 w-4 lg:h-3 lg:w-3" />
            </div>
            <div>
              <p className="text-xs text-slate-500">Player Management</p>
              <p className="text-sm font-medium text-slate-300 lg:text-[11px]">Ban, mute, promote</p>
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:p-1.5">
          <div className="flex items-center gap-3 lg:gap-1">
            <div className="flex h-9 w-9 lg:h-6 lg:w-6 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400">
              <Castle className="h-4 w-4 lg:h-3 lg:w-3" />
            </div>
            <div>
              <p className="text-xs text-slate-500">Clan Management</p>
              <p className="text-sm font-medium text-slate-300 lg:text-[11px]">Disband, rename, edit</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AdminPanel({ onToast }: { onToast?: ToastFn }) {
  const [activeTab, setActiveTab] = useState<TabId>('overview');

  return (
    <div className="space-y-4 lg:space-y-1">
      {/* Header */}
      <div className="flex items-center gap-3 lg:gap-1">
        <div className="flex h-10 w-10 lg:h-6 lg:w-6 items-center justify-center rounded-lg bg-emerald-500/10">
          <Shield className="h-5 w-5 lg:h-3.5 lg:w-3.5 text-emerald-400" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-100 lg:text-[11px]">Admin Dashboard</h2>
          <p className="text-sm text-slate-500 lg:text-[11px]">Manage your game server</p>
        </div>
      </div>

      {/* Tab buttons — wrapped rows (all 20 visible, no horizontal scroll) */}
      <div
        className="flex flex-wrap gap-1 rounded-lg border border-slate-800 bg-slate-900/60 p-1 lg:p-0.5"
        role="tablist"
        aria-label="Admin sections"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-4 py-2 lg:px-2 lg:py-1 text-sm lg:text-[11px] font-medium transition-all ${
                isActive
                  ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`
            }
            >
              <Icon className="h-4 w-4 lg:h-3 lg:w-3" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab content */}
      <div className="mt-2 lg:mt-0.5">
        {activeTab === 'overview' && <OverviewContent onToast={onToast} onTabChange={setActiveTab} />}
        {activeTab === 'monitor' && <MonitorTab />}
        {activeTab === 'revenue' && <RevenueTab />}
        {activeTab === 'analytics' && <AnalyticsTab />}
        {activeTab === 'economy-health' && <EconomyHealthTab />}
        {activeTab === 'pass' && <PassTab />}
        {activeTab === 'ads' && <AdPerformanceTab />}
        {activeTab === 'cheat' && <CheatTab />}
        {activeTab === 'championship' && <ChampionshipTab />}
        {activeTab === 'clan-stats' && <ClanAnalyticsTab />}
        {activeTab === 'arena-util' && <ArenaTab />}
        {activeTab === 'errors' && <ErrorTab />}
        {activeTab === 'moderation' && <ModerationTab />}
        {activeTab === 'clips' && <ClipsTab onToast={onToast} />}
        {activeTab === 'players' && <PlayersTab onToast={onToast} />}
        {activeTab === 'clans' && <ClansTab onToast={onToast} />}
        {activeTab === 'economy' && <EconomyTab onToast={onToast} />}
        {activeTab === 'audit' && <AuditTab />}
        {activeTab === 'guide' && <GuideTab />}
      </div>
    </div>
  );
}
