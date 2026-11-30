import { useLiveQuery } from 'dexie-react-hooks';
import { EMPTY_BAND_PROFILE, getBandProfile, type BandProfile } from '../db/schema';

/** Steckbrief der Band; solange er lädt, gilt der leere Steckbrief. */
export function useBandProfile(): BandProfile {
  return useLiveQuery(getBandProfile, []) ?? EMPTY_BAND_PROFILE;
}

/** „Band Planner – Name“ bzw. nur „Band Planner“, solange kein Name eingetragen ist. */
export function appTitle(profile: BandProfile): string {
  return profile.name ? `Band Planner – ${profile.name}` : 'Band Planner';
}

/**
 * Holt die Playlist-ID aus einem Spotify-Link (open.spotify.com/playlist/<ID>?si=…),
 * einer URI (spotify:playlist:<ID>) oder einer reinen ID. Unbekanntes ergibt null.
 */
export function spotifyPlaylistId(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  const match = value.match(/playlist[/:]([A-Za-z0-9]{10,40})/);
  if (match) return match[1];
  return /^[A-Za-z0-9]{10,40}$/.test(value) ? value : null;
}

/** Trennt eine Eingabe wie „Anna, Ben; Chris“ oder zeilenweise in einzelne Namen. */
export function splitNames(input: string): string[] {
  return [...new Set(input.split(/[,;\n]/).map((entry) => entry.trim()).filter(Boolean))];
}
