/**
 * Disability categories offered during onboarding (aligned with the RPwD Act 2016
 * groupings) and the app features each one needs.
 */
import type { DisabilityType } from '../types/database';

export type FeatureKey = 'vision' | 'hearing' | 'bridge';

export interface DisabilityOption {
  id: DisabilityType;
  label: string;
  description: string;
  features: FeatureKey[];
}

export const DISABILITY_OPTIONS: DisabilityOption[] = [
  {
    id: 'visual',
    label: 'Blind / Low vision',
    description: 'Reading text aloud, describing surroundings, walking guidance',
    features: ['vision'],
  },
  {
    id: 'hearing',
    label: 'Deaf / Hard of hearing',
    description: 'Live captions, sound alerts, sign language bridge',
    features: ['hearing', 'bridge'],
  },
  {
    id: 'speech',
    label: 'Speech / Non-verbal',
    description: 'Type or sign to speak, quick phrases, sign language bridge',
    features: ['bridge'],
  },
  {
    id: 'deafblind',
    label: 'Deafblind',
    description: 'Combined vision, hearing and communication support',
    features: ['vision', 'hearing', 'bridge'],
  },
  // Future Scope (RPwD Act): Locomotor & Intellectual profiles
  // {
  // id: 'locomotor',
  // label: 'Locomotor / Physical',
  // description: 'Accessible voice, text reading and sign communication tools',
  // features: ['vision', 'bridge'],
  // },
  // {
  // id: 'cognitive',
  // label: 'Intellectual / Learning',
  // description: 'Text read aloud, simple phrases and communication help',
  // features: ['vision', 'bridge'],
  // },
];

/** Features shown for a set of disabilities. */
export function featuresFor(disabilities: readonly string[] | null | undefined): Set<FeatureKey> {
  const set = new Set<FeatureKey>();
  for (const id of disabilities || []) {
    DISABILITY_OPTIONS.find((d) => d.id === id)?.features.forEach((f) => set.add(f));
  }
  return set;
}

export function disabilityLabels(disabilities: readonly string[] | null | undefined): string {
  return (disabilities || [])
    .map((id) => DISABILITY_OPTIONS.find((d) => d.id === id)?.label)
    .filter(Boolean)
    .join(', ');
}

export const TERMS_VERSION = 'accessone-pwd-terms-v2-2026-12';
