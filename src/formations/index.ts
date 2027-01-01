import type { Design } from '../swarm/swarm.ts';
import type { Formation } from './formation.ts';
import { coupe, globe, helix, saturn, stealthJet } from './shapes.ts';
import { banner } from './text.ts';

export const FORMATIONS = [
  { id: 'jet', name: 'Stealth jet', build: stealthJet },
  { id: 'saturn', name: 'Saturn', build: saturn },
  { id: 'dna', name: 'DNA', build: helix },
  { id: 'coupe', name: 'GT coupe', build: coupe },
  { id: 'globe', name: 'Earth', build: globe },
  { id: 'text', name: 'Text', build: null },
] as const;

export type FormationId = (typeof FORMATIONS)[number]['id'];

const made = new Map<string, Formation>();

export function design(id: FormationId, text: string): Design {
  const build = FORMATIONS.find((f) => f.id === id)!.build;
  if (!build) return (n) => banner(text, n);
  return (n) => {
    const key = `${id} ${n}`;
    let f = made.get(key);
    if (!f) made.set(key, (f = build(n)));
    return f;
  };
}
