import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  MinusCircle,
  RefreshCw,
  XCircle,
} from 'lucide-react';

interface StatusBadgeProps {
  status: string;
  size?: 'sm' | 'md';
}

const STYLE_MAP: Record<
  string,
  { bg: string; text: string; border: string; label?: string }
> = {
  passed: {
    bg: 'bg-emerald-500/10',
    text: 'text-emerald-400',
    border: 'border-emerald-500/25',
  },
  completed: {
    bg: 'bg-emerald-500/10',
    text: 'text-emerald-400',
    border: 'border-emerald-500/25',
  },
  recovered: {
    bg: 'bg-amber-500/10',
    text: 'text-amber-300',
    border: 'border-amber-500/30',
  },
  running: {
    bg: 'bg-indigo-500/15',
    text: 'text-indigo-300',
    border: 'border-indigo-500/35',
  },
  queued: {
    bg: 'bg-zinc-800',
    text: 'text-zinc-300',
    border: 'border-zinc-700',
  },
  waiting: {
    bg: 'bg-zinc-800/80',
    text: 'text-zinc-400',
    border: 'border-zinc-700/80',
  },
  pending: {
    bg: 'bg-zinc-800/80',
    text: 'text-zinc-400',
    border: 'border-zinc-700/80',
  },
  failed: {
    bg: 'bg-rose-500/10',
    text: 'text-rose-400',
    border: 'border-rose-500/30',
  },
  unrecoverable: {
    bg: 'bg-rose-500/10',
    text: 'text-rose-300',
    border: 'border-rose-500/25',
  },
  skipped: {
    bg: 'bg-zinc-800/60',
    text: 'text-zinc-500',
    border: 'border-zinc-700/60',
  },
  cancelled: {
    bg: 'bg-zinc-800/60',
    text: 'text-zinc-400',
    border: 'border-zinc-700',
  },
  not_needed: {
    bg: 'bg-zinc-900',
    text: 'text-zinc-500',
    border: 'border-zinc-800',
    label: '—',
  },
  Critical: {
    bg: 'bg-rose-500/15',
    text: 'text-rose-300',
    border: 'border-rose-500/30',
  },
  High: {
    bg: 'bg-amber-500/15',
    text: 'text-amber-300',
    border: 'border-amber-500/30',
  },
  Medium: {
    bg: 'bg-indigo-500/15',
    text: 'text-indigo-300',
    border: 'border-indigo-500/30',
  },
  Low: {
    bg: 'bg-zinc-800',
    text: 'text-zinc-300',
    border: 'border-zinc-700',
  },
};

export function StatusBadge({ status, size = 'sm' }: StatusBadgeProps) {
  const style = STYLE_MAP[status] ?? {
    bg: 'bg-zinc-800',
    text: 'text-zinc-300',
    border: 'border-zinc-700',
  };

  const renderIcon = () => {
    const cls = size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5';
    switch (status) {
      case 'passed':
      case 'completed':
        return <CheckCircle2 className={cls} />;
      case 'failed':
      case 'unrecoverable':
        return <XCircle className={cls} />;
      case 'running':
        return <Loader2 className={`${cls} animate-spin`} />;
      case 'recovered':
        return <RefreshCw className={cls} />;
      case 'skipped':
      case 'cancelled':
        return <MinusCircle className={cls} />;
      case 'waiting':
      case 'queued':
      case 'pending':
        return <Clock className={cls} />;
      case 'Critical':
      case 'High':
        return <AlertTriangle className={cls} />;
      default:
        return null;
    }
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${style.bg} ${style.text} ${style.border} ${
        size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      }`}
    >
      {renderIcon()}
      <span className="capitalize">
        {style.label ?? status.replace(/_/g, ' ')}
      </span>
    </span>
  );
}
