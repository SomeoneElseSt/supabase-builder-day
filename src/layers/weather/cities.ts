// City list for the weather layer.
// Coordinates are the city centre (WGS84), chosen to spread across continents
// so pins do not stack on top of each other at world zoom.

export type City = {
  /** Stable slug, used in feature ids. */
  id: string
  name: string
  lat: number
  lng: number
}

export const CITIES: readonly City[] = [
  // Europe
  { id: 'london', name: 'London', lat: 51.5072, lng: -0.1276 },
  { id: 'paris', name: 'Paris', lat: 48.8566, lng: 2.3522 },
  { id: 'madrid', name: 'Madrid', lat: 40.4168, lng: -3.7038 },
  { id: 'berlin', name: 'Berlin', lat: 52.52, lng: 13.405 },
  { id: 'moscow', name: 'Moscow', lat: 55.7558, lng: 37.6173 },
  { id: 'istanbul', name: 'Istanbul', lat: 41.0082, lng: 28.9784 },
  { id: 'reykjavik', name: 'Reykjavík', lat: 64.1466, lng: -21.9426 },
  // Africa
  { id: 'cairo', name: 'Cairo', lat: 30.0444, lng: 31.2357 },
  { id: 'lagos', name: 'Lagos', lat: 6.5244, lng: 3.3792 },
  { id: 'nairobi', name: 'Nairobi', lat: -1.2921, lng: 36.8219 },
  { id: 'cape-town', name: 'Cape Town', lat: -33.9249, lng: 18.4241 },
  { id: 'johannesburg', name: 'Johannesburg', lat: -26.2041, lng: 28.0473 },
  // Middle East + South Asia
  { id: 'dubai', name: 'Dubai', lat: 25.2048, lng: 55.2708 },
  { id: 'karachi', name: 'Karachi', lat: 24.8607, lng: 67.0011 },
  { id: 'delhi', name: 'Delhi', lat: 28.7041, lng: 77.1025 },
  { id: 'mumbai', name: 'Mumbai', lat: 19.076, lng: 72.8777 },
  { id: 'dhaka', name: 'Dhaka', lat: 23.8103, lng: 90.4125 },
  // East + South-East Asia
  { id: 'bangkok', name: 'Bangkok', lat: 13.7563, lng: 100.5018 },
  { id: 'singapore', name: 'Singapore', lat: 1.3521, lng: 103.8198 },
  { id: 'jakarta', name: 'Jakarta', lat: -6.2088, lng: 106.8456 },
  { id: 'beijing', name: 'Beijing', lat: 39.9042, lng: 116.4074 },
  { id: 'shanghai', name: 'Shanghai', lat: 31.2304, lng: 121.4737 },
  { id: 'hong-kong', name: 'Hong Kong', lat: 22.3193, lng: 114.1694 },
  { id: 'tokyo', name: 'Tokyo', lat: 35.6762, lng: 139.6503 },
  { id: 'seoul', name: 'Seoul', lat: 37.5665, lng: 126.978 },
  { id: 'ulaanbaatar', name: 'Ulaanbaatar', lat: 47.8864, lng: 106.9057 },
  // Oceania
  { id: 'sydney', name: 'Sydney', lat: -33.8688, lng: 151.2093 },
  { id: 'perth', name: 'Perth', lat: -31.9505, lng: 115.8605 },
  { id: 'auckland', name: 'Auckland', lat: -36.8485, lng: 174.7633 },
  // North America
  { id: 'honolulu', name: 'Honolulu', lat: 21.3069, lng: -157.8583 },
  { id: 'anchorage', name: 'Anchorage', lat: 61.2181, lng: -149.9003 },
  { id: 'vancouver', name: 'Vancouver', lat: 49.2827, lng: -123.1207 },
  { id: 'san-francisco', name: 'San Francisco', lat: 37.7749, lng: -122.4194 },
  { id: 'los-angeles', name: 'Los Angeles', lat: 34.0522, lng: -118.2437 },
  { id: 'denver', name: 'Denver', lat: 39.7392, lng: -104.9903 },
  { id: 'chicago', name: 'Chicago', lat: 41.8781, lng: -87.6298 },
  { id: 'new-york', name: 'New York', lat: 40.7128, lng: -74.006 },
  { id: 'mexico-city', name: 'Mexico City', lat: 19.4326, lng: -99.1332 },
  // South America
  { id: 'lima', name: 'Lima', lat: -12.0464, lng: -77.0428 },
  { id: 'bogota', name: 'Bogotá', lat: 4.711, lng: -74.0721 },
  { id: 'manaus', name: 'Manaus', lat: -3.119, lng: -60.0217 },
  { id: 'sao-paulo', name: 'São Paulo', lat: -23.5505, lng: -46.6333 },
  { id: 'buenos-aires', name: 'Buenos Aires', lat: -34.6037, lng: -58.3816 },
  { id: 'santiago', name: 'Santiago', lat: -33.4489, lng: -70.6693 },
  { id: 'ushuaia', name: 'Ushuaia', lat: -54.8019, lng: -68.303 },
]
