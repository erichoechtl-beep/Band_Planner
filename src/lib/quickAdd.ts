/**
 * Hilfen fürs schnelle Anlegen: eine eingefügte Songliste zerlegen und hochgeladene
 * Dateien anhand des Dateinamens den passenden Songs zuordnen.
 */

export interface SongLine {
  title: string;
  artist: string;
}

/**
 * Eine Zeile pro Song: „Titel – Interpret“, „Titel - Interpret“, „Titel; Interpret“ oder mit Tab
 * getrennt (z. B. aus Excel kopiert). Aufzählungszeichen und Nummern am Zeilenanfang fallen weg.
 */
export function parseSongLines(text: string): SongLine[] {
  const result: SongLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, '').trim();
    if (!line) continue;
    const parts = line.split(/\t|\s+[–—-]\s+|\s*;\s*/).map((part) => part.trim()).filter(Boolean);
    if (parts.length === 0) continue;
    result.push({ title: parts[0], artist: parts.slice(1).join(' – ') });
  }
  return result;
}

/** Vergleichsform: Kleinbuchstaben, ohne Akzente, nur Buchstaben und Ziffern. */
export function normalizeTitle(value: string): string {
  return value
    .toLocaleLowerCase('de')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

const SHEET_WORDS = /\b(lead\s*sheets?|leadsheets?|bass\s*sheets?|drum\s*sheets?|bass\s*tabs?|tabs?|bass|drums?|sheets?|chords?|akkorde|noten|final|neu|new|v\d+)\b/gi;

/** Macht aus „Aint_No_Sunshine-Leadsheet.pdf“ einen lesbaren Songtitel („Aint No Sunshine“). */
export function titleFromFileName(fileName: string): string {
  const cleaned = fileName
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[_+]+/g, ' ')
    .replace(SHEET_WORDS, ' ')
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s*[-–—]\s*$/g, '')
    .replace(/^\s*[-–—]\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned || fileName.replace(/\.[a-z0-9]{2,5}$/i, '');
}

/**
 * Sucht den Song, dessen Titel im Dateinamen vorkommt (oder umgekehrt). Bei mehreren Treffern
 * gewinnt der längste Titel, damit „Jolene“ nicht „Jolene (Live)“ verdrängt.
 */
export function matchSong<T extends { id: string; title: string }>(fileName: string, songs: T[]): T | null {
  const file = normalizeTitle(titleFromFileName(fileName));
  if (!file) return null;
  // Rangfolge: gleicher Titel > Titel steckt im Dateinamen (längster gewinnt) > Dateiname steckt im Titel (kürzester gewinnt)
  let best: T | null = null;
  let bestScore = 0;
  for (const song of songs) {
    const title = normalizeTitle(song.title);
    if (title.length < 3) continue;
    let score = 0;
    if (title === file) score = 3000;
    else if (file.includes(title)) score = 2000 + title.length;
    else if (file.length >= 5 && title.includes(file)) score = 1000 - title.length;
    if (score > bestScore) {
      best = song;
      bestScore = score;
    }
  }
  return best;
}
