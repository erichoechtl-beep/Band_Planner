import { ArrowLeft, ArrowRight, FileUp, Loader2, Music, Sparkles, Users, type LucideIcon } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { useAdmin } from '../context/AdminContext';
import { applyBandData, describeError, loadExampleData, parseBandDataText, saveBandProfile } from '../db/schema';
import { splitNames, spotifyPlaylistId } from '../lib/bandProfile';
import { LogoMark } from './Logo';
import { Button } from './ui';

type Step = 'choose' | 'setup';

function Choice({ icon: Icon, title, description, onClick, busy = false, primary = false }: { icon: LucideIcon; title: string; description: string; onClick: () => void; busy?: boolean; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={`group flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition-colors sm:p-5 ${
        primary ? 'border-brand bg-brand/[0.12] hover:bg-brand/[0.18]' : 'border-stage-line bg-stage-surface hover:border-stage-strong hover:bg-stage-raised'
      }`}
    >
      <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${primary ? 'bg-brand text-on-fill' : 'bg-stage-raised text-brand'}`}>
        {busy ? <Loader2 className="h-6 w-6 animate-spin" aria-hidden /> : <Icon className="h-6 w-6" aria-hidden />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-semibold">{title}</span>
        <span className="block text-[15px] text-stage-muted">{description}</span>
      </span>
      <ArrowRight className="h-5 w-5 shrink-0 text-stage-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
    </button>
  );
}

/**
 * Erster Start mit leerer Datenbank: neue Band einrichten, eine erhaltene Band-Datei öffnen
 * oder die Beispiel-Band ansehen. Danach erscheint die normale App.
 */
export function Onboarding() {
  const { setMode } = useAdmin();
  const [step, setStep] = useState<Step>('choose');
  const [name, setName] = useState('');
  const [singers, setSingers] = useState('');
  const [spotify, setSpotify] = useState('');
  const [withExamples, setWithExamples] = useState(false);
  const [busy, setBusy] = useState<'file' | 'demo' | 'setup' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const finish = () => {
    window.location.hash = '#/start';
    window.scrollTo(0, 0);
  };

  const openFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy('file');
    setError(null);
    try {
      const data = parseBandDataText(await file.text());
      await applyBandData(data, `Datei: ${file.name}`);
      // Mitglieder starten im Bühnen-Modus: nichts lässt sich versehentlich ändern.
      setMode('stage');
      finish();
    } catch (problem) {
      setError(describeError(problem));
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const tryDemo = async () => {
    setBusy('demo');
    setError(null);
    try {
      await loadExampleData();
      await saveBandProfile({ name: 'Beispiel-Band', singers: ['Anna', 'Ben'], spotifyPlaylist: '', syncUrl: '', publishUrl: '' });
      setMode('admin');
      finish();
    } catch (problem) {
      setError(describeError(problem));
      setBusy(null);
    }
  };

  const setup = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return setError('Bitte gib den Namen deiner Band ein.');
    if (spotify.trim() && !spotifyPlaylistId(spotify)) return setError('Der Spotify-Link sieht nicht nach einer Playlist aus – du kannst ihn auch später eintragen.');
    setBusy('setup');
    setError(null);
    try {
      if (withExamples) await loadExampleData();
      await saveBandProfile({ name, singers: splitNames(singers), spotifyPlaylist: spotify, syncUrl: '', publishUrl: '' });
      // Wer die Band einrichtet, pflegt die Daten: gleich im Bearbeitungsmodus starten.
      setMode('admin');
      finish();
    } catch (problem) {
      setError(describeError(problem));
      setBusy(null);
    }
  };

  return (
    <div className="theme-dark min-h-screen bg-stage-bg text-stage-text">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(90%_60%_at_100%_0%,rgb(37_99_235/0.45),transparent_60%),radial-gradient(70%_60%_at_0%_100%,rgb(14_165_233/0.16),transparent_60%)]" aria-hidden />
      <main className="relative mx-auto flex min-h-screen max-w-xl flex-col px-5 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-[calc(2.5rem+env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <LogoMark className="h-11 w-11" />
          <p className="text-lg font-semibold tracking-tight">Band Planner</p>
        </div>

        {step === 'choose' ? (
          <>
            <h1 className="mt-10 text-[34px] font-bold leading-[1.08] tracking-[-0.03em] sm:text-5xl">
              Songs, Leadsheets und Setlists – für die ganze Band<span className="text-brand">.</span>
            </h1>
            <p className="mt-4 text-lg text-stage-muted">Funktioniert auch offline im Proberaum und auf der Bühne. Wie möchtest du starten?</p>

            <div className="mt-8 flex flex-col gap-3">
              <Choice icon={Users} primary title="Neue Band einrichten" description="Du legst Songs, Leadsheets und Setlists an und teilst sie mit deiner Band." onClick={() => setStep('setup')} />
              <Choice
                icon={FileUp}
                busy={busy === 'file'}
                title="Band-Datei öffnen"
                description="Du hast eine band-data.json von deiner Band bekommen (z. B. per WhatsApp)."
                onClick={() => fileInput.current?.click()}
              />
              <Choice icon={Sparkles} busy={busy === 'demo'} title="Erst mal ausprobieren" description="Mit einer Beispiel-Band, drei Songs und einer Setlist." onClick={tryDemo} />
            </div>
            <input ref={fileInput} type="file" accept="application/json,.json" className="sr-only" aria-label="Band-Datei auswählen" onChange={(event) => openFile(event.target.files?.[0])} />
          </>
        ) : (
          <form onSubmit={setup} noValidate className="mt-8 flex flex-1 flex-col">
            <button type="button" onClick={() => setStep('choose')} className="-ml-2 flex min-h-touch items-center gap-2 self-start rounded-lg px-2 text-sm font-medium text-stage-muted hover:text-stage-text">
              <ArrowLeft className="h-4 w-4" aria-hidden /> Zurück
            </button>
            <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">Deine Band</h1>
            <p className="mt-2 text-stage-muted">Nur der Name ist Pflicht – alles andere kannst du jederzeit unter „Band & Sync“ ändern.</p>

            <div className="mt-6 flex flex-col gap-5">
              <div>
                <label className="field-label" htmlFor="onboarding-name">
                  Bandname *
                </label>
                <input id="onboarding-name" className="field text-lg" value={name} onChange={(event) => setName(event.target.value)} placeholder="z. B. Die Proberaum-Helden" autoComplete="off" autoFocus />
              </div>
              <div>
                <label className="field-label" htmlFor="onboarding-singers">
                  Wer singt? (optional)
                </label>
                <input id="onboarding-singers" className="field" value={singers} onChange={(event) => setSingers(event.target.value)} placeholder="z. B. Anna, Ben" autoComplete="off" />
                <p className="mt-1.5 text-xs text-stage-subtle">Mit Komma trennen – so wählst du bei jedem Song die Lead Vocals mit einem Tipp aus.</p>
              </div>
              <div>
                <label className="field-label" htmlFor="onboarding-spotify">
                  Spotify-Playlist der Band (optional)
                </label>
                <input id="onboarding-spotify" className="field" value={spotify} onChange={(event) => setSpotify(event.target.value)} placeholder="https://open.spotify.com/playlist/…" autoComplete="off" inputMode="url" />
              </div>
              <label className="flex min-h-touch cursor-pointer items-center gap-3 rounded-xl border border-stage-line bg-stage-surface px-4 py-3 text-[15px]">
                <input type="checkbox" className="h-5 w-5 accent-[rgb(var(--c-brand))]" checked={withExamples} onChange={(event) => setWithExamples(event.target.checked)} />
                <span>
                  <span className="block font-medium">Mit drei Beispiel-Songs starten</span>
                  <span className="block text-sm text-stage-muted">Zum Kennenlernen – lassen sich jederzeit löschen.</span>
                </span>
              </label>
            </div>

            <div className="mt-auto pt-8">
              <Button type="submit" variant="primary" icon={busy === 'setup' ? Loader2 : Music} disabled={busy !== null} className="w-full text-lg">
                Los geht&apos;s
              </Button>
            </div>
          </form>
        )}

        {error && (
          <p role="alert" className="mt-5 rounded-xl border border-danger/50 bg-danger/10 px-4 py-3 text-[15px]">
            {error}
          </p>
        )}
      </main>
    </div>
  );
}

/** Kurzer Ladebildschirm, solange beim ersten Start noch nach Band-Daten gesucht wird. */
export function StartupSplash() {
  return (
    <div className="theme-dark flex min-h-screen flex-col items-center justify-center gap-4 bg-stage-bg text-stage-text" role="status">
      <LogoMark className="h-14 w-14" />
      <p className="flex items-center gap-2 text-stage-muted">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Band-Daten werden gesucht …
      </p>
    </div>
  );
}
