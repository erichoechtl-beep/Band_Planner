import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Check, Drum, FileText, Guitar, ListPlus, Loader2, Upload, type LucideIcon } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useFeedback } from '../context/FeedbackContext';
import { addSongs, attachSheets, type SheetAssignment, type SheetKind } from '../db/bandActions';
import { db, describeError, type Song } from '../db/schema';
import { formatBytes, looksLikePdf } from '../lib/files';
import { imagesToPdf, isImageFile } from '../lib/imagesToPdf';
import { matchSong, normalizeTitle, parseSongLines, titleFromFileName } from '../lib/quickAdd';
import { Button, Modal } from './ui';

const MAX_SHEET_BYTES = 30 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Songliste einfügen
// ---------------------------------------------------------------------------

/** Viele Songs auf einmal: eine Zeile pro Song, optional direkt in eine Setlist. */
export function BulkSongsModal({ onClose }: { onClose: () => void }) {
  const { toast } = useFeedback();
  const songs = useLiveQuery(() => db.songs.toArray(), []);
  const setlists = useLiveQuery(() => db.setlists.toArray(), []);
  const [text, setText] = useState('');
  const [setlistId, setSetlistId] = useState('');
  const [saving, setSaving] = useState(false);

  const known = useMemo(() => new Set((songs ?? []).map((song) => normalizeTitle(song.title))), [songs]);
  const lines = useMemo(() => parseSongLines(text), [text]);
  const seen = new Set<string>();
  const rows = lines.map((line) => {
    const key = normalizeTitle(line.title);
    const duplicate = known.has(key) || seen.has(key);
    seen.add(key);
    return { ...line, duplicate };
  });
  const fresh = rows.filter((row) => !row.duplicate);

  const save = async () => {
    if (fresh.length === 0) return;
    setSaving(true);
    try {
      await addSongs(
        fresh.map(({ title, artist }) => ({ title, artist })),
        setlistId || null,
      );
      const target = setlists?.find((entry) => entry.id === setlistId);
      toast(`${fresh.length} ${fresh.length === 1 ? 'Song' : 'Songs'} angelegt${target ? ` und in „${target.name}“ eingetragen` : ''}.`);
      onClose();
    } catch (error) {
      toast(describeError(error), 'error');
      setSaving(false);
    }
  };

  return (
    <Modal title="Songliste einfügen" subtitle="Eine Zeile pro Song" onClose={onClose}>
      <div className="flex min-h-full flex-col gap-4 p-5">
        <div>
          <label className="field-label" htmlFor="bulk-songs">
            Songs (Titel – Interpret)
          </label>
          <textarea
            id="bulk-songs"
            className="field min-h-44 font-mono text-sm"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={'Hit the Road Jack – Ray Charles\nJolene – Dolly Parton\nWonderwall – Oasis'}
            autoFocus
          />
          <p className="mt-1.5 text-xs text-stage-subtle">Funktioniert mit „–“, „-“, „;“ oder direkt aus Excel kopiert. Tonart, Tempo und Leadsheet ergänzt du später.</p>
        </div>

        {setlists && setlists.length > 0 && (
          <div>
            <label className="field-label" htmlFor="bulk-setlist">
              Gleich in eine Setlist eintragen
            </label>
            <select id="bulk-setlist" className="field" value={setlistId} onChange={(event) => setSetlistId(event.target.value)}>
              <option value="">Nein, nur ins Repertoire</option>
              {setlists.map((setlist) => (
                <option key={setlist.id} value={setlist.id}>
                  {setlist.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {rows.length > 0 && (
          <div className="rounded-xl border border-stage-line">
            <p className="border-b border-stage-line px-4 py-2.5 text-sm font-semibold">
              Vorschau: {fresh.length} neue {fresh.length === 1 ? 'Song' : 'Songs'}
              {rows.length > fresh.length && <span className="font-normal text-stage-muted"> · {rows.length - fresh.length} schon vorhanden</span>}
            </p>
            <ul className="max-h-64 divide-y divide-stage-line overflow-y-auto" aria-label="Vorschau der Songs">
              {rows.map((row, index) => (
                <li key={index} className={`flex items-center gap-3 px-4 py-2 text-sm ${row.duplicate ? 'text-stage-subtle line-through' : ''}`}>
                  <span className="min-w-0 flex-1 truncate font-medium">{row.title}</span>
                  <span className="min-w-0 max-w-[45%] truncate text-stage-muted">{row.artist}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="sticky bottom-0 mt-auto flex justify-end gap-2 bg-stage-surface pt-2">
          <Button variant="ghost" onClick={onClose}>
            Abbrechen
          </Button>
          <Button variant="primary" icon={saving ? Loader2 : ListPlus} disabled={saving || fresh.length === 0} onClick={save}>
            {fresh.length > 0 ? `${fresh.length} ${fresh.length === 1 ? 'Song' : 'Songs'} anlegen` : 'Songs anlegen'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Viele Sheets hochladen und automatisch zuordnen
// ---------------------------------------------------------------------------

const KINDS: { id: SheetKind; label: string; icon: LucideIcon }[] = [
  { id: 'leadsheet', label: 'Leadsheets', icon: FileText },
  { id: 'bass', label: 'Bass Sheets', icon: Guitar },
  { id: 'drum', label: 'Drum Sheets', icon: Drum },
];

const NEW_SONG = '__neu__';

interface PendingSheet {
  fileName: string;
  name: string;
  data: ArrayBuffer | null;
  error: string | null;
  /** Song-ID oder NEW_SONG */
  target: string;
  newTitle: string;
}

async function readSheetFile(file: File): Promise<{ name: string; data: ArrayBuffer }> {
  if (isImageFile(file)) {
    const data = await imagesToPdf([file]);
    if (data.byteLength > MAX_SHEET_BYTES) throw new Error(`zu groß (${formatBytes(data.byteLength)})`);
    return { name: `${file.name.replace(/\.[^.]+$/, '')}.pdf`, data };
  }
  if (file.size > MAX_SHEET_BYTES) throw new Error(`zu groß (${formatBytes(file.size)})`);
  const data = await file.arrayBuffer();
  if (!looksLikePdf(data)) throw new Error('kein PDF');
  return { name: file.name, data };
}

const hasSheet = (song: Song, kind: SheetKind) => Boolean(kind === 'bass' ? song.bassSheetName : kind === 'drum' ? song.drumSheetName : song.pdfName);

/**
 * PDFs oder Fotos auswählen – jede Datei wird anhand ihres Namens einem Song zugeordnet.
 * Passt keiner, entsteht ein neuer Song mit dem Dateinamen als Titel. Vor dem Speichern lässt
 * sich jede Zuordnung ändern.
 */
export function BulkSheetsModal({ onClose, initialKind = 'leadsheet' }: { onClose: () => void; initialKind?: SheetKind }) {
  const { toast } = useFeedback();
  const songs = useLiveQuery(() => db.songs.toArray(), []);
  const [kind, setKind] = useState<SheetKind>(initialKind);
  const [pending, setPending] = useState<PendingSheet[]>([]);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const sortedSongs = useMemo(() => [...(songs ?? [])].sort((a, b) => a.title.localeCompare(b.title, 'de')), [songs]);
  const songsById = useMemo(() => new Map(sortedSongs.map((song) => [song.id, song])), [sortedSongs]);

  const pick = async (files: File[]) => {
    if (files.length === 0) return;
    setReading(true);
    const next: PendingSheet[] = [];
    for (const file of files) {
      const match = matchSong(file.name, sortedSongs);
      const base: PendingSheet = { fileName: file.name, name: file.name, data: null, error: null, target: match?.id ?? NEW_SONG, newTitle: titleFromFileName(file.name) };
      try {
        const { name, data } = await readSheetFile(file);
        next.push({ ...base, name, data });
      } catch (error) {
        next.push({ ...base, error: error instanceof Error ? error.message : 'nicht lesbar' });
      }
    }
    setPending((current) => [...current, ...next]);
    setReading(false);
  };

  const update = (index: number, change: Partial<PendingSheet>) => setPending((current) => current.map((entry, i) => (i === index ? { ...entry, ...change } : entry)));
  const usable = pending.filter((entry) => entry.data && (entry.target !== NEW_SONG || entry.newTitle.trim()));
  const kindLabel = KINDS.find(({ id }) => id === kind)!.label;

  const save = async () => {
    setSaving(true);
    try {
      const assignments: SheetAssignment[] = usable.map((entry) => ({
        songId: entry.target === NEW_SONG ? null : entry.target,
        newTitle: entry.newTitle.trim(),
        name: entry.name,
        data: entry.data!,
      }));
      const { created, attached } = await attachSheets(kind, assignments);
      toast(`${attached} ${kindLabel} gespeichert${created > 0 ? `, ${created} ${created === 1 ? 'neuer Song' : 'neue Songs'} angelegt` : ''}.`);
      onClose();
    } catch (error) {
      toast(describeError(error), 'error');
      setSaving(false);
    }
  };

  return (
    <Modal title="Sheets hochladen" subtitle="Mehrere Dateien auf einmal – die App ordnet sie den Songs zu" onClose={onClose}>
      <div className="flex min-h-full flex-col gap-4 p-5">
        <div role="group" aria-label="Art der Sheets" className="grid grid-cols-3 gap-1 rounded-lg border border-stage-line bg-stage-bg p-1">
          {KINDS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={kind === id}
              onClick={() => setKind(id)}
              className={`flex min-h-touch items-center justify-center gap-1.5 rounded-md px-2 text-sm font-semibold transition-colors ${
                kind === id ? 'bg-stage-surface shadow-panel' : 'text-stage-muted hover:text-stage-text'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden />
              {label}
            </button>
          ))}
        </div>

        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf,image/*"
          multiple
          className="sr-only"
          aria-label="Sheet-Dateien auswählen"
          onChange={(event) => {
            void pick(Array.from(event.target.files ?? []));
            event.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={reading}
          className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-stage-strong bg-stage-bg px-4 py-6 text-center transition-colors hover:border-brand hover:bg-brand/[0.04]"
        >
          {reading ? <Loader2 className="h-7 w-7 animate-spin text-brand" aria-hidden /> : <Upload className="h-7 w-7 text-brand" aria-hidden />}
          <span className="font-semibold">{reading ? 'Dateien werden gelesen …' : pending.length > 0 ? 'Weitere Dateien auswählen' : 'PDFs oder Fotos auswählen'}</span>
          <span className="text-sm text-stage-muted">Tipp: Benenne die Dateien nach dem Song, z. B. „Jolene.pdf“ – dann passt die Zuordnung sofort.</span>
        </button>

        {pending.length > 0 && (
          <ul className="flex flex-col gap-2" aria-label="Zuordnung der Dateien">
            {pending.map((entry, index) => {
              const song = entry.target !== NEW_SONG ? songsById.get(entry.target) : undefined;
              return (
                <li key={`${entry.fileName}-${index}`} className="rounded-xl border border-stage-line p-3">
                  <p className="flex items-center gap-2 text-sm">
                    <FileText className="h-4 w-4 shrink-0 text-accent" aria-hidden />
                    <span className="min-w-0 flex-1 truncate font-medium">{entry.fileName}</span>
                    {entry.error ? (
                      <span className="flex shrink-0 items-center gap-1 font-medium text-danger">
                        <AlertTriangle className="h-4 w-4" aria-hidden /> {entry.error}
                      </span>
                    ) : (
                      <Check className="h-4 w-4 shrink-0 text-ok" aria-label="lesbar" />
                    )}
                  </p>
                  {!entry.error && (
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <select className="field" aria-label={`Song für ${entry.fileName}`} value={entry.target} onChange={(event) => update(index, { target: event.target.value })}>
                        <option value={NEW_SONG}>+ Neuer Song</option>
                        {sortedSongs.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.title}
                          </option>
                        ))}
                      </select>
                      {entry.target === NEW_SONG ? (
                        <input className="field" aria-label={`Titel des neuen Songs für ${entry.fileName}`} value={entry.newTitle} onChange={(event) => update(index, { newTitle: event.target.value })} placeholder="Titel" />
                      ) : (
                        <p className="flex items-center text-sm text-stage-muted">{song && hasSheet(song, kind) ? 'Ersetzt das vorhandene Sheet.' : 'Wird diesem Song zugeordnet.'}</p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="sticky bottom-0 mt-auto flex justify-end gap-2 bg-stage-surface pt-2">
          <Button variant="ghost" onClick={onClose}>
            Abbrechen
          </Button>
          <Button variant="primary" icon={saving ? Loader2 : Check} disabled={saving || reading || usable.length === 0} onClick={save}>
            {usable.length > 0 ? `${usable.length} ${kindLabel} speichern` : 'Speichern'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
