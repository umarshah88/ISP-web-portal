import { validateGpsCoordinates } from './ispRules.ts';

export interface ParsedCoords {
  lat: number;
  lng: number;
  source: 'google_maps_url' | 'raw_pair' | 'city_lookup' | 'device_gps' | 'geocode' | 'manual';
}

export const PAKISTAN_CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  sargodha: { lat: 32.0836, lng: 72.6711 },
  bhagtanwala: { lat: 32.0604, lng: 72.9367 },
  silanwali: { lat: 31.8253, lng: 72.5419 },
  sillanwali: { lat: 31.8253, lng: 72.5419 },
  bhalwal: { lat: 32.2651, lng: 72.8981 },
  kotmomin: { lat: 32.1879, lng: 73.0282 },
  'kot momin': { lat: 32.1879, lng: 73.0282 },
  shahpur: { lat: 32.2873, lng: 72.4673 },
  sahiwal: { lat: 30.6682, lng: 73.1114 },
  lahore: { lat: 31.5204, lng: 74.3587 },
  islamabad: { lat: 33.6844, lng: 73.0479 },
  rawalpindi: { lat: 33.5651, lng: 73.0169 },
  faisalabad: { lat: 31.4504, lng: 73.135 },
  multan: { lat: 30.1575, lng: 71.5249 },
  gujranwala: { lat: 32.1877, lng: 74.1945 },
  gujrat: { lat: 32.5731, lng: 74.075 },
  jhang: { lat: 31.2781, lng: 72.3317 },
  khushab: { lat: 32.2967, lng: 72.3525 },
  jauharabad: { lat: 32.2902, lng: 72.2818 },
  mianwali: { lat: 32.5839, lng: 71.537 },
  karachi: { lat: 24.8607, lng: 67.0011 },
  peshawar: { lat: 34.0151, lng: 71.5249 },
  quetta: { lat: 30.1798, lng: 66.975 },
  sialkot: { lat: 32.4945, lng: 74.5229 },
  bahawalpur: { lat: 29.3956, lng: 71.6836 },
  chakwal: { lat: 32.9328, lng: 72.863 },
  jhelum: { lat: 32.9425, lng: 73.7257 },
  sheikhupura: { lat: 31.7167, lng: 73.985 },
  kasur: { lat: 31.1179, lng: 74.4408 },
  okara: { lat: 30.8138, lng: 73.4534 },
  hafizabad: { lat: 32.0709, lng: 73.688 },
  chiniot: { lat: 31.72, lng: 72.9789 },
  toba: { lat: 30.9709, lng: 72.4826 },
  'toba tek singh': { lat: 30.9709, lng: 72.4826 },
  abbottabad: { lat: 34.1688, lng: 73.2215 },
  hyderabad: { lat: 25.396, lng: 68.3578 },
  sukkur: { lat: 27.7052, lng: 68.8574 },
};

export function lookupPakistanCityCoords(city: string): { lat: number; lng: number } | null {
  const key = city.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!key) return null;
  if (PAKISTAN_CITY_COORDS[key]) return PAKISTAN_CITY_COORDS[key];
  for (const [cityName, coords] of Object.entries(PAKISTAN_CITY_COORDS)) {
    if (key.includes(cityName) || cityName.includes(key)) {
      return coords;
    }
  }
  return null;
}

/**
 * Parses coordinates from common Google Maps links (e.g. @32.0836,72.6711,
 * ?q=32.0836,72.6711, !3d32.0836!4d72.6711, ll=32.0836,72.6711) or raw
 * "lat, lng" strings.
 */
export function parseCoordsFromInput(raw: string): ParsedCoords | null {
  const text = raw.trim();
  if (!text) return null;

  const patterns: Array<{ regex: RegExp; source: ParsedCoords['source'] }> = [
    { regex: /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/, source: 'google_maps_url' },
    { regex: /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/, source: 'google_maps_url' },
    { regex: /[?&](?:q|query|ll|center)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i, source: 'google_maps_url' },
    { regex: /^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/, source: 'raw_pair' },
  ];

  for (const { regex, source } of patterns) {
    const match = text.match(regex);
    if (!match) continue;
    const lat = Number.parseFloat(match[1]);
    const lng = Number.parseFloat(match[2]);
    const check = validateGpsCoordinates(lat, lng);
    if (check.valid && check.lat !== null && check.lng !== null) {
      return {
        lat: Number(check.lat.toFixed(6)),
        lng: Number(check.lng.toFixed(6)),
        source,
      };
    }
  }

  return null;
}

export function normalizeBranchCoords(
  latInput: unknown,
  lngInput: unknown
): { latitude?: number; longitude?: number; valid: boolean } {
  const hasLat = latInput !== undefined && latInput !== null && String(latInput).trim() !== '';
  const hasLng = lngInput !== undefined && lngInput !== null && String(lngInput).trim() !== '';
  if (!hasLat && !hasLng) return { valid: true };
  if (hasLat !== hasLng) return { valid: false };
  const lat = Number(latInput);
  const lng = Number(lngInput);
  const check = validateGpsCoordinates(lat, lng);
  if (!check.valid || check.lat === null || check.lng === null) return { valid: false };
  return {
    latitude: Number(check.lat.toFixed(6)),
    longitude: Number(check.lng.toFixed(6)),
    valid: true,
  };
}
