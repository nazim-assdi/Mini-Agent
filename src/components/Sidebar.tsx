import {
  Activity,
  Bot,
  CheckSquare,
  Database,
  GitFork,
  KeyRound,
  LayoutDashboard,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';

export type NavTab =
  | 'studio'
  | 'executions'
  | 'command'
  | 'approvals'
  | 'trackers'
  | 'vault'
  | 'ai-gateway';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  pendingApprovalsCount: number;
  dailyAdSpend: number;
  maxDailyAdSpend: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_GROUPS: Array<{ label: string; items: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> }> = [
  {
    label: 'WORKSPACE',
    items: [
      { id: 'studio', label: 'Automations', icon: GitFork },
      { id: 'executions', label: 'Run history', icon: Activity },
      { id: 'command', label: 'Ask AI', icon: LayoutDashboard },
    ],
  },
  {
    label: 'NEEDS YOUR REVIEW',
    items: [{ id: 'approvals', label: 'Review actions', icon: CheckSquare }],
  },
  {
    label: 'YOUR INFORMATION',
    items: [{ id: 'trackers', label: 'Information & contacts', icon: Database }],
  },
  {
    label: 'SETTINGS',
    items: [
      { id: 'vault', label: 'Connected apps', icon: KeyRound },
      { id: 'ai-gateway', label: 'AI settings', icon: Sparkles },
    ],
  },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  pendingApprovalsCount,
  dailyAdSpend,
  maxDailyAdSpend,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const spendPct = Math.min(100, Math.round((dailyAdSpend / Math.max(1, maxDailyAdSpend)) * 100));

  const navContent = (
    <div className="flex flex-col h-full bg-[#0E131D] border-r border-slate-800/80 w-60 shrink-0">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span className="block font-display text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap truncate">
              Mini Agent
            </span>
            <span className="block text-[10px] tracking-wide text-slate-500">MAKE EVERYDAY TASKS EASIER</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-md text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-5" aria-label="Main navigation">
        {NAV_GROUPS.map((group) => (
          <section key={group.label} className="space-y-1.5">
            <p className="px-3 text-[9px] font-semibold tracking-[0.16em] text-slate-600">{group.label}</p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectTab(item.id);
                    onCloseMobile();
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`group w-full flex items-center justify-between rounded-lg px-3 py-2.5 text-left text-[13px] font-medium transition-all ${isActive
                    ? 'bg-blue-500/12 text-blue-300 ring-1 ring-inset ring-blue-500/20'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'}`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-blue-300' : 'text-slate-500 group-hover:text-slate-300'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'approvals' && pendingApprovalsCount > 0 && (
                    <span className="ml-2 inline-flex min-w-5 items-center justify-center rounded-full bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-amber-300">
                      {pendingApprovalsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </section>
        ))}
      </nav>

      <div className="border-t border-slate-800/80 px-4 py-4">
        {dailyAdSpend > 0 && (
          <div className="mb-4 space-y-2 rounded-xl border border-slate-800 bg-slate-900/50 p-3">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="flex items-center gap-1.5 text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                Daily ad spend
              </span>
              <span className="font-mono tabular-nums text-slate-200">
                ${dailyAdSpend.toFixed(0)} / ${maxDailyAdSpend.toFixed(0)}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all ${spendPct >= 90 ? 'bg-amber-500' : 'bg-blue-500'}`}
                style={{ width: `${spendPct}%` }}
              />
            </div>
          </div>
        )}
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-800/80 text-slate-300">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-200">N Tech</p>
            <p className="truncate text-[10px] text-slate-500">Mini Agent workspace</p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:flex h-screen sticky top-0">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{navContent}</div>
        </div>
      )}
    </>
  );
}
