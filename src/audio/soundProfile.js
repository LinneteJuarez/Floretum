import profiles from '../data/soundProfiles.json';

// Perfiles generados con `node scripts/build-sound-profile.mjs`.
export function getSoundProfile(id) {
  return profiles[id] ?? null;
}
