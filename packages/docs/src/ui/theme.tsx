import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import type { IconName, ThemeChoice } from '../shared/types.js';
import { useOptionalDocsConfig } from './context.js';
import { DocsIcon } from './icons.js';

const DEFAULT_THEME_STORAGE_KEY = 'dk-theme';
const DEFAULT_MOTION_STORAGE_KEY = 'dk-calm';
const THEME_CHANGE_EVENT = 'dk-theme-change';
export const THEME_INTENT_EVENT = 'dk-theme-intent';
export const MOTION_CHANGE_EVENT = 'dk-motion';

export interface ThemeToggleProps {
  storageKey?: string;
}

export interface MotionToggleProps {
  storageKey?: string;
}

function parseThemeChoice(raw: string | null): ThemeChoice {
  if (raw === 'light' || raw === 'dark') {
    return raw;
  }
  return 'system';
}

function nextThemeChoice(current: ThemeChoice): ThemeChoice {
  switch (current) {
    case 'system':
      return 'light';
    case 'light':
      return 'dark';
    case 'dark':
      return 'system';
  }
}

function themeIconName(theme: ThemeChoice): IconName {
  switch (theme) {
    case 'system':
      return 'system';
    case 'light':
      return 'sun';
    case 'dark':
      return 'moon';
  }
}

function applyThemeToDocument(theme: ThemeChoice): void {
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement;
  if (theme === 'system') {
    root.removeAttribute('data-theme');
    return;
  }
  root.setAttribute('data-theme', theme);
}

function readStoredTheme(storageKey: string): ThemeChoice {
  if (typeof window === 'undefined') {
    return 'system';
  }
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (stored === 'light' || stored === 'dark') {
      return stored;
    }
  } catch {
    // Storage unavailable; inspect active document attribute instead.
  }
  if (typeof document === 'undefined') {
    return 'system';
  }
  return parseThemeChoice(document.documentElement.getAttribute('data-theme'));
}

function writeStoredTheme(options: { storageKey: string; theme: ThemeChoice }): void {
  try {
    if (options.theme === 'system') {
      window.localStorage.removeItem(options.storageKey);
    }
    if (options.theme !== 'system') {
      window.localStorage.setItem(options.storageKey, options.theme);
    }
  } catch {
    // Ignore storage write errors in restricted browsing contexts.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: options.storageKey }));
  }
}

function dispatchThemeIntent(): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.dispatchEvent(new CustomEvent(THEME_INTENT_EVENT));
}

function getServerThemeSnapshot(): ThemeChoice {
  return 'system';
}

export function ThemeToggle({ storageKey }: ThemeToggleProps): ReactElement {
  const config = useOptionalDocsConfig();
  const resolvedKey = storageKey ?? config?.themeStorageKey ?? DEFAULT_THEME_STORAGE_KEY;

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === 'undefined') {
        return () => {};
      }
      const handleStorage = (event: StorageEvent): void => {
        if (event.key === null || event.key === resolvedKey) {
          onStoreChange();
        }
      };
      const handleLocalChange = (event: Event): void => {
        const customEvent = event as CustomEvent<string>;
        if (customEvent.detail === resolvedKey) {
          onStoreChange();
        }
      };
      window.addEventListener('storage', handleStorage);
      window.addEventListener(THEME_CHANGE_EVENT, handleLocalChange);
      return () => {
        window.removeEventListener('storage', handleStorage);
        window.removeEventListener(THEME_CHANGE_EVENT, handleLocalChange);
      };
    },
    [resolvedKey],
  );

  const getSnapshot = useCallback(() => readStoredTheme(resolvedKey), [resolvedKey]);

  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerThemeSnapshot);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const handleToggle = useCallback(() => {
    const next = nextThemeChoice(theme);
    applyThemeToDocument(next);
    writeStoredTheme({ storageKey: resolvedKey, theme: next });
  }, [resolvedKey, theme]);

  const next = nextThemeChoice(theme);
  const label = `Theme: ${theme}. Switch to ${next} theme.`;

  return (
    <button
      type="button"
      className="dk-btn"
      data-variant="bare"
      data-theme-toggle=""
      aria-label={label}
      title={label}
      onPointerEnter={dispatchThemeIntent}
      onFocus={dispatchThemeIntent}
      onClick={handleToggle}
    >
      <DocsIcon name={themeIconName(theme)} />
    </button>
  );
}

/* ---------- MotionToggle ---------- */

function parseCalmChoice(raw: string | null): boolean {
  return raw === '1' || raw === 'true';
}

function applyCalmToDocument(isCalm: boolean): void {
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement;
  if (isCalm) {
    root.setAttribute('data-calm', '');
    return;
  }
  root.removeAttribute('data-calm');
}

function readStoredCalm(storageKey: string): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (stored !== null) {
      return parseCalmChoice(stored);
    }
  } catch {
    // Storage unavailable; inspect active document attribute instead.
  }
  if (typeof document === 'undefined') {
    return false;
  }
  return document.documentElement.hasAttribute('data-calm');
}

function writeStoredCalm(options: { storageKey: string; isCalm: boolean }): void {
  try {
    if (options.isCalm) {
      window.localStorage.setItem(options.storageKey, '1');
    }
    if (!options.isCalm) {
      window.localStorage.removeItem(options.storageKey);
    }
  } catch {
    // Ignore storage write errors in restricted browsing contexts.
  }
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent(MOTION_CHANGE_EVENT));
  }
}

function getServerCalmSnapshot(): boolean {
  return false;
}

export function MotionToggle({ storageKey }: MotionToggleProps): ReactElement {
  const config = useOptionalDocsConfig();
  const resolvedKey = storageKey ?? config?.motionStorageKey ?? DEFAULT_MOTION_STORAGE_KEY;

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === 'undefined' || typeof document === 'undefined') {
        return () => {};
      }
      const handleStorage = (event: StorageEvent): void => {
        if (event.key === null || event.key === resolvedKey) {
          onStoreChange();
        }
      };
      const handleMotionChange = (): void => {
        onStoreChange();
      };
      window.addEventListener('storage', handleStorage);
      document.addEventListener(MOTION_CHANGE_EVENT, handleMotionChange);
      return () => {
        window.removeEventListener('storage', handleStorage);
        document.removeEventListener(MOTION_CHANGE_EVENT, handleMotionChange);
      };
    },
    [resolvedKey],
  );

  const getSnapshot = useCallback(() => readStoredCalm(resolvedKey), [resolvedKey]);
  const isCalm = useSyncExternalStore(subscribe, getSnapshot, getServerCalmSnapshot);

  useEffect(() => {
    applyCalmToDocument(isCalm);
  }, [isCalm]);

  const handleToggle = useCallback(() => {
    const nextCalm = !isCalm;
    applyCalmToDocument(nextCalm);
    writeStoredCalm({ storageKey: resolvedKey, isCalm: nextCalm });
  }, [isCalm, resolvedKey]);

  const label = isCalm ? 'Motion paused. Resume motion.' : 'Motion active. Pause motion.';

  return (
    <button
      type="button"
      className="dk-btn dk-motion"
      data-variant="bare"
      data-now={isCalm ? 'play' : 'pause'}
      aria-pressed={isCalm}
      aria-label={label}
      title={label}
      onClick={handleToggle}
    >
      <span data-when="pause">
        <DocsIcon name="pause" />
        <span>Pause motion</span>
      </span>
      <span data-when="play">
        <DocsIcon name="play" />
        <span>Resume motion</span>
      </span>
    </button>
  );
}
