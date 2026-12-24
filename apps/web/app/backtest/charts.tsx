'use client';

import { useEffect, useRef, type DependencyList } from 'react';
import { useTheme } from 'next-themes';
import { axisTicks } from '@/components/landing/cost-field/cost-series';

// ─── Types ───────────────────────────────────────────────────

export interface OHLCVCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface SignalPoint {
  barIndex: number;
  direction: 'BUY' | 'SELL';
  price: number;
}

// ─── Shared drawing ──────────────────────────────────────────

/** Colours and type come from the page tokens, so both themes are exact. */
interface Ink {
  text: string;
  muted: string;
  grid: string;
  zero: string;
  up: string;
  down: string;
  plate: string;
  series: string[];
  font: string;
}

const SERIES_COUNT = 5;

function readInk(canvas: HTMLCanvasElement): Ink {
  const style = getComputedStyle(canvas);
  const token = (name: string) => style.getPropertyValue(name).trim();
  return {
    text: token('--foreground'),
    muted: token('--text-secondary'),
    grid: token('--lab-grid'),
    zero: token('--brand'),
    up: token('--color-up'),
    down: token('--color-down'),
    plate: token('--lab-plate'),
    series: Array.from({ length: SERIES_COUNT }, (_, i) => token(`--series-${i + 1}`)),
    font: style.fontFamily,
  };
}

export function useCanvas(
  draw: (ctx: CanvasRenderingContext2D, W: number, H: number, ink: Ink) => void,
  deps: DependencyList,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const render = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, rect.width, rect.height);
      const ink = readInk(canvas);
      ctx.font = `13px ${ink.font}`;
      ctx.lineJoin = 'round';
      draw(ctx, rect.width, rect.height, ink);
    };

    // One frame later, so a theme change has already reached the tokens.
    const frame = requestAnimationFrame(render);
    const ro = new ResizeObserver(render);
    ro.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, resolvedTheme]);

  return canvasRef;
}

export function formatBarDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });
}

/** Four dates along the bottom edge: first bar, two between, last bar. */
export function drawDates(
  ctx: CanvasRenderingContext2D,
  times: number[],
  toX: (index: number) => number,
  y: number,
  color: string,
) {
  const last = times.length - 1;
  const count = last >= 3 ? 4 : 2;
  ctx.fillStyle = color;
  ctx.textBaseline = 'alphabetic';
  for (let k = 0; k < count; k++) {
    const i = Math.round((k / (count - 1)) * last);
    ctx.textAlign = k === 0 ? 'left' : k === count - 1 ? 'right' : 'center';
    ctx.fillText(formatBarDate(times[i]), toX(i), y);
  }
}

function drawLine(
  ctx: CanvasRenderingContext2D,
  values: number[],
  toX: (index: number) => number,
  toY: (value: number) => number,
  color: string,
  width = 1.5,
) {
  ctx.beginPath();
  let started = false;
  values.forEach((value, i) => {
    if (isNaN(value)) return;
    if (started) ctx.lineTo(toX(i), toY(value));
    else ctx.moveTo(toX(i), toY(value));
    started = true;
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

/** Name a line beside the plot, on a halo so it stays readable over marks. */
function drawTag(ctx: CanvasRenderingContext2D, label: string, x: number, y: number, ink: Ink) {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = ink.plate;
  ctx.lineWidth = 4;
  ctx.strokeText(label, x, y);
  ctx.fillStyle = ink.text;
  ctx.fillText(label, x, y);
}

// ─── Price Chart Canvas ──────────────────────────────────────

export function PriceChartCanvas({
  priceData, ema20, ema50, signals,
}: {
  priceData: OHLCVCandle[];
  ema20: number[];
  ema50: number[];
  signals: SignalPoint[];
}) {
  const canvasRef = useCanvas((ctx, W, H, ink) => {
    if (priceData.length < 2) return;
    const pad = { top: 12, right: 58, bottom: 28, left: 66 };
    const cW = W - pad.left - pad.right;
    const cH = H - pad.top - pad.bottom;
    const n = priceData.length;

    let min = Infinity;
    let max = -Infinity;
    for (const c of priceData) {
      min = Math.min(min, c.low);
      max = Math.max(max, c.high);
    }
    const margin = (max - min || max * 0.01) * 0.05;
    min -= margin;
    max += margin;
    const toX = (i: number) => pad.left + (i / (n - 1)) * cW;
    const toY = (v: number) => pad.top + ((max - v) / (max - min)) * cH;

    // Price scale
    ctx.textBaseline = 'middle';
    for (let g = 0; g <= 4; g++) {
      const value = min + ((max - min) * (4 - g)) / 4;
      const y = toY(value);
      ctx.strokeStyle = ink.grid;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(W - pad.right, y); ctx.stroke();
      ctx.fillStyle = ink.muted;
      ctx.textAlign = 'right';
      ctx.fillText(
        value.toLocaleString('en-US', { maximumFractionDigits: value > 1000 ? 0 : value > 10 ? 2 : 4 }),
        pad.left - 8,
        y,
      );
    }

    // Candles: rising bars are hollow, falling bars are filled.
    const candleWidth = Math.max(1, (cW / n) * 0.6);
    for (let i = 0; i < n; i++) {
      const c = priceData[i];
      const x = toX(i);
      ctx.strokeStyle = ink.muted;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, toY(c.high)); ctx.lineTo(x, toY(c.low)); ctx.stroke();
      const top = toY(Math.max(c.open, c.close));
      const height = Math.max(1, toY(Math.min(c.open, c.close)) - top);
      ctx.fillStyle = c.close >= c.open ? ink.plate : ink.muted;
      ctx.fillRect(x - candleWidth / 2, top, candleWidth, height);
      if (candleWidth >= 3) ctx.strokeRect(x - candleWidth / 2, top, candleWidth, height);
    }

    drawLine(ctx, ema20, toX, toY, ink.series[0]);
    drawLine(ctx, ema50, toX, toY, ink.series[1]);

    // Entries: a triangle pointing the way of the trade, clear of the bar.
    for (const sig of signals) {
      const candle = priceData[sig.barIndex];
      if (!candle) continue;
      const isBuy = sig.direction === 'BUY';
      const x = toX(sig.barIndex);
      const y = isBuy ? toY(candle.low) + 5 : toY(candle.high) - 5;
      const size = isBuy ? 8 : -8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 5, y + size);
      ctx.lineTo(x + 5, y + size);
      ctx.closePath();
      ctx.fillStyle = isBuy ? ink.up : ink.down;
      ctx.fill();
      ctx.strokeStyle = ink.plate;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    const y20 = toY(ema20[n - 1]);
    let y50 = toY(ema50[n - 1]);
    if (Math.abs(y20 - y50) < 16) y50 = y20 + (y50 >= y20 ? 16 : -16);
    if (!isNaN(y20)) drawTag(ctx, 'EMA 20', W - pad.right + 6, y20, ink);
    if (!isNaN(y50)) drawTag(ctx, 'EMA 50', W - pad.right + 6, y50, ink);
    drawDates(ctx, priceData.map((c) => c.timestamp), toX, H - 8, ink.muted);
  }, [priceData, ema20, ema50, signals]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={`Price chart, ${priceData.length} bars with 20 and 50 bar averages and ${signals.length} modeled entries. The trade log lists each entry.`}
      className="block h-full w-full"
    />
  );
}

// ─── Indicators Canvas ───────────────────────────────────────

export function IndicatorsCanvas({
  times, rsiValues, macdLine, macdSignalLine, macdHistogram,
}: {
  times: number[];
  rsiValues: number[];
  macdLine: number[];
  macdSignalLine: number[];
  macdHistogram: number[];
}) {
  const canvasRef = useCanvas((ctx, W, H, ink) => {
    const n = rsiValues.length;
    if (n < 2) return;
    const left = 66;
    const right = 58;
    const cW = W - left - right;
    const toX = (i: number) => left + (i / (n - 1)) * cW;
    const bottom = H - 28;
    const rsiTop = 24;
    const rsiH = (bottom - rsiTop) * 0.42;
    const macdTop = rsiTop + rsiH + 36;
    const macdH = bottom - macdTop;

    const rule = (y: number, label: string, color = ink.grid, strong = false) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = strong ? 1.5 : 1;
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(W - right, y); ctx.stroke();
      ctx.fillStyle = ink.muted;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, left - 8, y);
    };
    const title = (label: string, y: number) => {
      ctx.fillStyle = ink.text;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(label, left, y);
    };

    // RSI, 0 to 100
    const toRsiY = (v: number) => rsiTop + rsiH - (v / 100) * rsiH;
    title('RSI 14', rsiTop - 8);
    [0, 30, 50, 70, 100].forEach((v) => rule(toRsiY(v), String(v), v === 30 || v === 70 ? ink.muted : ink.grid));
    drawLine(ctx, rsiValues, toX, toRsiY, ink.series[2]);

    // MACD
    title('MACD 12, 26, 9', macdTop - 8);
    const values = [...macdHistogram, ...macdLine, ...macdSignalLine].filter((v) => !isNaN(v));
    if (values.length > 0) {
      let lo = 0;
      let hi = 0;
      for (const v of values) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      const margin = (hi - lo || 1) * 0.06;
      lo -= margin;
      hi += margin;
      const toMacdY = (v: number) => macdTop + ((hi - v) / (hi - lo)) * macdH;
      for (const tick of axisTicks(lo, hi, 4)) {
        rule(toMacdY(tick), tick.toLocaleString('en-US', { maximumSignificantDigits: 3 }), tick === 0 ? ink.zero : ink.grid, tick === 0);
      }
      const barW = Math.max(1, cW / n - 1);
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = ink.muted;
      macdHistogram.forEach((h, i) => {
        if (isNaN(h)) return;
        const y = toMacdY(h);
        ctx.fillRect(toX(i) - barW / 2, Math.min(toMacdY(0), y), barW, Math.abs(y - toMacdY(0)));
      });
      ctx.globalAlpha = 1;
      drawLine(ctx, macdLine, toX, toMacdY, ink.series[0]);
      drawLine(ctx, macdSignalLine, toX, toMacdY, ink.series[1]);
      const yLine = toMacdY(macdLine[n - 1]);
      let ySignal = toMacdY(macdSignalLine[n - 1]);
      if (Math.abs(yLine - ySignal) < 16) ySignal = yLine + (ySignal >= yLine ? 16 : -16);
      if (!isNaN(yLine)) drawTag(ctx, 'MACD', W - right + 6, yLine, ink);
      if (!isNaN(ySignal)) drawTag(ctx, 'Signal', W - right + 6, ySignal, ink);
    }
    drawDates(ctx, times, toX, H - 8, ink.muted);
  }, [times, rsiValues, macdLine, macdSignalLine, macdHistogram]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label="RSI from 0 to 100 with 30 and 70 marked, above the MACD line, its signal line and their difference as bars."
      className="block h-full w-full"
    />
  );
}
