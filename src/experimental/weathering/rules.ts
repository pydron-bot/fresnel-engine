/**
 * Pure TypeScript aging & weathering rule solver (`src/experimental/weathering/rules.ts`).
 * Zero Three.js / DOM imports — safe in Node tests, workers, Studio, and runtime games.
 */
import type {
  ClimateParams,
  SurfaceSusceptibility,
  WeatherClimate,
  WeatherSampleQuery,
  WeatherSampleResult,
  WeatheringProfile,
} from './types';

export const WEATHER_CLIMATES: Readonly<Record<WeatherClimate, ClimateParams>> = {
  temperate: {
    id: 'temperate',
    label: 'Temperate',
    rain: 0.72,
    humidity: 0.78,
    saltCorrosion: 0.34,
    uvSun: 0.62,
    sootAir: 0.42,
    dustAir: 0.45,
  },
  coastal: {
    id: 'coastal',
    label: 'Coastal (Salt)',
    rain: 0.80,
    humidity: 0.88,
    saltCorrosion: 0.96,
    uvSun: 0.78,
    sootAir: 0.25,
    dustAir: 0.30,
  },
  arid: {
    id: 'arid',
    label: 'Arid (Dust)',
    rain: 0.14,
    humidity: 0.12,
    saltCorrosion: 0.10,
    uvSun: 1.00,
    sootAir: 0.22,
    dustAir: 0.98,
  },
  industrial: {
    id: 'industrial',
    label: 'Industrial (Soot)',
    rain: 0.60,
    humidity: 0.56,
    saltCorrosion: 0.62,
    uvSun: 0.48,
    sootAir: 0.98,
    dustAir: 0.65,
  },
};

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Saturating exponential aging curve so 0–20 yrs shifts noticeably and 40–80 yrs deepens richly. */
function ageCurve(ageYears: number, halfLifeYears: number): number {
  const y = Math.max(0, Math.min(80, ageYears));
  if (y === 0) return 0;
  return clamp01(1 - Math.exp((-y * Math.LN2) / Math.max(1, halfLifeYears)));
}

/** Default surface susceptibilities mapped from `materialsShelf` family / recipe kind. */
export function defaultSusceptibilityForRecipe(recipeId: string): SurfaceSusceptibility {
  if (recipeId === 'steel' || recipeId === 'painted_chipped' || recipeId === 'brushed_aluminum' || recipeId === 'rust') {
    return { streakGain: 0.62, mossGain: 0.18, rustGain: 1.0, fadeGain: 0.55, sootGain: 0.78, dustGain: 0.52 };
  }
  if (recipeId === 'paint_metallic' || recipeId === 'paint_plain' || recipeId === 'paint_pearl') {
    return { streakGain: 0.55, mossGain: 0.14, rustGain: 0.82, fadeGain: 0.92, sootGain: 0.55, dustGain: 0.75 };
  }
  if (recipeId === 'brick' || recipeId === 'concrete' || recipeId === 'granite' || recipeId === 'asphalt') {
    return { streakGain: 0.95, mossGain: 0.94, rustGain: 0.0, fadeGain: 0.35, sootGain: 0.88, dustGain: 0.68 };
  }
  if (recipeId === 'wood_raw' || recipeId === 'wood_old_planks' || recipeId === 'wood_oiled' || recipeId === 'wood_painted') {
    return { streakGain: 0.82, mossGain: 0.84, rustGain: 0.0, fadeGain: 0.76, sootGain: 0.72, dustGain: 0.60 };
  }
  return { streakGain: 0.55, mossGain: 0.45, rustGain: 0.12, fadeGain: 0.50, sootGain: 0.55, dustGain: 0.62 };
}

/**
 * Compute normalized global weathering weights from `ageYears ∈ [0, 80]`, climate preset,
 * rain-wash strength, and prevailing sun direction.
 */
export function computeWeatheringProfile(
  ageYears: number,
  climateId: WeatherClimate = 'temperate',
  opts?: { rainWash?: number; sunDir?: readonly [number, number, number] },
): WeatheringProfile {
  const climate = WEATHER_CLIMATES[climateId];
  const ageNorm = clamp01(ageYears / 80);
  const rainWash = clamp01(opts?.rainWash ?? climate.rain);
  const rawSun = opts?.sunDir ?? [0.68, 0.56, 0.47];
  const len = Math.max(1e-6, Math.hypot(rawSun[0], rawSun[1], rawSun[2]));
  const sunDir: [number, number, number] = [rawSun[0] / len, rawSun[1] / len, rawSun[2] / len];

  // Different processes mature at realistic rates:
  //   - Dust settles fastest (half-life ~10 yrs) — but rain washes ~65% of it clean!
  //   - Soot & rain streaks build steadily (half-life ~20–24 yrs)
  //   - Rust & moss deepen over decades (half-life ~22–28 yrs)
  //   - UV sun fade accelerates in sunny climates (half-life ~32 yrs)
  const rawDust = ageCurve(ageYears, 11) * climate.dustAir;
  const dust = clamp01(rawDust * (1 - 0.68 * rainWash));
  const rainStreaks = clamp01(ageCurve(ageYears, 22) * (0.28 + 0.72 * climate.rain));
  const moss = clamp01(ageCurve(ageYears, 26) * climate.humidity * (0.35 + 0.65 * climate.rain));
  const rust = clamp01(ageCurve(ageYears, 21) * (0.22 + 0.78 * climate.saltCorrosion));
  const sunFade = clamp01(ageCurve(ageYears, 30) * climate.uvSun);
  const soot = clamp01(ageCurve(ageYears, 20) * (0.30 + 0.70 * climate.sootAir));

  return { ageYears: Math.max(0, Math.min(80, ageYears)), ageNorm, climate, rainStreaks, moss, rust, sunFade, soot, dust, rainWash, sunDir };
}

/** Deterministic CPU query matching the TSL shader rules for unit tests & gameplay inspection. */
export function evaluateWeatheringAtSample(q: WeatherSampleQuery, profile: WeatheringProfile): WeatherSampleResult {
  const [nx, ny, nz] = q.normal;
  const nLen = Math.max(1e-6, Math.hypot(nx, ny, nz));
  const ux = nx / nLen, uy = ny / nLen, uz = nz / nLen;
  const [sx, sy, sz] = profile.sunDir;
  const nDotSun = Math.max(0, ux * sx + uy * sy + uz * sz);
  const shadeFactor = clamp01(1 - nDotSun * 0.92);
  const verticalMask = clamp01(1 - Math.abs(uy) * 0.85);
  const upwardMask = clamp01(uy * 0.85 + 0.15);
  const groundDamp = clamp01(1 - Math.max(0, q.heightAboveGround) / 3.2);

  const streak = clamp01(profile.rainStreaks * q.susceptibility.streakGain * verticalMask * (0.35 + 0.65 * q.sillExposure));
  const moss = clamp01(profile.moss * q.susceptibility.mossGain * shadeFactor * (0.30 + 0.70 * Math.max(upwardMask, groundDamp)));
  const rust = clamp01(profile.rust * q.susceptibility.rustGain * (0.28 + 0.72 * q.boltProximity + 0.25 * groundDamp));
  const sunFade = clamp01(profile.sunFade * q.susceptibility.fadeGain * nDotSun);
  const soot = clamp01(profile.soot * q.susceptibility.sootGain * q.sootExposure);
  const dust = clamp01(profile.dust * q.susceptibility.dustGain * upwardMask);

  return { streak, moss, rust, sunFade, soot, dust };
}
