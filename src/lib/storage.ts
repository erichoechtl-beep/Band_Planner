declare const __STORAGE_ID__: string | undefined;

/**
 * Name der Datenbank und Präfix der Einstellungen auf dem Gerät.
 * Mehrere Versionen auf derselben Domain (z. B. die BROTHR-Seite und die Produktversion unter /app/)
 * teilen sich sonst IndexedDB und localStorage und würden gegenseitig ihre Daten anzeigen.
 * Der Wert kommt beim Bauen aus vite.config.ts; ohne ihn (Tests) gilt der ursprüngliche Name.
 */
export const STORAGE_ID: string = typeof __STORAGE_ID__ === 'string' && __STORAGE_ID__ ? __STORAGE_ID__ : 'band-planner';

/** Schlüssel für localStorage, getrennt je Version. */
export function localKey(name: string): string {
  return `${STORAGE_ID}:${name}`;
}
