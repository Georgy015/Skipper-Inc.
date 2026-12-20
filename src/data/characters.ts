/** Crew and passengers. Add a new character here (and its GLB under public/models) to use it in missions. */
export interface CharacterSpec {
  id: string;
  name: string;
  model: string; // GLB path under public/
}

export const CHARACTERS: Record<string, CharacterSpec> = {
  luka: { id: 'luka', name: 'Luka', model: 'models/luka.glb' },
  ivan: { id: 'ivan', name: 'Ivan', model: 'models/ivan.glb' },
  mia: { id: 'mia', name: 'Mia', model: 'models/mia.glb' },
  nico: { id: 'nico', name: 'Nico', model: 'models/nico.glb' },
  tara: { id: 'tara', name: 'Tara', model: 'models/tara.glb' },
  marin: { id: 'marin', name: 'Marin', model: 'models/marin.glb' },
  branko: { id: 'branko', name: 'Branko', model: 'models/branko.glb' },
};
