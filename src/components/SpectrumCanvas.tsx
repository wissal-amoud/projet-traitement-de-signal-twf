import React, { useEffect, useRef, useState } from 'react';
import { HarmonicComponent, aliasFrequency } from '../dsp/mathEngine';
import { InfoPopover, InfoPopoverProps } from './InfoPopover';

export interface UnilateralOverlay {
  label: string;
  color: string;
  freqs: Float64Array;
  amps: Float64Array;
  dashed?: boolean;
}

export interface SpectrumMarker {
  freq: number;
  amp: number;
  label: string;
  color?: string;
}

interface SpectrumCanvasProps {
  title: string;
  subtitle?: string;
  mode: 'unilateral' | 'bilateral-replicas';
  freqs?: Float64Array;
  amps?: Float64Array;
  primaryColor?: string;
  secondarySeries?: UnilateralOverlay;
  filterCurve?: { freqs: Float64Array; gains: Float64Array; fc: number };
  markers?: SpectrumMarker[];
  fSpan: number;
  dbScale?: boolean;
  components?: HarmonicComponent[];
  fs?: number;
  antiAliasing?: boolean;
  maxReplicaOrder?: number;
  height?: number;
  help?: InfoPopoverProps;
}

export const SpectrumCanvas: React.FC<SpectrumCanvasProps> = ({
  title,
  subtitle,
  mode,
  freqs,
  amps,
  primaryColor = '#00f0ff',
  secondarySeries,
  filterCurve,
  markers,
  fSpan,
  dbScale = false,
  components = [],
  fs = 1000,
  antiAliasing = false,
  maxReplicaOrder = 3,
  height = 260,
  help,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dims, setDims] = useState({ width: 720, height });
  const [hoverInfo, setHoverInfo] = useState<{ freq: number; ampText: string } | null>(null);
  const [hoverX, setHoverX] = useState<number | null>(null);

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

  const pad = { top: 24, right: 18, bottom: 34, left: 50 };

  const yMax = React.useMemo(() => {
    if (dbScale) return 0;
    let m = 1.0;
    if (mode === 'unilateral' && amps) {
      for (let i = 0; i < amps.length; i++) {
        if (freqs && freqs[i] <= fSpan && amps[i] > m) m = amps[i];
      }
      if (secondarySeries) {
        for (let i = 0; i < secondarySeries.amps.length; i++) {
          if (secondarySeries.freqs[i] <= fSpan && secondarySeries.amps[i] > m) {
            m = secondarySeries.amps[i];
          }
        }
      }
      return Math.ceil(m * 1.18 * 10) / 10;
    }
    for (const c of components) {
      const peak = c.freq === 0 ? c.amp : c.amp * 0.5;
      if (peak > m * 0.85) m = peak * 1.25;
    }
    return Math.max(0.6, Math.ceil(m * 10) / 10);
  }, [mode, amps, freqs, secondarySeries, fSpan, dbScale, components]);

  // Détecte s'il y a un chevauchement pour animer le pulse rouge à 60fps
  const hasAliasingOverlap = React.useMemo(() => {
    if (mode !== 'bilateral-replicas' || antiAliasing) return false;
    return components.some((c) => c.freq > fs / 2 + 1e-3);
  }, [mode, antiAliasing, components, fs]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId = 0;

    const drawFrame = (timeMs: number) => {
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

      const fMin = mode === 'bilateral-replicas' ? -fSpan : 0;
      const fMax = fSpan;
      const mapX = (f: number) => pad.left + ((f - fMin) / (fMax - fMin)) * plotW;

      const dbMin = -80;
      const mapY = (val: number) => {
        if (dbScale) {
          const db = val <= 1e-5 ? dbMin : Math.max(dbMin, 20 * Math.log10(val));
          return pad.top + ((0 - db) / (0 - dbMin)) * plotH;
        }
        const clamped = Math.max(0, Math.min(yMax, val));
        return pad.top + (1 - clamped / yMax) * plotH;
      };

      // Bande de base [0 ; Fe/2] (et [-Fe/2 ; 0] en bilatéral)
      if (mode === 'bilateral-replicas') {
        const xZero = mapX(0);
        const xRight = Math.min(pad.left + plotW, mapX(fs / 2));
        const xLeft = Math.max(pad.left, mapX(-fs / 2));
        if (xRight > xLeft) {
          ctx.fillStyle = 'rgba(0, 240, 255, 0.06)';
          ctx.fillRect(xLeft, pad.top, xRight - xLeft, plotH);
        }
        if (xRight > xZero) {
          ctx.fillStyle = 'rgba(57, 255, 136, 0.07)';
          ctx.fillRect(xZero, pad.top, xRight - xZero, plotH);
        }

        // Zones de chevauchement en rouge pulsant si aliasing
        if (hasAliasingOverlap) {
          const pulse = 0.14 + 0.12 * Math.sin(timeMs * 0.006);
          ctx.fillStyle = `rgba(255, 59, 59, ${pulse.toFixed(3)})`;
          ctx.fillRect(xLeft, pad.top, xRight - xLeft, plotH);
        }
      }

      // Grille
      const yTicks = 5;
      for (let i = 0; i <= yTicks; i++) {
        const gy = pad.top + (i / yTicks) * plotH;
        ctx.strokeStyle = i === yTicks ? 'rgba(0, 240, 255, 0.28)' : 'rgba(255, 255, 255, 0.05)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad.left, gy);
        ctx.lineTo(pad.left + plotW, gy);
        ctx.stroke();

        ctx.fillStyle = '#8b9dc3';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        const label = dbScale
          ? `${Math.round(0 - (i / yTicks) * (0 - dbMin))}`
          : (yMax * (1 - i / yTicks)).toFixed(2);
        ctx.fillText(label, pad.left - 8, gy + 3);
      }

      const xTicks = 8;
      for (let i = 0; i <= xTicks; i++) {
        const fVal = fMin + (i / xTicks) * (fMax - fMin);
        const gx = mapX(fVal);
        ctx.strokeStyle = Math.abs(fVal) < 1e-6 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.05)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(gx, pad.top);
        ctx.lineTo(gx, pad.top + plotH);
        ctx.stroke();

        ctx.fillStyle = '#8b9dc3';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        const fLabel = Math.abs(fVal) >= 1000 ? `${(fVal / 1000).toFixed(1)}k` : `${Math.round(fVal)}`;
        ctx.fillText(fLabel, gx, pad.top + plotH + 16);
      }

      ctx.fillStyle = '#64748b';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(dbScale ? 'Amplitude (dB) · Fréquence (Hz)' : 'Amplitude · Fréquence (Hz)', pad.left + plotW, h - 4);

      ctx.save();
      ctx.beginPath();
      ctx.rect(pad.left, pad.top, plotW, plotH);
      ctx.clip();

      if (mode === 'unilateral' && freqs && amps) {
        if (fs / 2 <= fSpan) {
          const nx = mapX(fs / 2);
          ctx.strokeStyle = 'rgba(255, 212, 0, 0.6)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(nx, pad.top);
          ctx.lineTo(nx, pad.top + plotH);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = '#ffd400';
          ctx.font = '10px "JetBrains Mono", monospace';
          ctx.textAlign = 'right';
          ctx.fillText(`Fe/2=${Math.round(fs / 2)}Hz`, nx - 4, pad.top + 12);
        }

        if (secondarySeries) {
          ctx.save();
          ctx.strokeStyle = secondarySeries.color;
          ctx.lineWidth = 1.6;
          ctx.shadowColor = secondarySeries.color;
          ctx.shadowBlur = 5;
          ctx.setLineDash(secondarySeries.dashed ? [4, 3] : []);
          ctx.beginPath();
          let started = false;
          for (let i = 0; i < secondarySeries.freqs.length; i++) {
            const f = secondarySeries.freqs[i];
            if (f > fSpan) break;
            const px = mapX(f);
            const py = mapY(secondarySeries.amps[i]);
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

        // Courbe principale unilatérale avec glow néon
        ctx.save();
        ctx.strokeStyle = primaryColor;
        ctx.lineWidth = 2.1;
        ctx.shadowColor = primaryColor;
        ctx.shadowBlur = 9;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < freqs.length; i++) {
          const f = freqs[i];
          if (f > fSpan) break;
          const px = mapX(f);
          const py = mapY(amps[i]);
          if (!started) {
            ctx.moveTo(px, py);
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
        }
        ctx.stroke();
        ctx.restore();

        if (!dbScale) {
          ctx.lineTo(mapX(Math.min(fSpan, freqs[freqs.length - 1] ?? fSpan)), pad.top + plotH);
          ctx.lineTo(mapX(0), pad.top + plotH);
          ctx.closePath();
          const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
          grad.addColorStop(0, `${primaryColor}38`);
          grad.addColorStop(1, `${primaryColor}04`);
          ctx.fillStyle = grad;
          ctx.fill();
        }

        // Marqueurs harmoniques (fi ; Ai)
        if (markers && markers.length > 0 && !dbScale) {
          for (const mk of markers) {
            if (mk.freq > fSpan || mk.freq < 0) continue;
            const px = mapX(mk.freq);
            const py = mapY(mk.amp);
            const col = mk.color ?? '#ffd400';
            ctx.fillStyle = col;
            ctx.beginPath();
            ctx.arc(px, py, 3.6, 0, Math.PI * 2);
            ctx.fill();

            ctx.font = '10px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(mk.label, px, Math.max(pad.top + 12, py - 7));
          }
        }

        // Courbe du filtre LPF |H(f)|
        if (filterCurve) {
          ctx.save();
          ctx.strokeStyle = '#ffd400';
          ctx.lineWidth = 1.7;
          ctx.shadowColor = '#ffd400';
          ctx.shadowBlur = 6;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          for (let i = 0; i < filterCurve.freqs.length; i++) {
            const f = filterCurve.freqs[i];
            if (f > fSpan) break;
            const px = mapX(f);
            const py = mapY(filterCurve.gains[i] * (dbScale ? 1 : yMax * 0.85));
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
          ctx.restore();

          if (filterCurve.fc <= fSpan) {
            const cx = mapX(filterCurve.fc);
            ctx.strokeStyle = '#ffd400';
            ctx.lineWidth = 1.1;
            ctx.setLineDash([2, 3]);
            ctx.beginPath();
            ctx.moveTo(cx, pad.top);
            ctx.lineTo(cx, pad.top + plotH);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#ffd400';
            ctx.font = '10px "JetBrains Mono", monospace';
            ctx.textAlign = 'left';
            ctx.fillText(`fc=${filterCurve.fc}Hz`, cx + 4, pad.top + 12);
          }
        }
      }

      if (mode === 'bilateral-replicas') {
        const yZero = mapY(0);

        for (const sign of [-1, 1]) {
          const bf = (sign * fs) / 2;
          if (Math.abs(bf) <= fSpan) {
            const bx = mapX(bf);
            ctx.strokeStyle = '#39ff88';
            ctx.lineWidth = 1.3;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(bx, pad.top);
            ctx.lineTo(bx, pad.top + plotH);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = '#39ff88';
            ctx.font = '10px "JetBrains Mono", monospace';
            ctx.textAlign = sign < 0 ? 'right' : 'left';
            ctx.fillText(sign < 0 ? '-Fe/2' : '+Fe/2', bx + (sign < 0 ? -4 : 4), pad.top + 13);
          }
        }

        // Axes k*Fe
        for (let k = -maxReplicaOrder; k <= maxReplicaOrder; k++) {
          if (k === 0) continue;
          const centerFreq = k * fs;
          if (Math.abs(centerFreq) <= fSpan) {
            const cx = mapX(centerFreq);
            ctx.strokeStyle = 'rgba(255, 43, 214, 0.25)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(cx, pad.top + 16);
            ctx.lineTo(cx, pad.top + plotH);
            ctx.stroke();

            ctx.fillStyle = '#ff8be8';
            ctx.font = '10px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`${k > 0 ? '+' : ''}${k}·Fe`, cx, pad.top + 12);
          }
        }

        // Répliques spectrales k != 0
        for (let k = -maxReplicaOrder; k <= maxReplicaOrder; k++) {
          if (k === 0) continue;
          const shift = k * fs;
          for (const c of components) {
            if (antiAliasing && c.freq > fs / 2) continue;

            const sides = c.freq === 0 ? [0] : [-c.freq, c.freq];
            const amp = c.freq === 0 ? c.amp : c.amp * 0.5;
            for (const sFreq of sides) {
              const rf = sFreq + shift;
              if (rf < -fSpan || rf > fSpan) continue;
              const insideBaseband = Math.abs(rf) < fs / 2 - 1e-3;
              const px = mapX(rf);
              const py = mapY(amp);

              const col = insideBaseband ? '#ff3b3b' : '#ff2bd6';
              ctx.save();
              ctx.strokeStyle = col;
              ctx.lineWidth = insideBaseband ? 2.6 : 1.7;
              ctx.shadowColor = col;
              ctx.shadowBlur = insideBaseband ? 12 : 6;
              ctx.setLineDash(insideBaseband ? [] : [3, 2]);
              ctx.beginPath();
              ctx.moveTo(px, yZero);
              ctx.lineTo(px, py);
              ctx.stroke();
              ctx.restore();

              ctx.fillStyle = col;
              ctx.beginPath();
              ctx.arc(px, py, insideBaseband ? 4.2 : 3, 0, Math.PI * 2);
              ctx.fill();

              if (insideBaseband && rf >= 0) {
                const { fa } = aliasFrequency(c.freq, fs);
                ctx.fillStyle = '#ff8080';
                ctx.font = '9px "JetBrains Mono", monospace';
                ctx.textAlign = 'center';
                ctx.fillText(`Repli ${Math.round(fa)}Hz`, px, Math.max(pad.top + 24, py - 8));
              }
            }
          }
        }

        // Spectre original k = 0 (Cyan #00f0ff)
        for (const c of components) {
          const isCutoff = antiAliasing && c.freq > fs / 2;
          const sides = c.freq === 0 ? [0] : [-c.freq, c.freq];
          const amp = c.freq === 0 ? c.amp : c.amp * 0.5;
          for (const sFreq of sides) {
            if (sFreq < -fSpan || sFreq > fSpan) continue;
            const px = mapX(sFreq);
            const py = mapY(amp);

            ctx.save();
            ctx.strokeStyle = isCutoff ? 'rgba(148, 163, 184, 0.35)' : '#00f0ff';
            ctx.lineWidth = isCutoff ? 1.4 : 2.8;
            if (!isCutoff) {
              ctx.shadowColor = '#00f0ff';
              ctx.shadowBlur = 10;
            }
            ctx.setLineDash(isCutoff ? [3, 3] : []);
            ctx.beginPath();
            ctx.moveTo(px, yZero);
            ctx.lineTo(px, py);
            ctx.stroke();
            ctx.restore();

            ctx.fillStyle = isCutoff ? '#64748b' : '#00f0ff';
            ctx.beginPath();
            ctx.arc(px, py, isCutoff ? 2.5 : 4.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      if (hoverX !== null && hoverX >= pad.left && hoverX <= pad.left + plotW) {
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(hoverX, pad.top);
        ctx.lineTo(hoverX, pad.top + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.restore();

      ctx.strokeStyle = 'rgba(0, 240, 255, 0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(pad.left, pad.top, plotW, plotH);

      if (hasAliasingOverlap) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [
    dims,
    mode,
    freqs,
    amps,
    primaryColor,
    secondarySeries,
    filterCurve,
    markers,
    fSpan,
    dbScale,
    components,
    fs,
    antiAliasing,
    maxReplicaOrder,
    yMax,
    hasAliasingOverlap,
    hoverX,
    pad.bottom,
    pad.left,
    pad.right,
    pad.top,
  ]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const plotW = dims.width - pad.left - pad.right;
    if (x < pad.left || x > pad.left + plotW) {
      setHoverX(null);
      setHoverInfo(null);
      return;
    }
    setHoverX(x);
    const fMin = mode === 'bilateral-replicas' ? -fSpan : 0;
    const fVal = fMin + ((x - pad.left) / plotW) * (fSpan - fMin);

    if (mode === 'unilateral' && freqs && amps && freqs.length > 1) {
      const df = freqs[1] - freqs[0];
      const idx = Math.min(amps.length - 1, Math.max(0, Math.round(fVal / df)));
      const val = amps[idx];
      const ampText = dbScale
        ? `${(val <= 1e-5 ? -80 : 20 * Math.log10(val)).toFixed(1)} dB`
        : `${val.toFixed(3)} V`;
      setHoverInfo({ freq: freqs[idx], ampText });
    } else {
      setHoverInfo({ freq: fVal, ampText: `Nyquist : ±${(fs / 2).toFixed(0)} Hz` });
    }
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
          {mode === 'bilateral-replicas' ? (
            <>
              <span className="inline-flex items-center gap-1.5 text-slate-200 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-[#00f0ff] inline-block" />
                Original X(f)
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-200 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-[#ff2bd6] inline-block" />
                Répliques (k·Fe)
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-200 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-[#ff3b3b] inline-block" />
                Aliasing
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 text-slate-200 whitespace-nowrap">
                <span className="w-3 h-0.5 inline-block" style={{ backgroundColor: primaryColor }} />
                |X(f)|
              </span>
              {secondarySeries && (
                <span className="inline-flex items-center gap-1.5 text-slate-200 whitespace-nowrap">
                  <span className="w-3 h-0.5 inline-block" style={{ backgroundColor: secondarySeries.color }} />
                  {secondarySeries.label}
                </span>
              )}
              {filterCurve && (
                <span className="inline-flex items-center gap-1.5 text-slate-200 whitespace-nowrap">
                  <span className="w-3 h-0.5 bg-[#ffd400] inline-block" />
                  |H(f)|
                </span>
              )}
            </>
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
            setHoverX(null);
            setHoverInfo(null);
          }}
        />
        {hoverInfo && (
          <div className="pointer-events-none absolute top-2.5 right-3 bg-[#05070f]/92 border border-[#00f0ff]/35 rounded-md px-2.5 py-1.5 text-[11px] font-mono tabular-nums text-slate-100">
            <div>f = {hoverInfo.freq.toFixed(1)} Hz</div>
            <div className="text-[#00f0ff]">{hoverInfo.ampText}</div>
          </div>
        )}
      </div>
    </div>
  );
};
