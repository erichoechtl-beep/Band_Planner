import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addBandName,
  addDocument,
  addSongs,
  addSongsToSetlist,
  addSongToSetlist,
  attachSheets,
  createSetlistWithSongs,
  setSetlistSongs,
  setSongStatus,
  deleteSong,
  saveBrainstormText,
  saveRehearsal,
  savePersonalNote,
  saveSong,
} from './bandActions';
import {
  applyBandData,
  autoSyncFromServer,
  decideAutoSync,
  assessImport,
  BandDataError,
  buildBandDataFile,
  db,
  fetchBandDataFromServer,
  getBandStatus,
  markExported,
  parseBandData,
  parseBandDataText,
  type BandDataFile,
  getBandProfile,
  EMPTY_BAND_PROFILE,
  loadExampleData,
  saveBandProfile,
} from './schema';
import { EXAMPLE_BAND_DATA as SEED_BAND_DATA } from './seedData';

function cloneSeed(): BandDataFile {
  return structuredClone(SEED_BAND_DATA);
}

beforeEach(async () => {
  await db.delete();
  await db.open();
  // Die meisten Tests arbeiten mit der Beispiel-Band.
  await loadExampleData();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Start-Daten', () => {
  it('legt eine neue Datenbank leer an – Beispieldaten nur auf Wunsch', async () => {
    await db.delete();
    await db.open();
    expect(await db.songs.count()).toBe(0);
    expect(await db.setlists.count()).toBe(0);
    expect((await getBandProfile()).name).toBe('');

    await loadExampleData();
    expect(await db.songs.count()).toBeGreaterThanOrEqual(3);
    expect(await db.setlists.count()).toBeGreaterThanOrEqual(1);
    expect(await db.bandNames.count()).toBeGreaterThanOrEqual(3);
    expect(await db.personalNotes.count()).toBeGreaterThanOrEqual(1);

    const songs = await db.songs.toArray();
    for (const song of songs) await deleteSong(song.id);
    db.close();
    await db.open();
    expect(await db.songs.count()).toBe(0);
  });

  it('die mitgelieferte band-data.json ist gültig', () => {
    const text = readFileSync(new URL('../../instances/brothr/band-data.json', import.meta.url), 'utf8');
    expect(() => parseBandDataText(text)).not.toThrow();
  });
});

describe('Schutz persönlicher Notizen', () => {
  it('Import lässt personalNotes vollständig unangetastet', async () => {
    await savePersonalNote({ songId: 'song-major-tom', songTitle: 'Major Tom', text: 'Meine Notiz' });
    const before = await db.personalNotes.toArray();

    const incoming = cloneSeed();
    incoming.lastUpdated = '2030-01-01T00:00:00.000Z';
    incoming.songs = incoming.songs.slice(0, 1);
    incoming.setlists = [];
    await applyBandData(incoming, 'Test');

    expect(await db.songs.count()).toBe(1);
    expect(await db.personalNotes.toArray()).toEqual(before);
  });

  it('Löschen eines Songs behält die zugehörigen Notizen', async () => {
    const before = await db.personalNotes.count();
    await deleteSong('song-westerland');
    expect(await db.personalNotes.count()).toBe(before);
  });

  it('Export enthält keine persönlichen Notizen', async () => {
    const file = await buildBandDataFile();
    expect(JSON.stringify(file)).not.toContain('Delay-Pedal');
    expect(file).not.toHaveProperty('personalNotes');
  });

  it('Notizen lösen keinen Hinweis auf offene Band-Änderungen aus', async () => {
    await savePersonalNote({ songId: 'song-major-tom', songTitle: 'Major Tom', text: 'Nur für mich' });
    expect((await getBandStatus()).hasLocalChanges).toBe(false);
  });
});

describe('Export und Import', () => {
  it('überführt PDFs und Bilder verlustfrei hin und zurück', async () => {
    const image = new Uint8Array([1, 2, 3, 250, 251, 252]).buffer;
    await db.moodboard.add({ id: 'bild', title: 'Logo', mimeType: 'image/png', data: image, createdAt: '2026-02-01T00:00:00.000Z' });
    const originalPdf = await db.pdfs.get('song-westerland');

    const text = JSON.stringify(await buildBandDataFile());
    const parsed = parseBandDataText(text);
    await applyBandData(parsed, 'Test');

    const pdf = await db.pdfs.get('song-westerland');
    expect(new Uint8Array(pdf!.data)).toEqual(new Uint8Array(originalPdf!.data));
    expect((await db.songs.get('song-westerland'))?.pdfName).toBe('Westerland-Leadsheet.pdf');
    expect(new Uint8Array((await db.moodboard.get('bild'))!.data)).toEqual(new Uint8Array(image));
  });

  it('entfernt beim Import alte Songs vollständig samt PDF', async () => {
    const incoming = cloneSeed();
    incoming.songs = incoming.songs.filter((song) => song.id !== 'song-westerland');
    await applyBandData(parseBandData(incoming), 'Test');
    expect(await db.songs.get('song-westerland')).toBeUndefined();
    expect(await db.pdfs.get('song-westerland')).toBeUndefined();
    expect((await db.setlists.toArray())[0].songIds).not.toContain('song-westerland');
  });

  it('erkennt ungespeicherte Änderungen und ältere Stände', async () => {
    expect((await assessImport(cloneSeed())).isSameVersion).toBe(true);

    await addBandName('Neue Idee');
    const assessment = await assessImport(cloneSeed());
    expect(assessment.hasLocalChanges).toBe(true);
    expect(assessment.isOlder).toBe(true);

    await markExported(await buildBandDataFile());
    expect((await getBandStatus()).hasLocalChanges).toBe(false);
  });

  it('erhält den Zeitstempel beim erneuten Export ohne Änderung', async () => {
    const first = await buildBandDataFile();
    await markExported(first);
    expect((await buildBandDataFile()).lastUpdated).toBe(first.lastUpdated);
  });
});

describe('Admin-Aktionen', () => {
  it('Löschen entfernt den Song aus Setlists und das PDF', async () => {
    await deleteSong('song-westerland');
    expect((await db.setlists.toArray())[0].songIds).not.toContain('song-westerland');
    expect(await db.pdfs.get('song-westerland')).toBeUndefined();
  });

  it('Speichern behält das PDF und kann es entfernen', async () => {
    const song = (await db.songs.get('song-westerland'))!;
    const { id, pdfName, ...input } = song;
    expect(pdfName).not.toBeNull();
    await saveSong(id, { ...input, bpm: 180 }, { kind: 'keep' });
    expect((await db.songs.get(id))?.pdfName).toBe(pdfName);
    expect(await db.pdfs.get(id)).toBeDefined();

    await saveSong(id, input, { kind: 'remove' });
    expect((await db.songs.get(id))?.pdfName).toBeNull();
    expect(await db.pdfs.get(id)).toBeUndefined();
  });
});

describe('Validierung mit deutschen Meldungen', () => {
  it('lehnt kaputtes JSON ab', () => {
    expect(() => parseBandDataText('{ kaputt')).toThrow('keine gültige JSON-Datei');
  });

  it('lehnt fremde Dateien ab', () => {
    expect(() => parseBandDataText('{"hallo":"welt"}')).toThrow('keine Band-Planner-Datei');
    expect(() => parseBandDataText('[1,2,3]')).toThrow(BandDataError);
  });

  it('lehnt Dateien neuerer App-Versionen ab', () => {
    expect(() => parseBandData({ ...cloneSeed(), schemaVersion: 99 })).toThrow('neueren App-Version');
  });

  it('benennt fehlerhafte Einträge', () => {
    const wrongDuration = cloneSeed();
    wrongDuration.songs[0].duration = '3 Minuten';
    expect(() => parseBandData(wrongDuration)).toThrow('Tage wie diese');

    const fakePdf = cloneSeed();
    fakePdf.songs[0].pdf = { name: 'x.pdf', base64: btoa('kein pdf') };
    expect(() => parseBandData(fakePdf)).toThrow('kein PDF');

    const brokenBase64 = cloneSeed();
    brokenBase64.moodboard = [{ id: 'a', title: '', mimeType: 'image/png', base64: '***', createdAt: '' }];
    expect(() => parseBandData(brokenBase64)).toThrow('beschädigt');

    const duplicate = cloneSeed();
    duplicate.songs[1].id = duplicate.songs[0].id;
    expect(() => parseBandData(duplicate)).toThrow('doppelt');
  });

  it('bereinigt Setlist-Verweise auf fehlende Songs', () => {
    const file = cloneSeed();
    file.setlists[0].songIds = ['song-major-tom', 'gibt-es-nicht', 'song-major-tom'];
    expect(parseBandData(file).setlists[0].songIds).toEqual(['song-major-tom']);
  });

  it('lässt den alten Stand bei ungültiger Datei unverändert', async () => {
    const before = await db.songs.count();
    expect(() => parseBandDataText('{"format":"band-planner"}')).toThrow();
    expect(await db.songs.count()).toBe(before);
  });
});

/** Online-Quelle eintragen, ohne dass es als lokale Änderung zählt. */
async function setSyncUrl(syncUrl: string) {
  await db.meta.put({ key: 'bandProfile', value: { ...EMPTY_BAND_PROFILE, name: 'Testband', syncUrl } });
}

describe('Band-Steckbrief und Online-Quelle', () => {
  it('reist mit Export und Import mit; ältere Dateien ohne Steckbrief lassen ihn unverändert', async () => {
    await saveBandProfile({ name: ' Die Testband ', singers: ['Anna', ' Ben ', 'Anna', ''], spotifyPlaylist: 'https://open.spotify.com/playlist/3UELhMRpwszxytPh94I7bD', syncUrl: '', publishUrl: '' });
    const exported = await buildBandDataFile();
    expect(exported.band).toEqual({ name: 'Die Testband', singers: ['Anna', 'Ben'], spotifyPlaylist: 'https://open.spotify.com/playlist/3UELhMRpwszxytPh94I7bD', syncUrl: '', publishUrl: '' });

    const parsed = parseBandDataText(JSON.stringify(exported));
    await db.meta.delete('bandProfile');
    await applyBandData(parsed, 'Test');
    expect((await getBandProfile()).name).toBe('Die Testband');

    const old = cloneSeed() as Partial<BandDataFile>;
    delete old.band;
    await applyBandData(parseBandData(old), 'Alte Datei');
    expect((await getBandProfile()).singers).toEqual(['Anna', 'Ben']);
  });

  it('weist einen kaputten Steckbrief mit deutscher Meldung ab', () => {
    expect(() => parseBandData({ ...cloneSeed(), band: { name: 'X', singers: 'Anna' } })).toThrow('„singers“ muss eine Liste sein');
  });

  it('fragt ohne eingetragene Quelle gar nicht erst im Netz nach', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect((await autoSyncFromServer()).kind).toBe('current');
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(fetchBandDataFromServer()).rejects.toThrow('keine Online-Quelle');
  });

  it('lädt von der eingetragenen Adresse', async () => {
    await setSyncUrl('https://raw.githubusercontent.com/band/repo/main/band-data.json');
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(cloneSeed())));
    vi.stubGlobal('fetch', fetchMock);
    await fetchBandDataFromServer();
    expect(fetchMock).toHaveBeenCalledWith('https://raw.githubusercontent.com/band/repo/main/band-data.json', { cache: 'no-store' });
  });
});

describe('GitHub-Sync', () => {
  beforeEach(() => setSyncUrl('./band-data.json'));

  it('meldet offline eine verständliche Fehlermeldung ohne Netzabruf', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', { onLine: false });
    await expect(fetchBandDataFromServer()).rejects.toThrow('offline');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ruft den relativen Pfad ohne Cache ab', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(cloneSeed())));
    vi.stubGlobal('fetch', fetchMock);
    await fetchBandDataFromServer();
    expect(fetchMock).toHaveBeenCalledWith('./band-data.json', { cache: 'no-store' });
  });

  it('meldet 404, Netzfehler und HTML-Antworten verständlich', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nicht da', { status: 404 })));
    await expect(fetchBandDataFromServer()).rejects.toThrow('keine band-data.json');

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(fetchBandDataFromServer()).rejects.toThrow('nicht erreichbar');

    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>')));
    await expect(fetchBandDataFromServer()).rejects.toThrow('keine gültige JSON-Datei');
  });
});

describe('Automatischer Abgleich', () => {
  beforeEach(() => setSyncUrl('./band-data.json'));
  const serveFile = (file: BandDataFile) => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(file)));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  const newerFile = () => {
    const file = cloneSeed();
    file.lastUpdated = '2099-01-01T00:00:00.000Z';
    file.songs[0].title = 'Neu vom Server';
    return file;
  };

  it('entscheidet: neuer übernehmen, gleich/älter überspringen, bei lokalen Änderungen fragen', () => {
    expect(decideAutoSync({ hasLocalChanges: false, isOlder: false, isSameVersion: false })).toBe('apply');
    expect(decideAutoSync({ hasLocalChanges: true, isOlder: false, isSameVersion: false })).toBe('ask');
    expect(decideAutoSync({ hasLocalChanges: false, isOlder: false, isSameVersion: true })).toBe('skip');
    expect(decideAutoSync({ hasLocalChanges: true, isOlder: true, isSameVersion: false })).toBe('skip');
  });

  it('übernimmt einen neueren Server-Stand automatisch und behält persönliche Notizen', async () => {
    await savePersonalNote({ songId: 'song-major-tom', songTitle: 'Major Tom', text: 'Meine Notiz' });
    const notesBefore = await db.personalNotes.toArray();
    const file = newerFile();
    serveFile(file);
    const result = await autoSyncFromServer();
    expect(result.kind).toBe('updated');
    expect((await db.songs.get(file.songs[0].id))?.title).toBe('Neu vom Server');
    expect((await getBandStatus()).bandDataUpdatedAt).toBe(file.lastUpdated);
    expect(await db.personalNotes.toArray()).toEqual(notesBefore);
  });

  it('fragt per ETag nach und lässt einen gleichen Stand unverändert', async () => {
    const fetchMock = serveFile(cloneSeed());
    expect((await autoSyncFromServer()).kind).toBe('current');
    expect(fetchMock).toHaveBeenCalledWith('./band-data.json', { cache: 'no-cache' });
  });

  it('überschreibt keine lokalen, nicht exportierten Änderungen', async () => {
    await addBandName('Lokale Idee');
    const file = newerFile();
    serveFile(file);
    const result = await autoSyncFromServer();
    expect(result.kind).toBe('conflict');
    expect((await db.songs.get(file.songs[0].id))?.title).not.toBe('Neu vom Server');
    expect((await db.bandNames.toArray()).some((name) => name.name === 'Lokale Idee')).toBe(true);
  });
});

describe('Probenkalender und Freitext', () => {
  it('exportiert und importiert Termine und Freitext verlustfrei', async () => {
    await saveRehearsal(null, { date: '2026-12-03', time: '19:30', kind: 'probe', title: '', location: 'Proberaum', note: 'Neue Songs' });
    await saveBrainstormText('Mehr Zugaben einplanen');
    expect((await getBandStatus()).hasLocalChanges).toBe(true);
    const exported = await buildBandDataFile();
    expect(exported.rehearsals).toHaveLength(1);
    expect(exported.brainstormText).toBe('Mehr Zugaben einplanen');

    const parsed = parseBandDataText(JSON.stringify({ ...exported, lastUpdated: '2099-01-01T00:00:00.000Z' }));
    await db.rehearsals.clear();
    await db.meta.put({ key: 'brainstormText', value: '' });
    await applyBandData(parsed, 'Test');
    expect((await db.rehearsals.toArray())[0]).toMatchObject({ date: '2026-12-03', time: '19:30', location: 'Proberaum' });
    expect((await db.meta.get('brainstormText'))?.value).toBe('Mehr Zugaben einplanen');
  });

  it('akzeptiert ältere Dateien ohne Termine und Freitext', () => {
    const { rehearsals: _r, brainstormText: _t, ...older } = cloneSeed();
    const parsed = parseBandData(older);
    expect(parsed.rehearsals).toEqual([]);
    expect(parsed.brainstormText).toBe('');
  });

  it('meldet ungültige Termine auf Deutsch', () => {
    const file = cloneSeed() as unknown as Record<string, unknown>;
    file.rehearsals = [{ id: 'r1', date: '2026-02-30' }];
    expect(() => parseBandData(file)).toThrow('Probentermin 1: Das Datum „2026-02-30“');
    file.rehearsals = [{ id: 'r1', date: '2026-02-03', time: '25:00' }];
    expect(() => parseBandData(file)).toThrow('Die Uhrzeit „25:00“');
  });

  it('übernimmt beim Upgrade einer bestehenden Datenbank alle Daten', async () => {
    db.close();
    await Dexie.delete('band-planner');
    const old = new Dexie('band-planner');
    old.version(1).stores({ songs: 'id, title', setlists: 'id, name', bandNames: 'id, name', moodboard: 'id, createdAt', pdfs: 'songId', personalNotes: 'id, songId, updatedAt', meta: 'key' });
    await old.open();
    await old.table('songs').add({ id: 'song-alt', title: 'Alter Song', artist: '', key: '', bpm: null, tuning: '', duration: '', structure: '', chords: '', pdfName: null });
    old.close();

    await db.open();
    expect(await db.songs.toArray()).toEqual([expect.objectContaining({ id: 'song-alt', title: 'Alter Song' })]);
    expect(await db.rehearsals.count()).toBe(0);
    expect(await db.documents.count()).toBe(0);
    expect((await buildBandDataFile()).brainstormText).toBe('');
  });
});

describe('Setlist-Status und Dokumente', () => {
  it('speichert den Status, exportiert ihn und räumt beim Entfernen auf', async () => {
    const setlist = (await db.setlists.toArray())[0];
    const [first, second] = setlist.songIds;
    await setSongStatus(setlist.id, first, 'offen');
    await setSongStatus(setlist.id, second, 'raus');
    const exported = await buildBandDataFile();
    expect(exported.setlists[0].songStatus).toEqual({ [first]: 'offen', [second]: 'raus' });

    await setSetlistSongs(setlist.id, setlist.songIds.filter((id) => id !== first));
    expect((await db.setlists.get(setlist.id))?.songStatus).toEqual({ [second]: 'raus' });
  });

  it('fügt Songs mit gewähltem Status hinzu', async () => {
    const setlist = (await db.setlists.toArray())[0];
    await saveSong(null, { title: 'Neu', artist: '', key: '', bpm: null, tuning: '', leadVocals: '', duration: '', structure: '', chords: '' }, { kind: 'keep' });
    const added = (await db.songs.toArray()).find((song) => song.title === 'Neu')!;
    await addSongToSetlist(setlist.id, added.id, 'offen');
    const after = await db.setlists.get(setlist.id);
    expect(after?.songIds.at(-1)).toBe(added.id);
    expect(after?.songStatus?.[added.id]).toBe('offen');
  });

  it('lehnt unbekannte Status-Werte mit deutscher Meldung ab und ignoriert fremde Songs', () => {
    const file = cloneSeed() as unknown as { setlists: { songIds: string[]; songStatus?: unknown }[] };
    const id = file.setlists[0].songIds[0];
    file.setlists[0].songStatus = { [id]: 'vielleicht' };
    expect(() => parseBandData(file)).toThrow('Der Status „vielleicht“ ist unbekannt');
    file.setlists[0].songStatus = { [id]: 'offen', 'gibt-es-nicht': 'fix' };
    expect(parseBandData(file).setlists[0].songStatus).toEqual({ [id]: 'offen' });
  });

  it('exportiert und importiert Dokumente samt Inhalt', async () => {
    const data = new TextEncoder().encode('Technischer Rider').buffer as ArrayBuffer;
    await addDocument({ title: 'Rider 2026', category: 'rider', fileName: 'rider.txt', mimeType: 'text/plain', data });
    const exported = await buildBandDataFile();
    expect(exported.documents).toHaveLength(1);
    expect(exported.documents[0]).toMatchObject({ title: 'Rider 2026', category: 'rider', size: data.byteLength });

    await db.documents.clear();
    await applyBandData(parseBandDataText(JSON.stringify({ ...exported, lastUpdated: '2099-01-01T00:00:00.000Z' })), 'Test');
    const [restored] = await db.documents.toArray();
    expect(new TextDecoder().decode(restored.data)).toBe('Technischer Rider');
  });

  it('akzeptiert ältere Dateien ohne Dokumente', () => {
    const { documents: _d, ...older } = cloneSeed();
    expect(parseBandData(older).documents).toEqual([]);
  });
});

describe('Termin-Art und Lead Vocals', () => {
  it('erkennt bei älteren Dateien die Art am Titel und räumt doppelte Titel auf', () => {
    const file = cloneSeed() as unknown as Record<string, unknown>;
    file.rehearsals = [
      { id: 'r1', date: '2026-12-05', title: 'Auftritt Adventmarkt' },
      { id: 'r2', date: '2026-12-01', title: 'Probe' },
      { id: 'r3', date: '2026-12-02', kind: 'konzert', title: '' },
    ];
    const parsed = parseBandData(file);
    expect(parsed.rehearsals.map((entry) => [entry.kind, entry.title])).toEqual([
      ['konzert', 'Auftritt Adventmarkt'],
      ['probe', ''],
      ['konzert', ''],
    ]);
    file.rehearsals = [{ id: 'r1', date: '2026-12-05', kind: 'party' }];
    expect(() => parseBandData(file)).toThrow('Die Art „party“ ist unbekannt');
  });

  it('übernimmt Lead Vocals in Export und Import', async () => {
    const [song] = await db.songs.toArray();
    await db.songs.update(song.id, { leadVocals: 'Marc' });
    const exported = await buildBandDataFile();
    expect(exported.songs.find((entry) => entry.id === song.id)?.leadVocals).toBe('Marc');
    const { leadVocals: _l, ...older } = exported.songs[0];
    const parsed = parseBandData({ ...exported, songs: [older] , setlists: [] });
    expect(parsed.songs[0].leadVocals).toBe('');
  });

  it('ergänzt beim Upgrade auf Version 4 Termin-Art und Lead Vocals', async () => {
    db.close();
    await Dexie.delete('band-planner');
    const old = new Dexie('band-planner');
    old.version(3).stores({ songs: 'id, title', setlists: 'id, name', bandNames: 'id, name', moodboard: 'id, createdAt', pdfs: 'songId', personalNotes: 'id, songId, updatedAt', meta: 'key', rehearsals: 'id, date', documents: 'id, createdAt' });
    await old.open();
    await old.table('rehearsals').bulkAdd([
      { id: 'a', date: '2026-12-05', time: '', title: 'Konzert', location: '', note: '' },
      { id: 'b', date: '2026-12-01', time: '', title: 'Generalprobe', location: '', note: '' },
    ]);
    await old.table('songs').add({ id: 's', title: 'Alt', artist: '', key: '', bpm: null, tuning: 'Drop D', duration: '', structure: '', chords: '', pdfName: null });
    old.close();

    await db.open();
    const rehearsals = await db.rehearsals.orderBy('date').toArray();
    expect(rehearsals.map((entry) => [entry.kind, entry.title])).toEqual([
      ['probe', 'Generalprobe'],
      ['konzert', ''],
    ]);
    expect((await db.songs.get('s'))?.leadVocals).toBe('');
    expect((await db.songs.get('s'))?.drumSheetName).toBeNull();
    expect((await db.songs.get('s'))?.bassSheetName).toBeNull();
  });
});

describe('Drum Sheets', () => {
  const pdfBytes = () => Uint8Array.from(Buffer.from(cloneSeed().songs.find((song) => song.pdf)!.pdf!.base64, 'base64')).buffer as ArrayBuffer;

  it('speichert, exportiert und importiert ein Drum Sheet neben dem Leadsheet', async () => {
    const [song] = await db.songs.toArray();
    const { id, pdfName: _p, drumSheetName: _d, ...input } = song;
    await saveSong(id, input, { kind: 'keep' }, { kind: 'replace', name: 'drums.pdf', data: pdfBytes() });
    expect((await db.songs.get(id))?.drumSheetName).toBe('drums.pdf');
    expect(await db.drumSheets.count()).toBe(1);

    const exported = await buildBandDataFile();
    expect(exported.songs.find((entry) => entry.id === id)?.drumSheet?.name).toBe('drums.pdf');

    await db.drumSheets.clear();
    await applyBandData(parseBandDataText(JSON.stringify({ ...exported, lastUpdated: '2099-01-01T00:00:00.000Z' })), 'Test');
    expect((await db.drumSheets.get(id))?.name).toBe('drums.pdf');
    expect((await db.songs.get(id))?.drumSheetName).toBe('drums.pdf');
  });

  it('entfernt das Drum Sheet, ohne das Leadsheet anzufassen, und räumt beim Löschen auf', async () => {
    const song = (await db.songs.toArray()).find((entry) => entry.pdfName)!;
    const { id, pdfName: _p, drumSheetName: _d, ...input } = song;
    await saveSong(id, input, { kind: 'keep' }, { kind: 'replace', name: 'drums.pdf', data: pdfBytes() });
    await saveSong(id, input, { kind: 'keep' }, { kind: 'remove' });
    expect((await db.songs.get(id))?.drumSheetName).toBeNull();
    expect((await db.songs.get(id))?.pdfName).toBe(song.pdfName);
    await saveSong(id, input, { kind: 'keep' }, { kind: 'replace', name: 'drums.pdf', data: pdfBytes() });
    await deleteSong(id);
    expect(await db.drumSheets.get(id)).toBeUndefined();
  });

  it('lehnt ein Drum Sheet ab, das kein PDF ist, und akzeptiert ältere Dateien ohne Drum Sheets', () => {
    const file = cloneSeed() as unknown as { songs: Record<string, unknown>[] };
    file.songs[0].drumSheet = { name: 'x.pdf', base64: Buffer.from('kein pdf').toString('base64') };
    expect(() => parseBandData(file)).toThrow('Das eingebettete Drum Sheet ist kein PDF');
    delete file.songs[0].drumSheet;
    expect(parseBandData(file).songs[0].drumSheet).toBeNull();
  });
});

describe('Bass Sheets', () => {
  const pdfBytes = () => Uint8Array.from(Buffer.from(cloneSeed().songs.find((song) => song.pdf)!.pdf!.base64, 'base64')).buffer as ArrayBuffer;

  it('speichert ein Bass Sheet neben Leadsheet und Drum Sheet und exportiert es', async () => {
    const [song] = await db.songs.toArray();
    const { id, pdfName: _p, drumSheetName: _d, bassSheetName: _b, ...input } = song;
    await saveSong(id, input, { kind: 'keep' }, { kind: 'keep' }, { kind: 'replace', name: 'bass.pdf', data: pdfBytes() });
    expect((await db.songs.get(id))?.bassSheetName).toBe('bass.pdf');
    const exported = await buildBandDataFile();
    expect(exported.songs.find((entry) => entry.id === id)?.bassSheet?.name).toBe('bass.pdf');
    await db.bassSheets.clear();
    await applyBandData(parseBandDataText(JSON.stringify({ ...exported, lastUpdated: '2099-01-01T00:00:00.000Z' })), 'Test');
    expect((await db.bassSheets.get(id))?.name).toBe('bass.pdf');
    await deleteSong(id);
    expect(await db.bassSheets.get(id)).toBeUndefined();
  });

  it('akzeptiert ältere Dateien ohne Bass Sheets', () => {
    const file = cloneSeed() as unknown as { songs: Record<string, unknown>[] };
    delete file.songs[0].bassSheet;
    expect(parseBandData(file).songs[0].bassSheet).toBeNull();
  });
});

describe('Schnell anlegen', () => {
  const pdfBytes = () => new TextEncoder().encode('%PDF-1.4\n%%EOF').buffer as ArrayBuffer;

  it('legt eine Songliste an und trägt sie direkt in die Setlist ein', async () => {
    const [setlist] = await db.setlists.toArray();
    const ids = await addSongs([{ title: 'Jolene', artist: 'Dolly Parton' }, { title: 'Africa', artist: 'Toto' }], setlist.id, 'offen');
    const updated = await db.setlists.get(setlist.id);
    expect(updated?.songIds.slice(-2)).toEqual(ids);
    expect(updated?.songStatus?.[ids[0]]).toBe('offen');
    expect((await db.songs.get(ids[1]))?.artist).toBe('Toto');
  });

  it('ordnet Sheets bestehenden Songs zu und legt fehlende Songs an', async () => {
    const [song] = await db.songs.toArray();
    const result = await attachSheets('bass', [
      { songId: song.id, newTitle: '', name: 'bass.pdf', data: pdfBytes() },
      { songId: null, newTitle: 'Neuer Song', name: 'neu.pdf', data: pdfBytes() },
    ]);
    expect(result).toEqual({ created: 1, attached: 2 });
    expect((await db.songs.get(song.id))?.bassSheetName).toBe('bass.pdf');
    const created = (await db.songs.toArray()).find((entry) => entry.title === 'Neuer Song');
    expect(created?.bassSheetName).toBe('neu.pdf');
    expect(await db.bassSheets.get(created!.id)).toBeTruthy();
    expect((await getBandStatus()).hasLocalChanges).toBe(true);
  });

  it('erstellt eine Setlist gleich mit allen Songs und fügt weitere ohne Dubletten hinzu', async () => {
    const songs = await db.songs.toArray();
    const id = await createSetlistWithSongs('Sommerfest', [songs[0].id]);
    await addSongsToSetlist(id, songs.map((song) => song.id), 'offen');
    const setlist = await db.setlists.get(id);
    expect(setlist?.songIds).toEqual(songs.map((song) => song.id));
    expect(setlist?.songStatus?.[songs[0].id]).toBe('fix');
    expect(setlist?.songStatus?.[songs[1].id]).toBe('offen');
  });
});
