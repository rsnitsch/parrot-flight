import { describe, expect, it } from 'vitest';
import {
  BIRD_SPECIES_LIST,
  COCKATOO_CONFIG,
  DEFAULT_BIRD_SPECIES_ID,
  HYACINTH_MACAW_CONFIG,
  SCARLET_MACAW_CONFIG,
  SPIX_MACAW_CONFIG,
  TOUCAN_CONFIG,
  getBirdSpeciesConfig,
} from '../birds/BirdSpecies.ts';
import { createFlightConfig } from '../../flightPhysics/FlightConfig.ts';

describe('BirdSpecies registry (Milestone 4 + Delta 001)', () => {
  it('sets Hyacinth Macaw (Blauara) as the default species and lists it first', () => {
    expect(DEFAULT_BIRD_SPECIES_ID).toBe('hyacinth_macaw');
    expect(BIRD_SPECIES_LIST[0].id).toBe('hyacinth_macaw');
    expect(getBirdSpeciesConfig(DEFAULT_BIRD_SPECIES_ID)).toBe(HYACINTH_MACAW_CONFIG);
  });

  it('exposes all five playable species including Spixs Macaw with distinct flight traits', () => {
    const ids = BIRD_SPECIES_LIST.map((sp) => sp.id);
    expect(ids).toEqual(['hyacinth_macaw', 'spix_macaw', 'macaw', 'toucan', 'cockatoo']);

    expect(getBirdSpeciesConfig('spix_macaw')).toBe(SPIX_MACAW_CONFIG);
    expect(SPIX_MACAW_CONFIG.scale).toBe(0.92);
    expect(SPIX_MACAW_CONFIG.palette.headColor).toBe('#9fb8cc');
    expect(SPIX_MACAW_CONFIG.flightModifiers.turnMultiplier).toBeGreaterThan(
      HYACINTH_MACAW_CONFIG.flightModifiers.turnMultiplier,
    );
    expect(SPIX_MACAW_CONFIG.flightModifiers.flapLiftMultiplier).toBeGreaterThan(
      SCARLET_MACAW_CONFIG.flightModifiers.flapLiftMultiplier,
    );

    // Toucan has the highest glide stability, Cockatoo has the highest turn agility.
    expect(TOUCAN_CONFIG.flightModifiers.glideStabilityMultiplier).toBeGreaterThan(
      SCARLET_MACAW_CONFIG.flightModifiers.glideStabilityMultiplier,
    );
    expect(COCKATOO_CONFIG.flightModifiers.turnMultiplier).toBeGreaterThan(
      SCARLET_MACAW_CONFIG.flightModifiers.turnMultiplier,
    );
  });

  it('produces valid kid-friendly no-stall FlightConfigs for every species', () => {
    for (const species of BIRD_SPECIES_LIST) {
      const cfg = createFlightConfig(undefined, species.flightModifiers);
      expect(cfg.minSpeed).toBeGreaterThan(0);
      expect(cfg.cruiseSpeed).toBeGreaterThan(cfg.minSpeed);
      expect(cfg.maxSpeed).toBeGreaterThan(cfg.cruiseSpeed);
      expect(cfg.yawRate).toBeGreaterThan(0);
    }
  });
});
