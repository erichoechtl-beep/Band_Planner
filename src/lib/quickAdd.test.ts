import { describe, expect, it } from 'vitest';
import { matchSong, parseSongLines, titleFromFileName } from './quickAdd';

describe('parseSongLines', () => {
  it('erkennt gängige Trennzeichen und ignoriert Leerzeilen', () => {
    expect(parseSongLines('Hit the Road Jack – Ray Charles\n\n1. Jolene - Dolly Parton\n• Africa;Toto\nWonderwall\tOasis\nNur Titel')).toEqual([
      { title: 'Hit the Road Jack', artist: 'Ray Charles' },
      { title: 'Jolene', artist: 'Dolly Parton' },
      { title: 'Africa', artist: 'Toto' },
      { title: 'Wonderwall', artist: 'Oasis' },
      { title: 'Nur Titel', artist: '' },
    ]);
  });

  it('lässt Bindestriche im Titel stehen', () => {
    expect(parseSongLines('Ob-La-Di, Ob-La-Da')).toEqual([{ title: 'Ob-La-Di, Ob-La-Da', artist: '' }]);
  });
});

describe('titleFromFileName', () => {
  it('entfernt Endung, Unterstriche und Sheet-Wörter', () => {
    expect(titleFromFileName('Aint_No_Sunshine-Leadsheet.pdf')).toBe('Aint No Sunshine');
    expect(titleFromFileName('Jolene - Bass Tab.pdf')).toBe('Jolene');
    expect(titleFromFileName('Westerland (Drums).jpg')).toBe('Westerland');
  });
});

describe('matchSong', () => {
  const songs = [
    { id: 'a', title: "Ain't No Sunshine" },
    { id: 'b', title: 'Jolene' },
    { id: 'c', title: 'Jolene (Live)' },
    { id: 'd', title: 'Über den Wolken' },
  ];

  it('findet den Song trotz Apostroph, Umlaut und Zusatzwörtern', () => {
    expect(matchSong('aint_no_sunshine_leadsheet.pdf', songs)?.id).toBe('a');
    expect(matchSong('Ueber den Wolken Bass.pdf', songs)?.id).toBe('d');
  });

  it('bevorzugt den längsten passenden Titel', () => {
    expect(matchSong('Jolene (Live) Leadsheet.pdf', songs)?.id).toBe('c');
    expect(matchSong('Jolene.pdf', songs)?.id).toBe('b');
  });

  it('liefert null ohne Treffer', () => {
    expect(matchSong('Africa.pdf', songs)).toBeNull();
  });
});
