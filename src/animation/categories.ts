import { AnimationClipSpec } from './rigSpec';

export type CategoryFilterId =
  | 'forms'
  | 'jumpshot'
  | 'standing'
  | 'dribble'
  | 'dunk'
  | 'layup'
  | 'block'
  | 'steal'
  | 'all';

export interface ClipCategoryDefinition {
  id: CategoryFilterId;
  label: string;
  shortLabel: string;
  fileSlug: string;
  description: string;
  filter: (clip: AnimationClipSpec) => boolean;
}

export const CLIP_CATEGORIES: ClipCategoryDefinition[] = [
  {
    id: 'forms',
    label: 'Shooting Forms',
    shortLabel: 'Forms',
    fileSlug: 'ShootingForms',
    description: '10 signature NBA shooting mechanics (Curry, Kobe, LeBron, KD, Jokic, Marion & more)',
    filter: (c) => c.id.startsWith('form_'),
  },
  {
    id: 'jumpshot',
    label: 'Jump Shots',
    shortLabel: 'Jump Shots',
    fileSlug: 'JumpShots',
    description: '5 game-speed jump shots (Step-Back, Fadeaway, Catch & Shoot, Pull-Up, Turnaround)',
    filter: (c) => c.category === 'jumpshot' && !c.id.startsWith('form_'),
  },
  {
    id: 'standing',
    label: 'Standing Finishes',
    shortLabel: 'Standing',
    fileSlug: 'StandingFinishes',
    description: '10 catch-and-finish paint moves (5 Standing Dunks + 5 Standing Layups)',
    filter: (c) => c.id.startsWith('standing_'),
  },
  {
    id: 'dribble',
    label: 'Dribbling',
    shortLabel: 'Dribble',
    fileSlug: 'Dribbling',
    description: '5 ankle-breaker handle combos (AI Crossover, Shamgod, In-and-Out, Behind-the-Back, Hesi)',
    filter: (c) => c.category === 'dribble',
  },
  {
    id: 'dunk',
    label: 'Dunks',
    shortLabel: 'Dunks',
    fileSlug: 'Dunks',
    description: '10 rim-rattling finishes (5 Traffic Driving Dunks + 5 Standing Dunks)',
    filter: (c) => c.category === 'dunk',
  },
  {
    id: 'layup',
    label: 'Layups',
    shortLabel: 'Layups',
    fileSlug: 'Layups',
    description: '10 acrobatic glass finishes (5 Driving Layups + 5 Standing Layups)',
    filter: (c) => c.category === 'layup',
  },
  {
    id: 'block',
    label: 'Blocks',
    shortLabel: 'Blocks',
    fileSlug: 'Blocks',
    description: '5 rim-protection swats (Chase-Down, Weak-Side, Vertical, Pin, Closeout)',
    filter: (c) => c.category === 'block',
  },
  {
    id: 'steal',
    label: 'Steals',
    shortLabel: 'Steals',
    fileSlug: 'Steals',
    description: '5 perimeter & post takeaways (Passing Lane, Rip-Through, Poke-Check, Dig, Jump Pass)',
    filter: (c) => c.category === 'steal',
  },
  {
    id: 'all',
    label: 'All Clips',
    shortLabel: 'All',
    fileSlug: 'AllClips',
    description: 'Complete 50-clip NBA animation library across every offense & defense category',
    filter: () => true,
  },
];

export function getCategoryById(id: CategoryFilterId): ClipCategoryDefinition {
  return CLIP_CATEGORIES.find((cat) => cat.id === id) ?? CLIP_CATEGORIES[CLIP_CATEGORIES.length - 1];
}

export function getClipsForCategory(
  allClips: AnimationClipSpec[],
  categoryId: CategoryFilterId,
): AnimationClipSpec[] {
  const def = getCategoryById(categoryId);
  return allClips.filter(def.filter);
}
