import React, { useEffect, useRef, useState } from 'react';
import { InfoPopover, InfoPopoverProps } from './InfoPopover';

export interface OscSeries {
  id: string;
  label: string;
  color: string;
  t: Float64Array;
  y: Float64Array;
  lineWidth?: number;
  dashed?: boolean;
  glow?: boolean;
}

export interface OscSamplePoints {
  label: string;
  color: string;
  t: Float64Array;
  y: Float64Array;
  showStems?: boolean;
}

interface OscilloscopeCanvasProps {
  title: string;
  subtitle?: string;
  series: OscSeries[];
  samples?: OscSamplePoints;
  tMin: number;
  tMax: number;
  yRange?: number;
  height?: number;
  help?: InfoPopoverProps;
}

export const OscilloscopeCanvas: React.FC<OscilloscopeCanvasProps> = ({
  title,
  subtitle,
  series,
  samples,
  tMin,
  tMax,
  yRange,
  height = 240,
  help,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    tMs: number;
    values: Array<{ label: string; color: string; y: number }>;
  } | null>(null);
  const [hoverPx, setHoverPx] = useState<{ x: number; y: number } | null>(null);
  const [dims, setDims] = useState({ width: 720, height });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 100) {
          setDims({ width: Math.floor(entry.contentRect.width), height });
        }
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [height]);

  const computedYMax = React.useMemo(() => {
    if (yRange && yRange > 0) return yRange;
    let maxAbs = 0.5;
    for (const s of series) {
      for (let i = 0; i < s.y.length; i++) {
        const a = Math.abs(s.y[i]);
        if (Number.isFinite(a) && a > maxAbs) maxAbs = a;
      }
    }
    if (samples) {
      for (let i = 0; i < samples.y.length; i++) {
        const a = Math.abs(samples.y[i]);
        if (Number.isFinite(a) && a > maxAbs) maxAbs = a;
      }
    }
    return Math.ceil(maxAbs * 1.18 * 10) / 10;
  }, [series, samples, yRange]);

  const pad = { top: 18, right: 16, bottom: 32, left: 50 };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = dims.width * dpr;
    canvas.height = dims.height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const w = dims.width;
    const h = dims.height;
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    ctx.fillStyle = '#04060e';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#070b18';
    ctx.fillRect(pad.left, pad.top, plotW, plotH);

    // Grille cyber
    const xTicks = 8;
    const yTicks = 6;
    ctx.lineWidth = 1;

    for (let i = 0; i <= xTicks; i++) {
      const gx = pad.left + (i / xTicks) * plotW;
      ctx.strokeStyle = i === 0 || i === xTicks ? 'rgba(0, 240, 255, 0.22)' : 'rgba(255, 255, 255, 0.05)';
      ctx.beginPath();
      ctx.moveTo(gx, pad.top);
      ctx.lineTo(gx, pad.top + plotH);
      ctx.stroke();

      const tVal = tMin + (i / xTicks) * (tMax - tMin);
      const tMs = tVal * 1000;
      ctx.fillStyle = '#8b9dc3';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(tMax - tMin < 0.02 ? tMs.toFixed(2) : tMs.toFixed(1), gx, pad.top + plotH + 16);
    }

    for (let i = 0; i <= yTicks; i++) {
      const gy = pad.top + (i / yTicks) * plotH;
      const yVal = computedYMax - (i / yTicks) * (2 * computedYMax);
      const isZero = Math.abs(yVal) < 1e-6;
      ctx.strokeStyle = isZero ? 'rgba(0, 240, 255, 0.28)' : 'rgba(255, 255, 255, 0.05)';
      ctx.beginPath();
      ctx.moveTo(pad.left, gy);
      ctx.lineTo(pad.left + plotW, gy);
      ctx.stroke();

      ctx.fillStyle = '#8b9dc3';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(yVal.toFixed(1), pad.left - 8, gy + 3);
    }

    ctx.fillStyle = '#64748b';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText('Temps (ms)', pad.left + plotW, h - 4);

    const mapX = (t: number) => pad.left + ((t - tMin) / (tMax - tMin)) * plotW;
    const mapY = (y: number) => pad.top + (0.5 - y / (2 * computedYMax)) * plotH;

    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.left, pad.top, plotW, plotH);
    ctx.clip();

    // Courbes continues / reconstruites avec glow néon
    for (const s of series) {
      if (s.t.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.lineWidth ?? 2;
      if (s.glow !== false) {
        ctx.shadowColor = s.color;
        ctx.shadowBlur = 8;
      }
      ctx.setLineDash(s.dashed ? [5, 4] : []);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < s.t.length; i++) {
        if (s.t[i] < tMin - 0.001 || s.t[i] > tMax + 0.001) continue;
        const px = mapX(s.t[i]);
        const py = mapY(s.y[i]);
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // Échantillons discrets (stems)
    if (samples && samples.t.length > 0) {
      const yZero = mapY(0);
      for (let i = 0; i < samples.t.length; i++) {
        const ts = samples.t[i];
        if (ts < tMin || ts > tMax) continue;
        const px = mapX(ts);
        const py = mapY(samples.y[i]);
        if (samples.showStems !== false) {
          ctx.strokeStyle = `${samples.color}70`;
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(px, yZero);
          ctx.lineTo(px, py);
          ctx.stroke();
        }
        ctx.save();
        ctx.fillStyle = samples.color;
        ctx.shadowColor = samples.color;
        ctx.shadowBlur = 7;
        ctx.beginPath();
        ctx.arc(px, py, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    if (hoverPx && hoverPx.x >= pad.left && hoverPx.x <= pad.left + plotW) {
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.45)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hoverPx.x, pad.top);
      ctx.lineTo(hoverPx.x, pad.top + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();

    ctx.strokeStyle = 'rgba(0, 240, 255, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(pad.left, pad.top, plotW, plotH);
  }, [dims, series, samples, tMin, tMax, computedYMax, hoverPx, pad.bottom, pad.left, pad.right, pad.top]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const plotW = dims.width - pad.left - pad.right;
    if (x < pad.left || x > pad.left + plotW) {
      setHoverPx(null);
      setHoverInfo(null);
      return;
    }
    setHoverPx({ x, y });
    const frac = (x - pad.left) / plotW;
    const tTarget = tMin + frac * (tMax - tMin);
    const values = series.map((s) => {
      let lo = 0;
      let hi = s.t.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (s.t[mid] < tTarget) lo = mid + 1;
        else hi = mid;
      }
      return { label: s.label, color: s.color, y: s.y[lo] ?? 0 };
    });
    setHoverInfo({ tMs: tTarget * 1000, values });
  };

  return (
    <div ref={containerRef} className="glass-panel rounded-xl p-3.5 transition-all duration-300">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="font-display text-xs sm:text-sm font-semibold text-white truncate">{title}</h3>
          {help && <InfoPopover {...help} />}
          {subtitle && <span className="text-[11px] font-mono text-slate-400 truncate">{subtitle}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
          {series.map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1.5 text-slate-200 whitespace-nowrap">
              <span className="w-3 h-0.5 inline-block" style={{ backgroundColor: s.color }} />
              {s.label}
            </span>
          ))}
          {samples && (
            <span className="inline-flex items-center gap-1.5 text-slate-200 whitespace-nowrap">
              <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: samples.color }} />
              {samples.label}
            </span>
          )}
        </div>
      </div>

      <div className="relative">
        <canvas
          ref={canvasRef}
          style={{ width: dims.width, height: dims.height }}
          className="block w-full rounded-lg cursor-crosshair"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => {
            setHoverPx(null);
            setHoverInfo(null);
          }}
        />
        {hoverInfo && (
          <div className="pointer-events-none absolute top-2.5 right-3 bg-[#05070f]/92 border border-[#00f0ff]/35 rounded-md px-2.5 py-1.5 text-[11px] font-mono tabular-nums text-slate-100 space-y-0.5">
            <div className="text-slate-400">t = {hoverInfo.tMs.toFixed(3)} ms</div>
            {hoverInfo.values.map((v) => (
              <div key={v.label} className="flex items-center justify-between gap-3">
                <span style={{ color: v.color }}>{v.label}</span>
                <span>{v.y.toFixed(3)} V</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
