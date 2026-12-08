import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Design rules for members who are not digital natives:
 *  - Body text starts at 20pt and can be scaled up to 1.5x from Settings.
 *  - High contrast (dark navy text on white / cream), never grey-on-grey.
 *  - Every tap target is at least 60pt tall, with a word on it, not just an icon.
 */
export const colors = {
  background: '#FBF8F3',
  card: '#FFFFFF',
  text: '#1A1A1A',
  muted: '#4A4A4A', // still passes WCAG AA on white
  primary: '#1F3A5F',
  primaryText: '#FFFFFF',
  accent: '#B5651D',
  border: '#C9C2B6',
  danger: '#A61B1B',
  success: '#2E6B30',
  highlight: '#FFF1D6',
};

export const TEXT_SCALES = [
  { label: 'Large', value: 1 },
  { label: 'Larger', value: 1.2 },
  { label: 'Largest', value: 1.45 },
];

const BASE = { caption: 18, body: 20, heading: 24, title: 30 };
export type TextVariant = keyof typeof BASE;

const ScaleContext = createContext<{ scale: number; setScale: (s: number) => void }>({
  scale: 1,
  setScale: () => {},
});

export function TextScaleProvider({ children }: { children: React.ReactNode }) {
  const [scale, setScaleState] = useState(1);
  useEffect(() => {
    AsyncStorage.getItem('textScale').then((v) => v && setScaleState(Number(v)));
  }, []);
  const setScale = (s: number) => {
    setScaleState(s);
    AsyncStorage.setItem('textScale', String(s));
  };
  return <ScaleContext.Provider value={{ scale, setScale }}>{children}</ScaleContext.Provider>;
}

export function useTextScale() {
  return useContext(ScaleContext);
}

export function useFontSize(variant: TextVariant) {
  const { scale } = useTextScale();
  return Math.round(BASE[variant] * scale);
}

export const MIN_TAP = 60;
