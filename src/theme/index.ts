import { Appearance } from 'react-native';
import { getThemePref } from './prefs';

// Pearl & Teal: ivory page, white cards, deep teal as the main colour, gold as the accent.
const light = {
  primary: '#0E4D64',
  primaryDark: '#0A3A4C',
  primarySoft: '#E2EEF2',
  accent: '#C9A54C',
  bg: '#F6F5F1',
  card: '#FFFFFF',
  text: '#111827',
  muted: '#7B7F88',
  border: '#ECE8DE',
  danger: '#D64545',
  dangerSoft: '#FDECEC',
  warning: '#C77700',
  warningSoft: '#FFF4E0',
  info: '#2563EB',
  infoSoft: '#E8F0FE',
  success: '#15803D',
  successSoft: '#E7F6EC',
};

const dark: typeof light = {
  primary: '#2A8FA6',
  primaryDark: '#1F7389',
  primarySoft: '#16303A',
  accent: '#FFD978',
  bg: '#0C1222',
  card: '#141C30',
  text: '#ECEFF5',
  muted: '#8E97AB',
  border: '#222C45',
  danger: '#F07070',
  dangerSoft: '#3A1F22',
  warning: '#E3A23B',
  warningSoft: '#3A2E17',
  info: '#79A8FF',
  infoSoft: '#1B2740',
  success: '#4CC47F',
  successSoft: '#173322',
};

const pref = getThemePref();
/** True when the app draws in dark mode (system setting or the user's choice, applied at start-up). */
export const isDark = pref === 'dark' || (pref === 'system' && Appearance.getColorScheme() === 'dark');
export const colors = isDark ? dark : light;

export const severityStyle = {
  alert: { fg: colors.danger, bg: colors.dangerSoft },
  warning: { fg: colors.warning, bg: colors.warningSoft },
  tip: { fg: colors.info, bg: colors.infoSoft },
  good: { fg: colors.success, bg: colors.successSoft },
} as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 8, md: 12, lg: 16 };
