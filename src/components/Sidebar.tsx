import { useState } from 'react';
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

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'studio', label: 'Workflow Canvas', icon: GitFork },
  { id: 'executions', label: 'Executions', icon: Activity },
  { id: 'command', label: 'Command Center', icon: LayoutDashboard },
  { id: 'approvals', label: 'Approval Queue', icon: CheckSquare },
  { id: 'trackers', label: 'Knowledge & CRM', icon: Database },
  { id: 'vault', label: 'Credentials', icon: KeyRound },
  { id: 'ai-gateway', label: 'AI Gateway · 20 Models', icon: Sparkles },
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
  const [avatarError, setAvatarError] = useState(false);

  const spendPct = Math.min(100, Math.round((dailyAdSpend / Math.max(1, maxDailyAdSpend)) * 100));

  const navContent = (
    <div className="flex flex-col h-full bg-[#0E131D] border-r border-slate-800/80 w-64 shrink-0">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span className="block font-display text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap truncate">
              Mini Agent
            </span>
            <span className="block text-[10px] tracking-wide text-slate-500">AI AUTOMATION WORKSPACE</span>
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

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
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
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-blue-600/15 text-blue-400'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'approvals' && pendingApprovalsCount > 0 && (
                <span className="text-xs font-mono tabular-nums text-amber-400 font-semibold">
                  {pendingApprovalsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-800/80 space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Daily Ad Cap</span>
            </span>
            <span className="font-mono tabular-nums text-slate-200">
              ${dailyAdSpend.toFixed(0)} / ${maxDailyAdSpend.toFixed(0)}
            </span>
          </div>
          <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all ${
                spendPct >= 90 ? 'bg-amber-500' : 'bg-blue-500'
              }`}
              style={{ width: `${spendPct}%` }}
            />
          </div>
        </div>

        <div className="flex items-center gap-3 pt-1">
          {!avatarError ? (
            <img
              src="/src/assets/images/avatar_operator_1796293258124.jpg"
              alt="Workspace Operator"
              referrerPolicy="no-referrer"
              onError={() => setAvatarError(true)}
              className="w-8 h-8 rounded-full object-cover border border-slate-700 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-xs font-semibold text-slate-300 shrink-0">
              OA
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-200 truncate">N Tech</p>
            <p className="text-[11px] text-slate-500 truncate">AI Automation Workspace</p>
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
