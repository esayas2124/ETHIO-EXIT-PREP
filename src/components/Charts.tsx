import React from 'react';

export const ScoreTrendChart: React.FC<{
  scores: Array<{ label: string; score: number; passed: boolean }>;
}> = ({ scores }) => {
  if (scores.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
        Complete at least one mock or practice exam to chart your score progression.
      </div>
    );
  }

  const width = 560;
  const height = 180;
  const padX = 36;
  const padY = 20;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const points = scores.map((item, idx) => {
    const x =
      scores.length === 1 ? padX + plotW / 2 : padX + (idx / (scores.length - 1)) * plotW;
    const y = padY + plotH - (Math.min(100, Math.max(0, item.score)) / 100) * plotH;
    return { ...item, x, y };
  });

  const polylinePoints = points.map((p) => `${p.x},${p.y}`).join(' ');
  const passY = padY + plotH - 0.5 * plotH;

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-48 min-w-[340px]">
        {[0, 25, 50, 75, 100].map((tick) => {
          const y = padY + plotH - (tick / 100) * plotH;
          return (
            <g key={tick}>
              <line
                x1={padX}
                x2={width - padX}
                y1={y}
                y2={y}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeDasharray={tick === 50 ? '4 4' : undefined}
              />
              <text
                x={padX - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono-tabular"
              >
                {tick}%
              </text>
            </g>
          );
        })}

        <line
          x1={padX}
          x2={width - padX}
          y1={passY}
          y2={passY}
          className="stroke-amber-500/60"
          strokeDasharray="4 4"
        />

        {points.length > 1 && (
          <polyline
            fill="none"
            stroke="#059669"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />
        )}

        {points.map((p, idx) => (
          <g key={idx}>
            <circle
              cx={p.x}
              cy={p.y}
              r="5"
              className={p.passed ? 'fill-emerald-600' : 'fill-amber-600'}
              stroke="#ffffff"
              strokeWidth="2"
            />
            <text
              x={p.x}
              y={height - 4}
              textAnchor="middle"
              className="fill-slate-500 dark:fill-slate-400 text-[10px]"
            >
              {p.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
};

export const SubjectAccuracyBars: React.FC<{
  items: Array<{ subject: string; percent: number; count: number }>;
}> = ({ items }) => {
  if (items.length === 0) {
    return (
      <div className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
        Subject performance breakdown appears after your first completed exam.
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {items.map((item) => (
        <div key={item.subject} className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-200 truncate pr-4">
              {item.subject}
            </span>
            <span className="font-mono-tabular text-slate-600 dark:text-slate-400 shrink-0">
              {item.percent.toFixed(0)}% · {item.count} {item.count === 1 ? 'exam' : 'exams'}
            </span>
          </div>
          <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                item.percent >= 70
                  ? 'bg-emerald-600'
                  : item.percent >= 50
                  ? 'bg-amber-600'
                  : 'bg-rose-600'
              }`}
              style={{ width: `${Math.min(100, Math.max(4, item.percent))}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
};
