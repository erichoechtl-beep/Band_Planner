import { Check, Headphones, Link2, MicVocal, Pencil, Users, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAdmin } from '../context/AdminContext';
import { useFeedback } from '../context/FeedbackContext';
import { DEFAULT_SYNC_URL, describeError, saveBandProfile, type BandProfile } from '../db/schema';
import { splitNames, spotifyPlaylistId, useBandProfile } from '../lib/bandProfile';
import { Button } from './ui';

interface FormState {
  name: string;
  singers: string;
  spotifyPlaylist: string;
  syncUrl: string;
  publishUrl: string;
}

const toForm = (profile: BandProfile): FormState => ({
  name: profile.name,
  singers: profile.singers.join(', '),
  spotifyPlaylist: profile.spotifyPlaylist,
  syncUrl: profile.syncUrl,
  publishUrl: profile.publishUrl,
});

const isWebAddress = (value: string) => /^https?:\/\/\S+$/i.test(value) || /^\.{0,2}\/\S+$/.test(value);

/** Steckbrief der Band: Name, Sänger:innen, Playlist und optional der Online-Abgleich. */
export function BandSettings() {
  const { isAdmin } = useAdmin();
  const { toast } = useFeedback();
  const profile = useBandProfile();
  const [form, setForm] = useState<FormState | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [saving, setSaving] = useState(false);

  const update = (field: keyof FormState) => (event: { target: { value: string } }) => {
    setForm((current) => current && { ...current, [field]: event.target.value });
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form) return;
    const next: typeof errors = {};
    if (!form.name.trim()) next.name = 'Bitte gib den Namen der Band ein.';
    if (form.spotifyPlaylist.trim() && !spotifyPlaylistId(form.spotifyPlaylist)) next.spotifyPlaylist = 'Das sieht nicht nach einem Spotify-Playlist-Link aus.';
    if (form.syncUrl.trim() && !isWebAddress(form.syncUrl.trim())) next.syncUrl = 'Bitte eine Adresse mit https:// eingeben.';
    if (form.publishUrl.trim() && !/^https?:\/\/\S+$/i.test(form.publishUrl.trim())) next.publishUrl = 'Bitte eine Adresse mit https:// eingeben.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    try {
      await saveBandProfile({
        name: form.name,
        singers: splitNames(form.singers),
        spotifyPlaylist: form.spotifyPlaylist,
        syncUrl: form.syncUrl,
        publishUrl: form.publishUrl,
      });
      toast('Band-Steckbrief gespeichert. Exportiere den Band-Stand, damit alle ihn bekommen.');
      setForm(null);
    } catch (error) {
      toast(describeError(error), 'error');
    } finally {
      setSaving(false);
    }
  };

  const fieldError = (field: keyof FormState) =>
    errors[field] && (
      <p className="mt-1.5 text-sm font-medium text-danger" role="alert">
        {errors[field]}
      </p>
    );

  if (form) {
    return (
      <form onSubmit={submit} noValidate className="card mb-4 flex flex-col gap-4 p-4 sm:p-5" aria-label="Band-Steckbrief bearbeiten">
        <h3 className="font-semibold">Band-Steckbrief bearbeiten</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="field-label" htmlFor="band-name">
              Bandname *
            </label>
            <input id="band-name" className="field" value={form.name} onChange={update('name')} placeholder="z. B. Die Proberaum-Helden" autoComplete="off" />
            {fieldError('name')}
          </div>
          <div>
            <label className="field-label" htmlFor="band-singers">
              Sänger:innen
            </label>
            <input id="band-singers" className="field" value={form.singers} onChange={update('singers')} placeholder="z. B. Anna, Ben, Chris" autoComplete="off" />
            <p className="mt-1.5 text-xs text-stage-subtle">Mit Komma trennen – erscheint als Auswahl bei „Lead Vocals“.</p>
          </div>
        </div>
        <div>
          <label className="field-label" htmlFor="band-spotify">
            Spotify-Playlist (optional)
          </label>
          <input id="band-spotify" className="field" value={form.spotifyPlaylist} onChange={update('spotifyPlaylist')} placeholder="https://open.spotify.com/playlist/…" autoComplete="off" inputMode="url" />
          <p className="mt-1.5 text-xs text-stage-subtle">In Spotify: Playlist → Teilen → Link kopieren. Der Player erscheint dann auf der Startseite.</p>
          {fieldError('spotifyPlaylist')}
        </div>
        <details className="rounded-xl border border-stage-line px-4 py-3" open={Boolean(form.syncUrl || form.publishUrl)}>
          <summary className="cursor-pointer font-medium">Automatischer Abgleich über eine Web-Adresse (optional)</summary>
          <p className="mt-2 text-sm text-stage-muted">
            Ohne Eintrag teilst du den Band-Stand einfach als Datei (z. B. per WhatsApp). Liegt die Datei online – etwa in einem GitHub-Repository –, holt sich jedes Gerät neue Stände
            automatisch.
          </p>
          <div className="mt-3 grid gap-4">
            <div>
              <label className="field-label" htmlFor="band-sync">
                Adresse der band-data.json (zum Laden)
              </label>
              <input id="band-sync" className="field" value={form.syncUrl} onChange={update('syncUrl')} placeholder={DEFAULT_SYNC_URL || 'https://raw.githubusercontent.com/…/band-data.json'} autoComplete="off" inputMode="url" />
              {fieldError('syncUrl')}
            </div>
            <div>
              <label className="field-label" htmlFor="band-publish">
                Seite zum Hochladen (für den Admin)
              </label>
              <input id="band-publish" className="field" value={form.publishUrl} onChange={update('publishUrl')} placeholder="https://github.com/…/upload/main" autoComplete="off" inputMode="url" />
              {fieldError('publishUrl')}
            </div>
          </div>
        </details>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" icon={X} onClick={() => setForm(null)}>
            Abbrechen
          </Button>
          <Button type="submit" variant="primary" icon={Check} disabled={saving}>
            Speichern
          </Button>
        </div>
      </form>
    );
  }

  return (
    <section aria-label="Band-Steckbrief" className="card mb-4 flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
      <div className="flex min-w-0 flex-1 items-start gap-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
          <Users className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="eyebrow">Band</p>
          <h3 className="truncate text-lg font-semibold">{profile.name || 'Noch kein Name'}</h3>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-stage-muted">
            <span className="flex items-center gap-1.5">
              <MicVocal className="h-3.5 w-3.5" aria-hidden />
              {profile.singers.length > 0 ? profile.singers.join(', ') : 'Keine Sänger:innen eingetragen'}
            </span>
            {profile.spotifyPlaylist && (
              <span className="flex items-center gap-1.5">
                <Headphones className="h-3.5 w-3.5" aria-hidden /> Spotify-Playlist
              </span>
            )}
            {(profile.syncUrl || DEFAULT_SYNC_URL) && (
              <span className="flex items-center gap-1.5">
                <Link2 className="h-3.5 w-3.5" aria-hidden /> Automatischer Abgleich aktiv
              </span>
            )}
          </p>
        </div>
      </div>
      {isAdmin && (
        <Button icon={Pencil} onClick={() => setForm(toForm(profile))} className="sm:w-56">
          Steckbrief bearbeiten
        </Button>
      )}
    </section>
  );
}
