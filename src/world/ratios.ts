/**
 * Single source of truth for world proportions and size ratios.
 * Every value is derived as a ratio of GLOBE_RADIUS so terrain, vehicles,
 * Blender .glb models, and future shaders share identical real-world scale.
 */
export const GLOBE_RADIUS = 60;

export const RATIOS = {
  // Terrain elevation (relative to GLOBE_RADIUS)
  hillMaxHeight: 0.08, // ~4.8 units rolling green hills
  volcanoHeight: 0.16, // ~9.6 units dominant landmark mountain
  volcanoRadiusAngle: 0.24, // angular footprint of volcano base (rad)
  volcanoCraterAngle: 0.048, // flat crater rim opening (rad)
  beachBandHeight: 0.014, // ~0.84 units sand strip hugging the shoreline

  // Companion distant moon
  moonRadius: 0.18, // ~10.8 units
  moonDistance: 2.55, // ~153 units from globe center

  // Vehicle dimensions & cruising altitudes
  biplaneWingspan: 0.035, // ~2.1 units
  biplaneAltitude: 0.092, // ~5.5 units above ocean
  boatLength: 0.029, // ~1.74 units
  boatAltitude: 0.0015, // right on the waterline
  carpetLength: 0.027, // ~1.62 units
  carpetAltitude: 0.125, // ~7.5 units above ocean

  // Vegetation
  pineMinHeight: 0.026, // ~1.56 units
  pineMaxHeight: 0.046, // ~2.76 units
  palmMinHeight: 0.032, // ~1.92 units
  palmMaxHeight: 0.045, // ~2.70 units
  rockMinRadius: 0.008, // ~0.48 units
  rockMaxRadius: 0.024, // ~1.44 units

  // Landmarks
  houseSize: 0.018, // ~1.08 units base footprint
  windmillHeight: 0.056, // ~3.36 units
  lighthouseHeight: 0.074, // ~4.44 units
  observatoryRadius: 0.023, // ~1.38 units
  pyramidSize: 0.068, // ~4.08 units base
  courtyardSize: 0.066, // ~3.96 units
  balloonRadius: 0.026, // ~1.56 units
  balloonMinAlt: 0.13, // ~7.8 units above ocean
  balloonMaxAlt: 0.21, // ~12.6 units above ocean

  // Floating mini-planetoids / sky islets
  planetoidMinRadius: 0.011, // ~0.66 units
  planetoidMaxRadius: 0.036, // ~2.16 units
  planetoidMinAlt: 0.19, // ~11.4 units above ocean
  planetoidMaxAlt: 0.50, // ~30.0 units above ocean

  // Sky arches / rings (silhouette scale only for now)
  skyRingRadius: 0.07, // ~4.2 units
  skyRingTube: 0.0046, // ~0.28 units
} as const;

export const SIZES = {
  globeRadius: GLOBE_RADIUS,
  hillMaxHeight: GLOBE_RADIUS * RATIOS.hillMaxHeight,
  volcanoHeight: GLOBE_RADIUS * RATIOS.volcanoHeight,
  beachBandHeight: GLOBE_RADIUS * RATIOS.beachBandHeight,
  moonRadius: GLOBE_RADIUS * RATIOS.moonRadius,
  moonDistance: GLOBE_RADIUS * RATIOS.moonDistance,
  biplaneWingspan: GLOBE_RADIUS * RATIOS.biplaneWingspan,
  biplaneAltitude: GLOBE_RADIUS * RATIOS.biplaneAltitude,
  boatLength: GLOBE_RADIUS * RATIOS.boatLength,
  boatAltitude: GLOBE_RADIUS * RATIOS.boatAltitude,
  carpetLength: GLOBE_RADIUS * RATIOS.carpetLength,
  carpetAltitude: GLOBE_RADIUS * RATIOS.carpetAltitude,
  pineMinHeight: GLOBE_RADIUS * RATIOS.pineMinHeight,
  pineMaxHeight: GLOBE_RADIUS * RATIOS.pineMaxHeight,
  palmMinHeight: GLOBE_RADIUS * RATIOS.palmMinHeight,
  palmMaxHeight: GLOBE_RADIUS * RATIOS.palmMaxHeight,
  rockMinRadius: GLOBE_RADIUS * RATIOS.rockMinRadius,
  rockMaxRadius: GLOBE_RADIUS * RATIOS.rockMaxRadius,
  houseSize: GLOBE_RADIUS * RATIOS.houseSize,
  windmillHeight: GLOBE_RADIUS * RATIOS.windmillHeight,
  lighthouseHeight: GLOBE_RADIUS * RATIOS.lighthouseHeight,
  observatoryRadius: GLOBE_RADIUS * RATIOS.observatoryRadius,
  pyramidSize: GLOBE_RADIUS * RATIOS.pyramidSize,
  courtyardSize: GLOBE_RADIUS * RATIOS.courtyardSize,
  balloonRadius: GLOBE_RADIUS * RATIOS.balloonRadius,
  balloonMinAlt: GLOBE_RADIUS * RATIOS.balloonMinAlt,
  balloonMaxAlt: GLOBE_RADIUS * RATIOS.balloonMaxAlt,
  planetoidMinRadius: GLOBE_RADIUS * RATIOS.planetoidMinRadius,
  planetoidMaxRadius: GLOBE_RADIUS * RATIOS.planetoidMaxRadius,
  planetoidMinAlt: GLOBE_RADIUS * RATIOS.planetoidMinAlt,
  planetoidMaxAlt: GLOBE_RADIUS * RATIOS.planetoidMaxAlt,
  skyRingRadius: GLOBE_RADIUS * RATIOS.skyRingRadius,
  skyRingTube: GLOBE_RADIUS * RATIOS.skyRingTube,
} as const;

export const COUNTS = {
  villages: 3,
  housesPerVillageMin: 9,
  housesPerVillageMax: 13,
  windmills: 2,
  pineTrees: 920,
  palmTrees: 85,
  bushes: 180,
  rocks: 100,
  balloons: 6,
  planetoids: 42,
} as const;
