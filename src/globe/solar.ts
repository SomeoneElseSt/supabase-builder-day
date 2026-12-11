// Low-precision solar position (≈0.01° accuracy, Astronomical Almanac approximation).
const J2000_MS = Date.UTC(2000, 0, 1, 12);
const DAY_MS = 86_400_000;
const RAD = Math.PI / 180;

export type LngLat = [number, number];

/** The point on Earth where the sun is directly overhead at `date`. */
export function subsolarPoint(date: Date): LngLat {
  const days = (date.getTime() - J2000_MS) / DAY_MS;
  const meanAnomaly = (357.529 + 0.98560028 * days) * RAD;
  const meanLongitude = 280.459 + 0.98564736 * days;
  const eclipticLongitude =
    (meanLongitude + 1.915 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly)) * RAD;
  const obliquity = (23.439 - 0.00000036 * days) * RAD;

  const rightAscension = Math.atan2(
    Math.cos(obliquity) * Math.sin(eclipticLongitude),
    Math.cos(eclipticLongitude),
  );
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLongitude));

  // Equation of time in hours, normalised to [-12, 12)
  const raHours = rightAscension / RAD / 15;
  const eqTime = ((((meanLongitude / 15 - raHours) % 24) + 36) % 24) - 12;

  const utcHours = (date.getTime() % DAY_MS) / 3_600_000;
  const lng = normaliseLng(-15 * (utcHours - 12 + eqTime));
  return [lng, declination / RAD];
}

export function antipode([lng, lat]: LngLat): LngLat {
  return [normaliseLng(lng + 180), -lat];
}

function normaliseLng(lng: number): number {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}
