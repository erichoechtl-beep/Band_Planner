import Dexie, { type Table } from 'dexie';
import { arrayBufferToBase64, base64ToArrayBuffer, looksLikePdf, UserFacingError } from '../lib/files';
import { isValidDuration } from '../lib/time';
import { EXAMPLE_BAND_DATA, EXAMPLE_PERSONAL_NOTES } from './seedData';
import { STORAGE_ID } from '../lib/storage';

// ---------------------------------------------------------------------------
// Tabellen
// ---------------------------------------------------------------------------

export interface Song {
  id: string;
  title: string;
  artist: string;
  key: string;
  bpm: number | null;
  /** Wird nicht mehr angezeigt; bleibt nur erhalten, damit ältere Dateien unverändert durchlaufen. */
  tuning: string;
  /** Name aus den Sänger:innen der Band oder leer */
  leadVocals: string;
  /** Format MM:SS oder leer */
  duration: string;
  structure: string;
  chords: string;
  /** Dateiname des verknüpften PDFs; die Binärdaten liegen getrennt in `pdfs`. */
  pdfName: string | null;
  /** Dateiname des Drum Sheets (PDF für den Drummer); die Daten liegen in `drumSheets`. */
  drumSheetName: string | null;
  /** Dateiname des Bass Sheets (PDF für den Bassisten); die Daten liegen in `bassSheets`. */
  bassSheetName: string | null;
}

/** fix = fest eingeplant, offen = in Abklärung, raus = steht zur Wahl, ist aber nicht in der Setlist */
export type SongStatus = 'fix' | 'offen' | 'raus';
export const SONG_STATUSES: readonly SongStatus[] = ['fix', 'offen', 'raus'];

export interface Setlist {
  id: string;
  name: string;
  /** Reihenfolge aller Songs der Setlist, unabhängig vom Status */
  songIds: string[];
  /** Status je Song; fehlt ein Eintrag, gilt der Song als fix. */
  songStatus?: Record<string, SongStatus>;
}

export interface BandName {
  id: string;
  name: string;
  upvotes: number;
  downvotes: number;
}

// Binärdaten liegen bewusst als ArrayBuffer vor: Blobs in IndexedDB sind auf iOS-Geräten unzuverlässig.
export interface MoodboardItem {
  id: string;
  title: string;
  mimeType: string;
  data: ArrayBuffer;
  createdAt: string;
}

export interface SongPdf {
  songId: string;
  name: string;
  data: ArrayBuffer;
}

/** Eigene Band-Dokumente wie Technischer Rider, Angebot oder Pressetext. */
export interface BandDocument {
  id: string;
  title: string;
  /** Kennung aus DOCUMENT_CATEGORIES; Unbekanntes gilt als „sonstiges“. */
  category: string;
  fileName: string;
  mimeType: string;
  size: number;
  data: ArrayBuffer;
  createdAt: string;
}

/** Ein Termin im Probenkalender. Uhrzeit, Titel, Ort und Notiz sind optional. */
export type EventKind = 'probe' | 'konzert';
export const EVENT_KINDS: readonly EventKind[] = ['probe', 'konzert'];

export interface Rehearsal {
  id: string;
  /** Format JJJJ-MM-TT */
  date: string;
  /** Format HH:MM oder leer */
  time: string;
  /** Probe (blau) oder Konzert (orange) */
  kind: EventKind;
  /** Optionale Bezeichnung, z. B. „Adventmarkt“; leer zeigt die Art an */
  title: string;
  location: string;
  note: string;
}

/** Gerätespezifisch – gehört nicht zu den Band-Daten und wird nie exportiert oder überschrieben. */
export interface PersonalNote {
  id: string;
  songId: string;
  /** Kopie des Titels, damit eine Notiz lesbar bleibt, falls der Song aus den Band-Daten verschwindet. */
  songTitle: string;
  text: string;
  updatedAt: string;
}

/**
 * Steckbrief der Band – alles, was früher fest im Code stand. Gehört zu den Band-Daten und
 * reist in der band-data.json mit, damit jedes Mitglied denselben Namen und dieselbe Auswahl sieht.
 */
export interface BandProfile {
  /** Leer = die App wurde noch nicht eingerichtet */
  name: string;
  /** Auswahl für „Lead Vocals“ bei den Songs */
  singers: string[];
  /** Spotify-Playlist als Link oder ID; leer blendet den Player aus */
  spotifyPlaylist: string;
  /** Adresse, von der jedes Gerät den Band-Stand automatisch lädt (muss CORS erlauben, z. B. GitHub raw) */
  syncUrl: string;
  /** Seite, auf der der Admin die exportierte Datei hochlädt (z. B. GitHub-Upload) */
  publishUrl: string;
}

export const EMPTY_BAND_PROFILE: BandProfile = { name: '', singers: [], spotifyPlaylist: '', syncUrl: '', publishUrl: '' };

interface MetaEntry {
  key: MetaKey;
  value: string | boolean | null | BandProfile;
}

type MetaKey = 'bandDataUpdatedAt' | 'hasLocalChanges' | 'lastExportedAt' | 'lastSyncedAt' | 'lastSyncSource' | 'brainstormText' | 'bandProfile';

// ---------------------------------------------------------------------------
// Dateiformat band-data.json
// ---------------------------------------------------------------------------

export const BAND_DATA_FORMAT = 'band-planner';
export const BAND_DATA_VERSION = 1;
export const BAND_DATA_FILE_NAME = 'band-data.json';

export interface SongFile extends Omit<Song, 'pdfName' | 'drumSheetName' | 'bassSheetName'> {
  pdf: { name: string; base64: string } | null;
  /** Fehlt in älteren Dateien. */
  drumSheet: { name: string; base64: string } | null;
  /** Fehlt in älteren Dateien. */
  bassSheet: { name: string; base64: string } | null;
}

export interface MoodboardFile {
  id: string;
  title: string;
  mimeType: string;
  base64: string;
  createdAt: string;
}

export interface BandDataFile {
  format: typeof BAND_DATA_FORMAT;
  schemaVersion: number;
  lastUpdated: string;
  songs: SongFile[];
  setlists: Setlist[];
  bandNames: BandName[];
  moodboard: MoodboardFile[];
  /** Fehlt in älteren Dateien und gilt dann als leer. */
  rehearsals: Rehearsal[];
  /** Gemeinsamer Freitext im Band-Brainstorming; fehlt in älteren Dateien. */
  brainstormText: string;
  /** Band-Dokumente im Bereich „Medien“; fehlt in älteren Dateien. */
  documents: DocumentFile[];
  /** Steckbrief der Band; fehlt in älteren Dateien (null = lokalen Steckbrief behalten). */
  band: BandProfile | null;
}

export interface DocumentFile extends Omit<BandDocument, 'data'> {
  base64: string;
}

/** Die Band-Daten sind ungültig oder nicht erreichbar. */
export class BandDataError extends UserFacingError {}

// ---------------------------------------------------------------------------
// Datenbank & Seed
// ---------------------------------------------------------------------------

export function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  // crypto.randomUUID fehlt ohne HTTPS (z. B. Test im Heimnetz über http://192.168.…)
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function toTableRecords(file: BandDataFile) {
  const songs: Song[] = [];
  const pdfs: SongPdf[] = [];
  const drumSheets: SongPdf[] = [];
  const bassSheets: SongPdf[] = [];
  for (const { pdf, drumSheet, bassSheet, ...song } of file.songs) {
    songs.push({ ...song, pdfName: pdf?.name ?? null, drumSheetName: drumSheet?.name ?? null, bassSheetName: bassSheet?.name ?? null });
    if (bassSheet) bassSheets.push({ songId: song.id, name: bassSheet.name, data: base64ToArrayBuffer(bassSheet.base64) });
    if (pdf) pdfs.push({ songId: song.id, name: pdf.name, data: base64ToArrayBuffer(pdf.base64) });
    if (drumSheet) drumSheets.push({ songId: song.id, name: drumSheet.name, data: base64ToArrayBuffer(drumSheet.base64) });
  }
  const moodboard: MoodboardItem[] = file.moodboard.map(({ base64, ...item }) => ({
    ...item,
    data: base64ToArrayBuffer(base64),
  }));
  const documents: BandDocument[] = file.documents.map(({ base64, ...item }) => ({ ...item, data: base64ToArrayBuffer(base64) }));
  return { songs, pdfs, drumSheets, bassSheets, setlists: file.setlists, bandNames: file.bandNames, moodboard, rehearsals: file.rehearsals, documents };
}

class BandDatabase extends Dexie {
  songs!: Table<Song, string>;
  setlists!: Table<Setlist, string>;
  bandNames!: Table<BandName, string>;
  moodboard!: Table<MoodboardItem, string>;
  pdfs!: Table<SongPdf, string>;
  drumSheets!: Table<SongPdf, string>;
  bassSheets!: Table<SongPdf, string>;
  rehearsals!: Table<Rehearsal, string>;
  documents!: Table<BandDocument, string>;
  personalNotes!: Table<PersonalNote, string>;
  meta!: Table<MetaEntry, MetaKey>;

  constructor() {
    super(STORAGE_ID);
    this.version(1).stores({
      songs: 'id, title',
      setlists: 'id, name',
      bandNames: 'id, name',
      moodboard: 'id, createdAt',
      pdfs: 'songId',
      personalNotes: 'id, songId, updatedAt',
      meta: 'key',
    });
    // Version 2: Probenkalender. Bestehende Daten bleiben unverändert.
    this.version(2).stores({ rehearsals: 'id, date' });
    // Version 3: Band-Dokumente im Bereich „Medien“.
    this.version(3).stores({ documents: 'id, createdAt' });
    // Version 4: Termin-Art (Probe/Konzert) und Lead Vocals. Bestehende Einträge werden ergänzt.
    this.version(4)
      .stores({})
      .upgrade(async (tx) => {
        await tx.table('rehearsals').toCollection().modify((entry: Partial<Rehearsal> & { title: string }) => {
          if (!entry.kind) entry.kind = /konzert|auftritt|gig|show|festival/i.test(entry.title) ? 'konzert' : 'probe';
          if (/^(probe|konzert)$/i.test(entry.title.trim())) entry.title = '';
        });
        await tx.table('songs').toCollection().modify((song: Partial<Song>) => {
          if (song.leadVocals === undefined) song.leadVocals = '';
        });
      });
    // Version 5: Drum Sheets je Song (PDF für den Drummer), aufgebaut wie die Leadsheets.
    this.version(5)
      .stores({ drumSheets: 'songId' })
      .upgrade(async (tx) => {
        await tx.table('songs').toCollection().modify((song: Partial<Song>) => {
          if (song.drumSheetName === undefined) song.drumSheetName = null;
        });
      });
    // Version 6: Bass Sheets je Song (PDF für den Bassisten).
    this.version(6)
      .stores({ bassSheets: 'songId' })
      .upgrade(async (tx) => {
        await tx.table('songs').toCollection().modify((song: Partial<Song>) => {
          if (song.bassSheetName === undefined) song.bassSheetName = null;
        });
      });
    // Eine neue Datenbank bleibt leer: Die Ersteinrichtung fragt, ob die Band leer startet,
    // eine Band-Datei öffnet oder sich die Beispieldaten ansieht.
  }
}

export const db = new BandDatabase();

/** Alle Tabellen, die zum geteilten Band-Stand gehören. `personalNotes` fehlt hier absichtlich. */
function bandTables() {
  return [db.songs, db.pdfs, db.drumSheets, db.bassSheets, db.setlists, db.bandNames, db.moodboard, db.rehearsals, db.documents, db.meta];
}

/** Führt eine Admin-Änderung atomar aus und merkt sich, dass sie noch nicht exportiert wurde. */
export function bandWrite<T>(change: () => Promise<T>): Promise<T> {
  return db.transaction('rw', bandTables(), async () => {
    const result = await change();
    await db.meta.bulkPut([
      { key: 'bandDataUpdatedAt', value: new Date().toISOString() },
      { key: 'hasLocalChanges', value: true },
    ]);
    return result;
  });
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

export interface BandStatus {
  bandDataUpdatedAt: string | null;
  hasLocalChanges: boolean;
  lastExportedAt: string | null;
  lastSyncedAt: string | null;
  lastSyncSource: string | null;
}

export async function getBandStatus(): Promise<BandStatus> {
  const entries = await db.meta.toArray();
  const value = (key: MetaKey) => entries.find((entry) => entry.key === key)?.value ?? null;
  return {
    bandDataUpdatedAt: value('bandDataUpdatedAt') as string | null,
    hasLocalChanges: value('hasLocalChanges') === true,
    lastExportedAt: value('lastExportedAt') as string | null,
    lastSyncedAt: value('lastSyncedAt') as string | null,
    lastSyncSource: value('lastSyncSource') as string | null,
  };
}

/** Steckbrief der Band; vor der Einrichtung leer. */
export async function getBandProfile(): Promise<BandProfile> {
  const entry = await db.meta.get('bandProfile');
  const value = entry?.value;
  if (!value || typeof value !== 'object') return { ...EMPTY_BAND_PROFILE };
  return { ...EMPTY_BAND_PROFILE, ...value };
}

/** Speichert den Steckbrief als Teil der Band-Daten (gilt als Änderung, die exportiert werden muss). */
export function saveBandProfile(profile: BandProfile): Promise<void> {
  const clean: BandProfile = {
    name: profile.name.trim(),
    singers: [...new Set(profile.singers.map((entry) => entry.trim()).filter(Boolean))],
    spotifyPlaylist: profile.spotifyPlaylist.trim(),
    syncUrl: profile.syncUrl.trim(),
    publishUrl: profile.publishUrl.trim(),
  };
  return bandWrite(async () => {
    await db.meta.put({ key: 'bandProfile', value: clean });
  });
}

/**
 * Lädt die Beispiel-Band zum Ausprobieren. Ein vorhandener Steckbrief bleibt erhalten,
 * die Beispiel-Notizen kommen zu den persönlichen Notizen dazu.
 */
export async function loadExampleData(): Promise<void> {
  await applyBandData(structuredClone(EXAMPLE_BAND_DATA), 'Beispieldaten');
  await db.personalNotes.bulkPut(EXAMPLE_PERSONAL_NOTES);
}

// ---------------------------------------------------------------------------
// Validierung
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireArray(root: Record<string, unknown>, field: string): unknown[] {
  const value = root[field];
  if (!Array.isArray(value)) throw new BandDataError(`In der Datei fehlt die Liste „${field}“.`);
  return value;
}

function requireString(record: Record<string, unknown>, field: string, context: string): string {
  const value = record[field];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new BandDataError(`${context}: Das Feld „${field}“ fehlt oder ist leer.`);
  }
  return value;
}

function optionalString(record: Record<string, unknown>, field: string, context: string): string {
  const value = record[field];
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new BandDataError(`${context}: Das Feld „${field}“ muss Text sein.`);
  return value;
}

function count(record: Record<string, unknown>, field: string, context: string): number {
  const value = record[field] ?? 0;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new BandDataError(`${context}: Das Feld „${field}“ muss eine ganze Zahl ab 0 sein.`);
  }
  return value;
}

function decodeOrThrow(base64: string, context: string): ArrayBuffer {
  try {
    return base64ToArrayBuffer(base64);
  } catch {
    throw new BandDataError(`${context}: Die eingebetteten Base64-Daten sind beschädigt.`);
  }
}

function assertUniqueIds(items: { id: string }[], label: string): void {
  const seen = new Set<string>();
  for (const { id } of items) {
    if (seen.has(id)) throw new BandDataError(`${label}: Die ID „${id}“ kommt doppelt vor.`);
    seen.add(id);
  }
}

function parseSong(raw: unknown, index: number): SongFile {
  const context = `Song ${index + 1}`;
  if (!isRecord(raw)) throw new BandDataError(`${context}: Eintrag ist ungültig.`);
  const label = typeof raw.title === 'string' && raw.title ? `Song „${raw.title}“` : context;

  const duration = optionalString(raw, 'duration', label);
  if (duration !== '' && !isValidDuration(duration)) {
    throw new BandDataError(`${label}: Die Dauer „${duration}“ entspricht nicht dem Format MM:SS.`);
  }
  const bpm = raw.bpm ?? null;
  if (bpm !== null && (typeof bpm !== 'number' || !Number.isFinite(bpm) || bpm <= 0)) {
    throw new BandDataError(`${label}: Das Tempo (BPM) muss eine positive Zahl sein.`);
  }

  const pdf = parseEmbeddedPdf(raw.pdf, label, 'PDF');
  const drumSheet = parseEmbeddedPdf(raw.drumSheet, label, 'Drum Sheet');
  const bassSheet = parseEmbeddedPdf(raw.bassSheet, label, 'Bass Sheet');

  return {
    id: requireString(raw, 'id', label),
    title: requireString(raw, 'title', label),
    artist: optionalString(raw, 'artist', label),
    key: optionalString(raw, 'key', label),
    bpm,
    tuning: optionalString(raw, 'tuning', label),
    leadVocals: optionalString(raw, 'leadVocals', label),
    duration,
    structure: optionalString(raw, 'structure', label),
    chords: optionalString(raw, 'chords', label),
    pdf,
    drumSheet,
    bassSheet,
  };
}

function parseEmbeddedPdf(raw: unknown, label: string, what: string): { name: string; base64: string } | null {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw)) throw new BandDataError(`${label}: Die Angabe „${what}“ ist ungültig.`);
  const base64 = requireString(raw, 'base64', `${label} (${what})`);
  if (!looksLikePdf(decodeOrThrow(base64, `${label} (${what})`))) {
    throw new BandDataError(`${label}: Das eingebettete ${what} ist kein PDF.`);
  }
  return { name: requireString(raw, 'name', `${label} (${what})`), base64 };
}

function parseSetlist(raw: unknown, index: number, knownSongIds: Set<string>): Setlist {
  const context = `Setlist ${index + 1}`;
  if (!isRecord(raw)) throw new BandDataError(`${context}: Eintrag ist ungültig.`);
  if (!Array.isArray(raw.songIds)) throw new BandDataError(`${context}: Die Liste „songIds“ fehlt.`);
  // Verweise auf nicht vorhandene Songs und Dubletten werden still bereinigt.
  const songIds = [...new Set(raw.songIds)].filter(
    (id): id is string => typeof id === 'string' && knownSongIds.has(id),
  );
  const setlist: Setlist = { id: requireString(raw, 'id', context), name: requireString(raw, 'name', context), songIds };
  if (raw.songStatus !== undefined && raw.songStatus !== null) {
    if (!isRecord(raw.songStatus)) throw new BandDataError(`${context}: Die Angabe „songStatus“ ist ungültig.`);
    const songStatus: Record<string, SongStatus> = {};
    for (const id of songIds) {
      const value = raw.songStatus[id];
      if (value === undefined) continue;
      if (!SONG_STATUSES.includes(value as SongStatus)) {
        throw new BandDataError(`${context}: Der Status „${String(value)}“ ist unbekannt (erlaubt: fix, offen, raus).`);
      }
      songStatus[id] = value as SongStatus;
    }
    setlist.songStatus = songStatus;
  }
  return setlist;
}

function parseBandName(raw: unknown, index: number): BandName {
  const context = `Bandname ${index + 1}`;
  if (!isRecord(raw)) throw new BandDataError(`${context}: Eintrag ist ungültig.`);
  return {
    id: requireString(raw, 'id', context),
    name: requireString(raw, 'name', context),
    upvotes: count(raw, 'upvotes', context),
    downvotes: count(raw, 'downvotes', context),
  };
}

function parseMoodboardItem(raw: unknown, index: number): MoodboardFile {
  const context = `Moodboard-Bild ${index + 1}`;
  if (!isRecord(raw)) throw new BandDataError(`${context}: Eintrag ist ungültig.`);
  const mimeType = requireString(raw, 'mimeType', context);
  if (!mimeType.startsWith('image/')) throw new BandDataError(`${context}: Die Datei ist kein Bild.`);
  const base64 = requireString(raw, 'base64', context);
  decodeOrThrow(base64, context);
  return {
    id: requireString(raw, 'id', context),
    title: optionalString(raw, 'title', context),
    mimeType,
    base64,
    createdAt: optionalString(raw, 'createdAt', context) || new Date(0).toISOString(),
  };
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function isValidTime(value: string): boolean {
  return TIME_PATTERN.test(value);
}

function parseRehearsal(raw: unknown, index: number): Rehearsal {
  const context = `Probentermin ${index + 1}`;
  if (!isRecord(raw)) throw new BandDataError(`${context}: Eintrag ist ungültig.`);
  const date = requireString(raw, 'date', context);
  if (!isValidDate(date)) throw new BandDataError(`${context}: Das Datum „${date}“ entspricht nicht dem Format JJJJ-MM-TT.`);
  const time = optionalString(raw, 'time', context);
  if (time !== '' && !isValidTime(time)) throw new BandDataError(`${context}: Die Uhrzeit „${time}“ entspricht nicht dem Format HH:MM.`);
  const title = optionalString(raw, 'title', context);
  let kind: EventKind;
  if (raw.kind === undefined || raw.kind === null || raw.kind === '') {
    // Ältere Dateien kennen keine Art: Auftritte und Konzerte am Titel erkennen.
    kind = /konzert|auftritt|gig|show|festival/i.test(title) ? 'konzert' : 'probe';
  } else if (EVENT_KINDS.includes(raw.kind as EventKind)) {
    kind = raw.kind as EventKind;
  } else {
    throw new BandDataError(`${context}: Die Art „${String(raw.kind)}“ ist unbekannt (erlaubt: probe, konzert).`);
  }
  return {
    id: requireString(raw, 'id', context),
    date,
    time,
    kind,
    // „Probe“ bzw. „Konzert“ als Titel ist doppelt gemoppelt – dann zeigt die App die Art an.
    title: /^(probe|konzert)$/i.test(title.trim()) ? '' : title,
    location: optionalString(raw, 'location', context),
    note: optionalString(raw, 'note', context),
  };
}

function parseDocument(raw: unknown, index: number): DocumentFile {
  const context = `Dokument ${index + 1}`;
  if (!isRecord(raw)) throw new BandDataError(`${context}: Eintrag ist ungültig.`);
  const label = typeof raw.title === 'string' && raw.title ? `Dokument „${raw.title}“` : context;
  const base64 = requireString(raw, 'base64', label);
  const data = decodeOrThrow(base64, label);
  return {
    id: requireString(raw, 'id', label),
    title: requireString(raw, 'title', label),
    category: optionalString(raw, 'category', label) || 'sonstiges',
    fileName: requireString(raw, 'fileName', label),
    mimeType: optionalString(raw, 'mimeType', label) || 'application/octet-stream',
    size: data.byteLength,
    createdAt: optionalString(raw, 'createdAt', label) || new Date(0).toISOString(),
    base64,
  };
}

function parseBandProfile(raw: unknown): BandProfile | null {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw)) throw new BandDataError('Die Angabe „band“ ist ungültig.');
  const context = 'Band-Steckbrief';
  if (raw.singers !== undefined && !Array.isArray(raw.singers)) throw new BandDataError(`${context}: „singers“ muss eine Liste sein.`);
  const singers = ((raw.singers as unknown[] | undefined) ?? []).map((entry) => {
    if (typeof entry !== 'string') throw new BandDataError(`${context}: Jeder Eintrag in „singers“ muss Text sein.`);
    return entry.trim();
  });
  return {
    name: optionalString(raw, 'name', context).trim(),
    singers: [...new Set(singers.filter(Boolean))],
    spotifyPlaylist: optionalString(raw, 'spotifyPlaylist', context).trim(),
    syncUrl: optionalString(raw, 'syncUrl', context).trim(),
    publishUrl: optionalString(raw, 'publishUrl', context).trim(),
  };
}

/** Prüft eine geladene Datei vollständig, bevor irgendetwas in die Datenbank geschrieben wird. */
export function parseBandData(raw: unknown): BandDataFile {
  if (!isRecord(raw)) throw new BandDataError('Die Datei enthält keine Band-Daten.');
  if (raw.format !== BAND_DATA_FORMAT) {
    throw new BandDataError('Das ist keine Band-Planner-Datei (Kennung „format“ fehlt oder ist falsch).');
  }
  if (typeof raw.schemaVersion !== 'number') {
    throw new BandDataError('In der Datei fehlt die Versionsangabe „schemaVersion“.');
  }
  if (raw.schemaVersion > BAND_DATA_VERSION) {
    throw new BandDataError(
      `Die Datei stammt aus einer neueren App-Version (${raw.schemaVersion}). Bitte aktualisiere zuerst die App.`,
    );
  }
  const lastUpdated = requireString(raw, 'lastUpdated', 'Datei');
  if (Number.isNaN(new Date(lastUpdated).getTime())) {
    throw new BandDataError(`Der Zeitstempel „${lastUpdated}“ ist ungültig.`);
  }

  const songs = requireArray(raw, 'songs').map(parseSong);
  assertUniqueIds(songs, 'Songs');
  const knownSongIds = new Set(songs.map((song) => song.id));
  const setlists = requireArray(raw, 'setlists').map((entry, index) => parseSetlist(entry, index, knownSongIds));
  assertUniqueIds(setlists, 'Setlists');
  const bandNames = requireArray(raw, 'bandNames').map(parseBandName);
  assertUniqueIds(bandNames, 'Bandnamen');
  const moodboard = requireArray(raw, 'moodboard').map(parseMoodboardItem);
  assertUniqueIds(moodboard, 'Moodboard');
  // Probentermine und Freitext gibt es erst seit Herbst 2026; ältere Dateien bleiben gültig.
  if (raw.rehearsals !== undefined && !Array.isArray(raw.rehearsals)) {
    throw new BandDataError('Die Angabe „rehearsals“ muss eine Liste sein.');
  }
  const rehearsals = ((raw.rehearsals as unknown[] | undefined) ?? []).map(parseRehearsal);
  assertUniqueIds(rehearsals, 'Probentermine');
  const brainstormText = optionalString(raw, 'brainstormText', 'Datei');
  if (raw.documents !== undefined && !Array.isArray(raw.documents)) {
    throw new BandDataError('Die Angabe „documents“ muss eine Liste sein.');
  }
  const documents = ((raw.documents as unknown[] | undefined) ?? []).map(parseDocument);
  assertUniqueIds(documents, 'Dokumente');
  const band = parseBandProfile(raw.band);

  return {
    format: BAND_DATA_FORMAT,
    schemaVersion: BAND_DATA_VERSION,
    lastUpdated,
    songs,
    setlists,
    bandNames,
    moodboard,
    rehearsals,
    brainstormText,
    documents,
    band,
  };
}

export function parseBandDataText(text: string): BandDataFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BandDataError('Die Datei ist keine gültige JSON-Datei.');
  }
  return parseBandData(raw);
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/** Liest alle Band-Tabellen und verpackt sie samt Base64-Dateien. Persönliche Notizen bleiben außen vor. */
export async function buildBandDataFile(): Promise<BandDataFile> {
  return db.transaction('r', bandTables(), async () => {
    const [songs, pdfs, drumSheets, bassSheets, setlists, bandNames, moodboard, rehearsals, documents, textEntry, status, band] = await Promise.all([
      db.songs.toArray(),
      db.pdfs.toArray(),
      db.drumSheets.toArray(),
      db.bassSheets.toArray(),
      db.setlists.toArray(),
      db.bandNames.toArray(),
      db.moodboard.toArray(),
      db.rehearsals.orderBy('date').toArray(),
      db.documents.orderBy('createdAt').toArray(),
      db.meta.get('brainstormText'),
      getBandStatus(),
      getBandProfile(),
    ]);
    const pdfBySong = new Map(pdfs.map((pdf) => [pdf.songId, pdf]));
    const drumBySong = new Map(drumSheets.map((sheet) => [sheet.songId, sheet]));
    const bassBySong = new Map(bassSheets.map((sheet) => [sheet.songId, sheet]));
    const embed = (file: SongPdf | undefined) => (file ? { name: file.name, base64: arrayBufferToBase64(file.data) } : null);
    return {
      format: BAND_DATA_FORMAT,
      schemaVersion: BAND_DATA_VERSION,
      // Der Zeitstempel bezeichnet die letzte Änderung: Ein erneuter Export ohne Änderung
      // zählt für die Band nicht als neuer Stand.
      lastUpdated: status.bandDataUpdatedAt ?? new Date().toISOString(),
      songs: songs.map(({ pdfName: _pdfName, drumSheetName: _drumSheetName, bassSheetName: _bassSheetName, ...song }) => {
        return { ...song, pdf: embed(pdfBySong.get(song.id)), drumSheet: embed(drumBySong.get(song.id)), bassSheet: embed(bassBySong.get(song.id)) };
      }),
      setlists,
      bandNames,
      moodboard: moodboard.map(({ data, ...item }) => ({ ...item, base64: arrayBufferToBase64(data) })),
      rehearsals,
      brainstormText: typeof textEntry?.value === 'string' ? textEntry.value : '',
      documents: documents.map(({ data, ...item }) => ({ ...item, base64: arrayBufferToBase64(data) })),
      band,
    };
  });
}

export async function markExported(file: BandDataFile): Promise<void> {
  await db.meta.bulkPut([
    { key: 'bandDataUpdatedAt', value: file.lastUpdated },
    { key: 'hasLocalChanges', value: false },
    { key: 'lastExportedAt', value: new Date().toISOString() },
  ]);
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export interface ImportAssessment {
  /** Lokal gibt es Änderungen, die noch nicht exportiert wurden und verloren gingen. */
  hasLocalChanges: boolean;
  /** Der neue Stand ist älter als der lokale. */
  isOlder: boolean;
  /** Der neue Stand entspricht dem lokalen. */
  isSameVersion: boolean;
}

export async function assessImport(file: BandDataFile): Promise<ImportAssessment> {
  const status = await getBandStatus();
  const incoming = new Date(file.lastUpdated).getTime();
  const local = status.bandDataUpdatedAt ? new Date(status.bandDataUpdatedAt).getTime() : null;
  return {
    hasLocalChanges: status.hasLocalChanges,
    isOlder: local !== null && incoming < local,
    isSameVersion: local !== null && incoming === local,
  };
}

/**
 * Ersetzt den Band-Stand atomar: Scheitert ein Schritt, bleibt der alte Stand vollständig erhalten.
 * `personalNotes` gehört nicht zum Transaktionsumfang – Dexie würde jeden Zugriff darauf ablehnen.
 */
export async function applyBandData(file: BandDataFile, source: string): Promise<void> {
  const records = toTableRecords(file);
  await db.transaction('rw', bandTables(), async () => {
    await Promise.all([
      db.songs.clear(),
      db.pdfs.clear(),
      db.drumSheets.clear(),
      db.bassSheets.clear(),
      db.setlists.clear(),
      db.bandNames.clear(),
      db.moodboard.clear(),
      db.rehearsals.clear(),
      db.documents.clear(),
    ]);
    await db.songs.bulkAdd(records.songs);
    await db.pdfs.bulkAdd(records.pdfs);
    await db.drumSheets.bulkAdd(records.drumSheets);
    await db.bassSheets.bulkAdd(records.bassSheets);
    await db.setlists.bulkAdd(records.setlists);
    await db.bandNames.bulkAdd(records.bandNames);
    await db.moodboard.bulkAdd(records.moodboard);
    await db.rehearsals.bulkAdd(records.rehearsals);
    await db.documents.bulkAdd(records.documents);
    await db.meta.bulkPut([
      { key: 'brainstormText', value: file.brainstormText },
      { key: 'bandDataUpdatedAt', value: file.lastUpdated },
      { key: 'hasLocalChanges', value: false },
      { key: 'lastSyncedAt', value: new Date().toISOString() },
      { key: 'lastSyncSource', value: source },
      ...(file.band ? [{ key: 'bandProfile' as const, value: file.band }] : []),
    ]);
  });
}

/**
 * Eine eigene Instanz (z. B. die Seite einer bestimmten Band) liefert ihre band-data.json direkt
 * neben der App aus. Die allgemeine Produktversion hat keine feste Quelle.
 */
declare const __DEFAULT_SYNC_URL__: string | undefined;
export const DEFAULT_SYNC_URL: string = typeof __DEFAULT_SYNC_URL__ === 'string' ? __DEFAULT_SYNC_URL__ : '';

/** Woher dieses Gerät den Band-Stand lädt: eingetragene Adresse, sonst die Vorgabe der Instanz. */
export async function getSyncSource(): Promise<string> {
  const profile = await getBandProfile();
  return profile.syncUrl || DEFAULT_SYNC_URL;
}

/**
 * Lädt die band-data.json von der eingestellten Quelle.
 * `no-store` lädt immer komplett, `no-cache` fragt per ETag nach und überträgt bei unverändertem Stand nichts.
 */
export async function fetchBandDataFromServer(cache: RequestCache = 'no-store'): Promise<BandDataFile> {
  const source = await getSyncSource();
  if (!source) {
    throw new BandDataError('Für diese Band ist keine Online-Quelle eingetragen. Teile den Band-Stand als Datei oder trage unter „Band & Sync“ eine Adresse ein.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new BandDataError(
      'Du bist gerade offline. Der Server-Sync braucht eine Internetverbindung – deine lokalen Daten bleiben verfügbar.',
    );
  }
  let response: Response;
  try {
    response = await fetch(source, { cache });
  } catch {
    throw new BandDataError('Der Server ist nicht erreichbar. Bitte prüfe die Internetverbindung und versuche es erneut.');
  }
  if (response.status === 404) {
    throw new BandDataError('Unter der eingetragenen Adresse liegt keine band-data.json. Der Admin muss sie zuerst hochladen.');
  }
  if (!response.ok) {
    throw new BandDataError(`Der Server hat mit einem Fehler geantwortet (Status ${response.status}).`);
  }
  return parseBandDataText(await response.text());
}

export type AutoSyncDecision = 'skip' | 'apply' | 'ask';

/**
 * Entscheidet, was mit einem Server-Stand passiert: Neuere Stände werden übernommen,
 * außer es gibt lokale, nicht exportierte Änderungen – dann wird gefragt.
 */
export function decideAutoSync(assessment: ImportAssessment): AutoSyncDecision {
  if (assessment.isSameVersion || assessment.isOlder) return 'skip';
  return assessment.hasLocalChanges ? 'ask' : 'apply';
}

export type AutoSyncResult =
  | { kind: 'current' }
  | { kind: 'updated'; file: BandDataFile }
  | { kind: 'conflict'; file: BandDataFile };

/** Prüft den Server auf einen neueren Band-Stand und übernimmt ihn, wenn dabei nichts verloren geht. */
export async function autoSyncFromServer(): Promise<AutoSyncResult> {
  if (!(await getSyncSource())) return { kind: 'current' };
  const file = await fetchBandDataFromServer('no-cache');
  const decision = decideAutoSync(await assessImport(file));
  if (decision === 'skip') return { kind: 'current' };
  if (decision === 'ask') return { kind: 'conflict', file };
  await applyBandData(file, 'Automatisch vom Server');
  return { kind: 'updated', file };
}

// ---------------------------------------------------------------------------
// Fehlertexte
// ---------------------------------------------------------------------------

export function describeError(error: unknown): string {
  if (error instanceof UserFacingError) return error.message;
  const candidate = error as { name?: string; inner?: { name?: string } } | null;
  if (candidate?.name === 'QuotaExceededError' || candidate?.inner?.name === 'QuotaExceededError') {
    return 'Der Speicher dieses Geräts ist voll. Bitte gib Speicherplatz frei und versuche es erneut.';
  }
  return 'Die Daten konnten nicht verarbeitet werden. Bitte versuche es erneut.';
}
