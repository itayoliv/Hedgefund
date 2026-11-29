import type { Bar } from "./alpaca.js";

/**
 * Indicators computed here, never by a model. A model asked to "calculate the
 * RSI" will produce a plausible number; this file produces the real one.
 */

export function sma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i] as number;
    if (i >= period) sum -= values[i - period] as number;
    out.push(i >= period - 1 ? sum / period : null);
  }
  return out;
}

export function ema(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  const k = 2 / (period + 1);
  let prev: number | null = null;

  for (let i = 0; i < values.length; i++) {
    const value = values[i] as number;
    if (i < period - 1) {
      out.push(null);
      continue;
    }
    if (prev === null) {
      const seed = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
      prev = seed;
    } else {
      prev = value * k + prev * (1 - k);
    }
    out.push(prev);
  }
  return out;
}

/** Wilder's RSI, the standard definition charting platforms use. */
export function rsi(values: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (values.length <= period) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const change = (values[i] as number) - (values[i - 1] as number);
    if (change >= 0) gainSum += change;
    else lossSum -= change;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < values.length; i++) {
    const change = (values[i] as number) - (values[i - 1] as number);
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? -change : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

/** Wilder's ATR. Used for stop distance and position sizing. */
export function atr(bars: Bar[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(bars.length).fill(null);
  if (bars.length <= period) return out;

  const trueRanges: number[] = [0];
  for (let i = 1; i < bars.length; i++) {
    const bar = bars[i] as Bar;
    const prevClose = (bars[i - 1] as Bar).c;
    trueRanges.push(Math.max(bar.h - bar.l, Math.abs(bar.h - prevClose), Math.abs(bar.l - prevClose)));
  }

  let prev = trueRanges.slice(1, period + 1).reduce((a, b) => a + b, 0) / period;
  out[period] = prev;
  for (let i = period + 1; i < bars.length; i++) {
    prev = (prev * (period - 1) + (trueRanges[i] as number)) / period;
    out[i] = prev;
  }
  return out;
}

export type SwingLevel = { price: number; date: string; touches: number };

/**
 * Support and resistance from swing pivots: a high (or low) with `lookback`
 * lower highs (or higher lows) on each side. Nearby pivots are merged, and the
 * merge count becomes the touch count, which is how often price respected it.
 */
export function swingLevels(bars: Bar[], lookback = 5, mergeTolerancePct = 1.5): { support: SwingLevel[]; resistance: SwingLevel[] } {
  const highs: SwingLevel[] = [];
  const lows: SwingLevel[] = [];

  for (let i = lookback; i < bars.length - lookback; i++) {
    const bar = bars[i] as Bar;
    const window = bars.slice(i - lookback, i + lookback + 1);
    if (window.every((other) => other === bar || other.h <= bar.h)) {
      highs.push({ price: bar.h, date: bar.t.slice(0, 10), touches: 1 });
    }
    if (window.every((other) => other === bar || other.l >= bar.l)) {
      lows.push({ price: bar.l, date: bar.t.slice(0, 10), touches: 1 });
    }
  }

  const merge = (levels: SwingLevel[]): SwingLevel[] => {
    const sorted = [...levels].sort((a, b) => a.price - b.price);
    const merged: SwingLevel[] = [];
    for (const level of sorted) {
      const last = merged[merged.length - 1];
      if (last && Math.abs(level.price - last.price) / last.price * 100 <= mergeTolerancePct) {
        last.price = (last.price * last.touches + level.price) / (last.touches + 1);
        last.touches += 1;
        if (level.date > last.date) last.date = level.date;
      } else {
        merged.push({ ...level });
      }
    }
    return merged;
  };

  const last = bars[bars.length - 1];
  const price = last ? last.c : 0;
  const mergedHighs = merge(highs);
  const mergedLows = merge(lows);

  return {
    support: [...mergedLows, ...mergedHighs]
      .filter((level) => level.price < price)
      .sort((a, b) => b.price - a.price)
      .slice(0, 5)
      .map(round),
    resistance: [...mergedHighs, ...mergedLows]
      .filter((level) => level.price > price)
      .sort((a, b) => a.price - b.price)
      .slice(0, 5)
      .map(round),
  };
}

function round(level: SwingLevel): SwingLevel {
  return { ...level, price: Number(level.price.toFixed(2)) };
}

export function pctChange(from: number, to: number): number {
  return Number((((to - from) / from) * 100).toFixed(2));
}

export function last<T>(values: (T | null)[]): T | null {
  for (let i = values.length - 1; i >= 0; i--) {
    const value = values[i];
    if (value !== null && value !== undefined) return value;
  }
  return null;
}
