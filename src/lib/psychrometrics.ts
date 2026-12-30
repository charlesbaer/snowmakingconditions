export type UnitSystem = 'imperial' | 'metric';

export type SnowmakingZoneId = 'optimal' | 'good' | 'marginal' | 'too-warm';

export interface SnowmakingAssessment {
  id: SnowmakingZoneId;
  label: string;
  shortLabel: string;
  symbol: string;
  summary: string;
  recommendation: string;
  snowQuality: string;
  viable: boolean;
}

/**
 * Industry-standard wet-bulb temperature thresholds (°C) corresponding to
 * 20°F, 25°F, 28°F, and 32°F.
 */
export const ZONE_THRESHOLDS_C = {
  optimalMaxC: ((20 - 32) * 5) / 9,  // -6.6667°C (20°F)
  goodMaxC: ((25 - 32) * 5) / 9,     // -3.8889°C (25°F)
  marginalMaxC: ((28 - 32) * 5) / 9, // -2.2222°C (28°F)
  freezingC: 0,                      // 0°C (32°F)
} as const;

export const SNOWMAKING_ZONES: Record<SnowmakingZoneId, SnowmakingAssessment> = {
  optimal: {
    id: 'optimal',
    label: 'Optimal Snowmaking',
    shortLabel: 'Optimal',
    symbol: '✦',
    summary: 'Prime cold, dry wet-bulb conditions for maximum snow output.',
    recommendation:
      'Prime snowmaking weather — resorts with snowmaking can build base quickly when guns are running.',
    snowQuality: 'Dry, light chalky snow',
    viable: true,
  },
  good: {
    id: 'good',
    label: 'Good Snowmaking',
    shortLabel: 'Good',
    symbol: '●',
    summary: 'Reliable evaporative cooling supports steady snow production.',
    recommendation:
      'Favorable snowmaking weather — resorts with snowmaking can steadily refresh trails and build base.',
    snowQuality: 'Firm, packable snow',
    viable: true,
  },
  marginal: {
    id: 'marginal',
    label: 'Marginal Conditions',
    shortLabel: 'Marginal',
    symbol: '▲',
    summary: 'Near the upper wet-bulb limit; droplets freeze slowly.',
    recommendation:
      'Borderline snowmaking weather — output is slower and snow can come out denser or wetter.',
    snowQuality: 'Dense, wet base snow',
    viable: true,
  },
  'too-warm': {
    id: 'too-warm',
    label: 'Too Warm to Make Snow',
    shortLabel: 'Too Warm',
    symbol: '✕',
    summary: 'Evaporative cooling cannot drop droplets cold enough to freeze.',
    recommendation:
      'Too warm for snowguns to freeze droplets; wet-bulb needs to drop to 28°F (−2.2°C) or lower.',
    snowQuality: 'Liquid / slush risk',
    viable: false,
  },
};

export function cToF(c: number): number {
  return (c * 9) / 5 + 32;
}

export function fToC(f: number): number {
  return ((f - 32) * 5) / 9;
}

export function mToFt(m: number): number {
  return m / 0.3048;
}

export function ftToM(ft: number): number {
  return ft * 0.3048;
}

export function kmhToMph(kmh: number): number {
  return kmh * 0.621371192;
}

export function kmToMi(km: number): number {
  return km * 0.621371192;
}

/**
 * Standard ISA barometric pressure (hPa) at a given elevation (meters).
 */
export function stationPressureHpa(elevationMeters: number): number {
  const clampedElev = Math.max(-500, Math.min(9000, elevationMeters));
  return 1013.25 * Math.pow(1 - 2.25577e-5 * clampedElev, 5.25588);
}

/**
 * Arden Buck (1981) saturation vapor pressure over liquid water (hPa).
 * Using liquid-water saturation matches standard aspirated psychrometers
 * and snowmaking wet-bulb tables across −20°C to +15°C.
 */
export function saturationVaporPressureHpa(tempC: number): number {
  return 6.1121 * Math.exp((18.678 - tempC / 234.5) * (tempC / (257.14 + tempC)));
}

/**
 * Psychrometric constant γ (hPa / °C) at atmospheric pressure P (hPa).
 */
function psychrometricConstant(pressureHpa: number): number {
  return 0.000662 * pressureHpa;
}

/**
 * Solve exact psychrometric wet-bulb temperature (°C) using bisection against
 * the Arden Buck saturation vapor pressure curve and elevation-adjusted pressure.
 */
export function computeWetBulbC(
  tempC: number,
  rhPercent: number,
  elevationMeters = 0,
): number {
  const rh = Math.max(0, Math.min(100, rhPercent));
  if (rh >= 100) {
    return tempC;
  }

  const pressure = stationPressureHpa(elevationMeters);
  const gamma = psychrometricConstant(pressure);
  const actualVaporPressure = (rh / 100) * saturationVaporPressureHpa(tempC);

  let lo = tempC - 45;
  let hi = tempC;

  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) * 0.5;
    const residual = saturationVaporPressureHpa(mid) - gamma * (tempC - mid) - actualVaporPressure;
    if (residual > 0) {
      hi = mid;
    } else {
      lo = mid;
    }
  }

  return (lo + hi) * 0.5;
}

/**
 * Closed-form relative humidity (%) that yields `wetBulbC` at a given `dryBulbC`
 * and `elevationMeters`. Guaranteed consistent with `computeWetBulbC`.
 * Returns null if no physical humidity in [0, 100]% satisfies the equation.
 */
export function relativeHumidityForWetBulb(
  dryBulbC: number,
  wetBulbC: number,
  elevationMeters = 0,
): number | null {
  if (wetBulbC > dryBulbC + 1e-6) {
    return null;
  }
  const pressure = stationPressureHpa(elevationMeters);
  const gamma = psychrometricConstant(pressure);
  const esDry = saturationVaporPressureHpa(dryBulbC);
  const esWet = saturationVaporPressureHpa(wetBulbC);
  const rh = (100 * (esWet - gamma * (dryBulbC - wetBulbC))) / esDry;

  if (!Number.isFinite(rh) || rh < -0.5 || rh > 100.5) {
    return null;
  }
  return Math.max(0, Math.min(100, rh));
}

export function classifySnowmaking(wetBulbC: number): SnowmakingAssessment {
  if (wetBulbC <= ZONE_THRESHOLDS_C.optimalMaxC) {
    return SNOWMAKING_ZONES.optimal;
  }
  if (wetBulbC <= ZONE_THRESHOLDS_C.goodMaxC) {
    return SNOWMAKING_ZONES.good;
  }
  if (wetBulbC <= ZONE_THRESHOLDS_C.marginalMaxC) {
    return SNOWMAKING_ZONES.marginal;
  }
  return SNOWMAKING_ZONES['too-warm'];
}

export function formatTemp(tempC: number, units: UnitSystem, decimals = 1): string {
  const val = units === 'imperial' ? cToF(tempC) : tempC;
  const rounded = Number(val.toFixed(decimals));
  const safe = Object.is(rounded, -0) ? 0 : rounded;
  const symbol = units === 'imperial' ? '°F' : '°C';
  return `${safe.toFixed(decimals)}${symbol}`;
}

export function formatTempShort(tempC: number, units: UnitSystem): string {
  const val = units === 'imperial' ? cToF(tempC) : tempC;
  const rounded = Math.round(val);
  const safe = Object.is(rounded, -0) ? 0 : rounded;
  return `${safe}°${units === 'imperial' ? 'F' : 'C'}`;
}

export function formatElevation(meters: number, units: UnitSystem): string {
  if (units === 'imperial') {
    return `${Math.round(mToFt(meters)).toLocaleString('en-US')} ft`;
  }
  return `${Math.round(meters).toLocaleString('en-US')} m`;
}

export function formatWind(kmh: number, units: UnitSystem): string {
  if (units === 'imperial') {
    return `${Math.round(kmhToMph(kmh))} mph`;
  }
  return `${Math.round(kmh)} km/h`;
}

export function formatDistance(km: number, units: UnitSystem): string {
  if (units === 'imperial') {
    const mi = kmToMi(km);
    return mi < 10 ? `${mi.toFixed(1)} mi` : `${Math.round(mi).toLocaleString('en-US')} mi`;
  }
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km).toLocaleString('en-US')} km`;
}
