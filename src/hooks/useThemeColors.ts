import { useAppStore } from '../store/useAppStore';

export function useThemeColors() {
  const { theme } = useAppStore();
  const dark = theme === 'dark';
  return {
    bg: dark ? '#0a0a0f' : '#f4f6fb',
    surface: dark ? '#12121a' : '#ffffff',
    surface2: dark ? '#1a1a2e' : '#eef1f8',
    border: dark ? '#2a2a3e' : '#d8dce8',
    text: dark ? '#f0f0ff' : '#0f0f1a',
    textSec: dark ? '#8888aa' : '#5a5a7a',
    violet: '#7c3aed',
    violetLight: '#a855f7',
    blue: '#3b82f6',
    green: '#10b981',
    orange: '#f59e0b',
    red: '#ef4444',
  };
}
