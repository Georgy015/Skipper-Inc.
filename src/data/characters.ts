/** Crew and passengers. Add a new character here (and its GLB under public/models) to use it in missions. */
export interface CharacterSpec {
  id: string;
  name: string;
  model: string; // GLB path under public/
}

export const CHARACTERS: Record<string, CharacterSpec> = {
  luka: { id: 'luka', name: 'Luka', model: 'models/luka.glb' },
  ivan: { id: 'ivan', name: 'Ivan', model: 'models/ivan.glb' },
  branko: { id: 'branko', name: 'Branko', model: 'models/branko.glb' },
};
