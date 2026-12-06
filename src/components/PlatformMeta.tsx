import type { ReactNode } from 'react';
import {
  AlertTriangle,
  Bot,
  Briefcase,
  CheckCircle2,
  Clock,
  Megaphone,
  MessageSquare,
  Send,
  ShieldAlert,
  Video,
  XCircle,
} from 'lucide-react';
import type { PlatformId } from '../types/omniagent';

export const PLATFORM_LABELS: Record<PlatformId | 'orchestrator' | 'guardrail' | 'multi', string> = {
  telegram: 'Telegram Bot',
  youtube: 'YouTube Studio',
  facebook: 'Facebook & Meta Ads',
  linkedin: 'LinkedIn & Easy Apply',
  whatsapp: 'WhatsApp Business',
  openrouter: 'OpenRouter AI Gateway',
  orchestrator: 'Gemini Router',
  guardrail: 'Safety Guardrail',
  multi: 'Multi-Platform',
};

export function PlatformIcon({
  platform,
  className = 'w-4 h-4',
}: {
  platform: PlatformId | 'orchestrator' | 'guardrail' | 'multi';
  className?: string;
}) {
  switch (platform) {
    case 'telegram':
      return <Send className={className} />;
    case 'youtube':
      return <Video className={className} />;
    case 'facebook':
      return <Megaphone className={className} />;
    case 'linkedin':
      return <Briefcase className={className} />;
    case 'whatsapp':
      return <MessageSquare className={className} />;
    case 'guardrail':
      return <ShieldAlert className={className} />;
    default:
      return <Bot className={className} />;
  }
}

export function StatusIndicator({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  let icon: ReactNode = <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
  let textClass = 'text-slate-300';

  if (
    normalized === 'completed' ||
    normalized === 'approved' ||
    normalized === 'active' ||
    normalized === 'applied' ||
    normalized === 'interview' ||
    normalized === 'booked' ||
    normalized === 'configured'
  ) {
    icon = <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    textClass = 'text-emerald-400';
  } else if (
    normalized === 'awaiting approval' ||
    normalized === 'awaiting_approval' ||
    normalized === 'pending' ||
    normalized === 'running' ||
    normalized === 'qualified'
  ) {
    icon = <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
    textClass = 'text-amber-400';
  } else if (
    normalized === 'failed' ||
    normalized === 'rejected' ||
    normalized === 'blocked' ||
    normalized === 'guardrail blocked' ||
    normalized === 'error'
  ) {
    icon = <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />;
    textClass = 'text-rose-400';
  }

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${textClass}`}>
      {icon}
      <span>{status}</span>
    </span>
  );
}

export function formatShortTime(iso: string): string {
  try {
    const date = new Date(iso);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}
