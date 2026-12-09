'use client';

export function StatCard({
  label,
  subLabel,
  value,
  icon,
  valueClass,
}: {
  label: string;
  subLabel: string;
  value: string;
  icon: React.ReactNode;
  valueClass: string;
}) {
  return (
    <div className="bg-slate-950/40 border border-slate-900 rounded-xl p-2 sm:p-2.5 sm:p-4 lg:p-1 flex flex-col justify-between lg:justify-start hover:border-slate-800 transition shadow">
      <div className="flex items-center justify-between text-slate-400 mb-1 sm:mb-1.5 lg:mb-0 lg:leading-tight">
        <span className="text-[11px] sm:text-xs lg:text-[11px] font-sans">{label}</span>
        {icon}
      </div>
      <div className="lg:leading-tight">
        <span
          className={`text-sm sm:text-base md:text-xl lg:text-xs font-bold font-mono tracking-tight block ${valueClass}`}
        >
          {value}
        </span>
        <span className="text-[11px] font-mono uppercase text-slate-500 tracking-wider">
          {subLabel}
        </span>
      </div>
    </div>
  );
}

export function CapCard({
  icon,
  label,
  value,
  barClass,
  pct,
  leftLabel,
  rightLabel,
  rightClass,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  barClass: string;
  pct: number;
  leftLabel: string;
  rightLabel: string;
  rightClass: string;
}) {
  return (
    <div className="bg-slate-900/80 p-2 sm:p-2.5 sm:p-4 lg:p-1 rounded-xl border border-slate-800 space-y-1 sm:space-y-1.5 sm:space-y-2 lg:space-y-0 lg:leading-tight">
      <div className="flex justify-between items-center text-[11px] sm:text-xs lg:text-[11px]">
        <span className="text-slate-400 font-bold uppercase font-sans flex items-center gap-1">
          {icon} {label}
        </span>
        <span className="font-mono font-bold text-slate-300">{value}</span>
      </div>
      <div className="w-full h-2 sm:h-2.5 lg:h-1 bg-slate-950 rounded-full border border-slate-800 overflow-hidden">
        <div
          className={`h-full bg-gradient-to-r ${barClass} rounded-full`}
          style={{ width: `${Math.min(100, pct)}%` }}
        />
      </div>
      <div className="flex justify-between text-[11px] text-slate-500 font-mono">
        <span>{leftLabel}</span>
        <span className={rightClass}>{rightLabel}</span>
      </div>
    </div>
  );
}
