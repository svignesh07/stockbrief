import { useEffect, useState } from 'react';
import { useApp } from '../../hooks/useApp';

/**
 * Chart colours. Series colours are the dataviz reference palette (slot 1 blue,
 * slot 2 orange), validated against this app's card surfaces in both themes.
 * Text, grid and axis use neutral tokens; text never wears a series colour.
 */
export interface ChartColors {
  dark: boolean;
  series1: string;
  series2: string;
  /** Categorical slots 1-5 (fixed order) and a neutral for "Others". */
  slices: string[];
  other: string;
  surface: string;
  text: string;
  textSecondary: string;
  grid: string;
  axis: string;
  track: string;
  gain: string;
}

const LIGHT: ChartColors = {
  dark: false,
  series1: '#257de0',
  series2: '#f47230',
  slices: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac'],
  other: '#9aa3b2',
  surface: '#fbfcfa',
  text: '#17233a',
  textSecondary: '#5f6b7d',
  grid: '#e7e9e4',
  axis: '#c2c6c0',
  track: '#cce3fd',
  gain: '#1b7a4b',
};

const DARK: ChartColors = {
  dark: true,
  series1: '#338ced',
  series2: '#e76624',
  slices: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b'],
  other: '#5d6b85',
  surface: '#151f32',
  text: '#eef1f6',
  textSecondary: '#9aa6bb',
  grid: '#26324a',
  axis: '#3a4763',
  track: '#1c3556',
  gain: '#53c556',
};

function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => (typeof window === 'undefined' ? false : window.matchMedia(query).matches));
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

export function useChartColors(): ChartColors {
  const { state } = useApp();
  const systemDark = useMedia('(prefers-color-scheme: dark)');
  const dark = state.prefs.theme === 'dark' || (state.prefs.theme === 'system' && systemDark);
  return dark ? DARK : LIGHT;
}
