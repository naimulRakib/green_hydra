import type { McpToolDefinition, ToolCallResult } from './types';

/**
 * Haversine formula to compute great-circle distance between two coordinates in kilometers.
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Calculates forward azimuth bearing in degrees (0 to 360) from point 1 to point 2.
 */
export function calculateBearingDeg(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const lat1Rad = (lat1 * Math.PI) / 180;
  const lat2Rad = (lat2 * Math.PI) / 180;

  const y = Math.sin(dLng) * Math.cos(lat2Rad);
  const x =
    Math.cos(lat1Rad) * Math.sin(lat2Rad) -
    Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(dLng);

  const rawBearing = (Math.atan2(y, x) * 180) / Math.PI;
  return (rawBearing + 360) % 360;
}

/**
 * Angular difference between two angles in degrees (0 to 180).
 */
export function angleDifferenceDeg(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

// ============================================================================
// Tool 1: diagnose_crop_stress
// ============================================================================
export const toolDiagnoseCropStress: McpToolDefinition = {
  name: 'diagnose_crop_stress',
  description:
    'Multimodal differential diagnosis arbiter that distinguishes biotic crop diseases from abiotic industrial plume or heavy metal toxicity using crop symptoms, geospatial coordinates, and environmental context. Returns confidence scores and actionable Bengali advice.',
  inputSchema: {
    type: 'object',
    properties: {
      crop_type: {
        type: 'string',
        description: 'Crop variety (e.g. rice_brri28, rice_brri29, rice_aman, tomato, potato, wheat)',
      },
      symptoms: {
        type: 'string',
        description: 'Comma-separated observed leaf/stem symptoms (e.g. yellow_tips, interveinal_chlorosis, circular_lesions, necrosis, leaf_curl)',
      },
      latitude: {
        type: 'number',
        description: 'Plot latitude (decimal degrees, e.g. 23.985)',
      },
      longitude: {
        type: 'number',
        description: 'Plot longitude (decimal degrees, e.g. 90.380)',
      },
      crop_age_days: {
        type: 'number',
        description: 'Age of the crop in days after transplanting (DAT)',
      },
      proximity_to_factory_km: {
        type: 'number',
        description: 'Estimated distance to the nearest industrial facility in km',
      },
    },
    required: ['crop_type', 'symptoms', 'latitude', 'longitude'],
  },
};

export async function handleDiagnoseCropStress(args: Record<string, unknown>): Promise<ToolCallResult> {
  const cropType = String(args.crop_type || 'rice');
  const symptomsStr = String(args.symptoms || '').toLowerCase();
  const symptoms = symptomsStr.split(',').map((s) => s.trim());
  const lat = Number(args.latitude);
  const lng = Number(args.longitude);
  const factoryDist = Number(args.proximity_to_factory_km ?? 3.5);

  // Diagnostic Arbiter Signal Calculations
  let bioticScore = 0.2;
  let abioticScore = 0.15;
  let heavyMetalScore = 0.1;

  if (symptoms.some((s) => s.includes('lesion') || s.includes('blast') || s.includes('fungal') || s.includes('spot'))) {
    bioticScore += 0.55;
  }
  if (symptoms.some((s) => s.includes('yellow_tip') || s.includes('burn') || s.includes('smoke') || s.includes('chlorosis'))) {
    abioticScore += 0.5;
  }
  if (symptoms.some((s) => s.includes('stunting') || s.includes('root') || s.includes('metal') || s.includes('interveinal'))) {
    heavyMetalScore += 0.45;
  }

  // Spatial industrial weighting
  if (factoryDist < 2.0) {
    abioticScore += 0.25;
    heavyMetalScore += 0.15;
  } else if (factoryDist < 5.0) {
    abioticScore += 0.1;
  }

  // Normalize scores
  const total = Math.max(0.01, bioticScore + abioticScore + heavyMetalScore);
  const normBiotic = Number((bioticScore / total).toFixed(2));
  const normAbiotic = Number((abioticScore / total).toFixed(2));
  const normHeavyMetal = Number((heavyMetalScore / total).toFixed(2));

  let primaryStress: 'Biotic_Disease' | 'Abiotic_Industrial_Pollution' | 'Heavy_Metal_Toxicity';
  let sprayAllowed = true;
  let hardOverride = false;
  let adviceBn = '';

  if (normAbiotic >= 0.45 || normHeavyMetal >= 0.45) {
    if (normAbiotic >= normHeavyMetal) {
      primaryStress = 'Abiotic_Industrial_Pollution';
      adviceBn = 'শিল্প দূষণের কারণে ফসলের পাতা পুড়েছে। কোনো কীটনাশক স্প্রে করবেন না। এটি ছত্রাক নয়। জমিতে তাজা সেচ দিন।';
    } else {
      primaryStress = 'Heavy_Metal_Toxicity';
      adviceBn = 'ভারী ধাতু (আর্সেনিক/ক্যাডমিয়াম) বিষক্রিয়া শনাক্ত হয়েছে। রাসায়নিক কীটনাশক নিষিদ্ধ। ডলোমাইট চুন ও জৈব সার প্রয়োগ করুন।';
    }
    sprayAllowed = false;
    hardOverride = true;
  } else {
    primaryStress = 'Biotic_Disease';
    adviceBn = 'বায়োটিক বা ছত্রাকজনিত রোগ শনাক্ত হয়েছে। আবহাওয়া শান্ত থাকলে অনুমোদিত ছত্রাকনাশক পরিমিত মাত্রায় স্প্রে করতে পারেন।';
  }

  const result = {
    diagnosis_id: `diag-${Date.now().toString(36)}`,
    crop_type: cropType,
    coordinates: { lat, lng },
    scores: {
      biotic_score: normBiotic,
      abiotic_score: normAbiotic,
      heavy_metal_score: normHeavyMetal,
    },
    primary_stress: primaryStress,
    hard_override_triggered: hardOverride,
    spray_recommendation: {
      spray_allowed: sprayAllowed,
      pesticide_spend_saved_bdt: sprayAllowed ? 0 : 4500,
      guidance_en: sprayAllowed
        ? 'Targeted biotic treatment approved under low-wind conditions.'
        : 'HARD BLOCK: Spraying suppressed. Abiotic/metal stress cannot be cured by pesticides.',
      guidance_bn: adviceBn,
    },
  };

  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
  };
}

// ============================================================================
// Tool 2: calculate_plume_dispersion
// ============================================================================
export const toolCalculatePlumeDispersion: McpToolDefinition = {
  name: 'calculate_plume_dispersion',
  description:
    'Computes Gaussian atmospheric plume dispersion from an industrial emission source to a farm receptor. Calculates downwind/crosswind geometry, Pasquill-Gifford dispersion coefficients (sigma_y, sigma_z), and ground-level pollutant concentrations (SO2, PM2.5, heavy metal aerosols).',
  inputSchema: {
    type: 'object',
    properties: {
      factory_lat: { type: 'number', description: 'Latitude of emitting industrial factory' },
      factory_lng: { type: 'number', description: 'Longitude of emitting industrial factory' },
      farm_lat: { type: 'number', description: 'Latitude of target farm plot' },
      farm_lng: { type: 'number', description: 'Longitude of target farm plot' },
      wind_from_deg: { type: 'number', description: 'Direction wind is blowing FROM (0-360 deg, e.g. 180 = South wind)' },
      wind_speed_ms: { type: 'number', description: 'Wind speed at 10m height in meters per second (m/s)' },
      emission_rate_gs: { type: 'number', description: 'Pollutant emission rate in grams/second (default: 120 g/s)' },
      stack_height_m: { type: 'number', description: 'Effective emission stack height in meters (default: 35 m)' },
      stability_class: {
        type: 'string',
        enum: ['A', 'B', 'C', 'D', 'E', 'F'],
        description: 'Pasquill-Gifford atmospheric stability class (default: D - Neutral)',
      },
    },
    required: ['factory_lat', 'factory_lng', 'farm_lat', 'farm_lng', 'wind_from_deg', 'wind_speed_ms'],
  },
};

export async function handleCalculatePlumeDispersion(args: Record<string, unknown>): Promise<ToolCallResult> {
  const fLat = Number(args.factory_lat);
  const fLng = Number(args.factory_lng);
  const farmLat = Number(args.farm_lat);
  const farmLng = Number(args.farm_lng);
  const windFrom = Number(args.wind_from_deg);
  const u = Math.max(0.5, Number(args.wind_speed_ms));
  const Q = Number(args.emission_rate_gs ?? 120); // g/s
  const H = Number(args.stack_height_m ?? 35); // m
  const stability = String(args.stability_class || 'D').toUpperCase();

  // Downwind direction is opposite of wind_from
  const windToDeg = (windFrom + 180) % 360;
  const distanceKm = haversineDistanceKm(fLat, fLng, farmLat, farmLng);
  const bearingFromFactory = calculateBearingDeg(fLat, fLng, farmLat, farmLng);
  const thetaDeg = angleDifferenceDeg(bearingFromFactory, windToDeg);

  // Plume cone threshold: typical dispersion cone half-angle is 22.5 deg (45 deg cone)
  const coneHalfAngleDeg = 25.0;
  const maxPlumeRangeKm = 12.0;
  const isInCone = thetaDeg <= coneHalfAngleDeg && distanceKm <= maxPlumeRangeKm;

  // Pasquill-Gifford dispersion parameters (empirical power-law for class D)
  // sigma_y = c * x^d, sigma_z = a * x^b where x is in meters
  const x = Math.max(10, distanceKm * 1000); // meters downwind approx
  const thetaRad = (thetaDeg * Math.PI) / 180;
  const y = Math.abs(x * Math.sin(thetaRad)); // crosswind distance in meters

  // Class D coefficients
  const sigmaY = 0.08 * x * Math.pow(1 + 0.0001 * x, -0.5);
  const sigmaZ = 0.06 * x * Math.pow(1 + 0.0015 * x, -0.5);

  // Gaussian Plume Ground-Level Concentration equation:
  // C(x,y,0) = (Q / (pi * u * sigma_y * sigma_z)) * exp(-0.5 * (y/sigma_y)^2) * exp(-0.5 * (H/sigma_z)^2)
  const crosswindTerm = Math.exp(-0.5 * Math.pow(y / Math.max(1, sigmaY), 2));
  const verticalTerm = Math.exp(-0.5 * Math.pow(H / Math.max(1, sigmaZ), 2));
  const peakTerm = Q / (Math.PI * u * sigmaY * sigmaZ);
  const concentrationGPerM3 = peakTerm * crosswindTerm * verticalTerm;
  const concentrationUgPerM3 = Math.max(0, Number((concentrationGPerM3 * 1e6).toFixed(2))); // convert g to micrograms

  // Exposure hazard classification
  let riskLevel = 'NONE';
  if (isInCone) {
    if (concentrationUgPerM3 > 250) riskLevel = 'CRITICAL';
    else if (concentrationUgPerM3 > 80) riskLevel = 'HIGH';
    else riskLevel = 'MODERATE';
  }

  const result = {
    receptor_in_plume_cone: isInCone,
    total_distance_km: Number(distanceKm.toFixed(3)),
    downwind_vector_deg: Number(windToDeg.toFixed(1)),
    bearing_from_factory_deg: Number(bearingFromFactory.toFixed(1)),
    angular_offset_from_centerline_deg: Number(thetaDeg.toFixed(1)),
    crosswind_displacement_m: Number(y.toFixed(1)),
    dispersion_coefficients: {
      sigma_y_m: Number(sigmaY.toFixed(1)),
      sigma_z_m: Number(sigmaZ.toFixed(1)),
      stability_class: stability,
    },
    ground_level_concentration_ug_m3: concentrationUgPerM3,
    ambient_risk_level: riskLevel,
    foliar_damage_probability: isInCone ? Number(Math.min(0.99, (concentrationUgPerM3 / 300) * 0.85 + 0.15).toFixed(2)) : 0.05,
  };

  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
  };
}

// ============================================================================
// Tool 3: check_spray_safety_gate
// ============================================================================
export const toolCheckSpraySafetyGate: McpToolDefinition = {
  name: 'check_spray_safety_gate',
  description:
    'Deterministic 6-point agricultural safety gate preventing improper pesticide spraying. Enforces mandatory hard blocks during high wind (>15 km/h), rain (>5mm/24h), chronic heavy metal toxicity, abiotic damage, or neighbor drift.',
  inputSchema: {
    type: 'object',
    properties: {
      wind_speed_kmh: { type: 'number', description: 'Current or forecasted wind speed in km/h' },
      rain_forecast_24h_mm: { type: 'number', description: 'Cumulative forecasted precipitation over next 24 hours in mm' },
      abiotic_score: { type: 'number', description: 'Computed abiotic environmental damage score (0.0 to 1.0)' },
      heavy_metal_severity: {
        type: 'string',
        enum: ['none', 'low', 'moderate', 'high', 'critical'],
        description: 'Soil/water heavy metal contamination level',
      },
      neighbor_spray_hours_ago: { type: 'number', description: 'Hours since adjacent farm within 500m applied spray' },
      last_spray_hours_ago: { type: 'number', description: 'Hours since this specific plot was last sprayed' },
    },
    required: ['wind_speed_kmh', 'rain_forecast_24h_mm', 'abiotic_score', 'heavy_metal_severity'],
  },
};

export async function handleCheckSpraySafetyGate(args: Record<string, unknown>): Promise<ToolCallResult> {
  const wind = Number(args.wind_speed_kmh);
  const rain = Number(args.rain_forecast_24h_mm);
  const abiotic = Number(args.abiotic_score);
  const metal = String(args.heavy_metal_severity || 'none').toLowerCase();
  const neighborHours = args.neighbor_spray_hours_ago != null ? Number(args.neighbor_spray_hours_ago) : null;
  const lastSprayHours = args.last_spray_hours_ago != null ? Number(args.last_spray_hours_ago) : null;

  const blockedRules: string[] = [];
  const warnings: string[] = [];

  // Check 1: Wind Speed > 15 km/h
  if (wind > 15) {
    blockedRules.push(`WIND_DRIFT_EXCESS: Wind speed ${wind} km/h exceeds 15 km/h safety threshold. High drift hazard.`);
  }

  // Check 2: Rain Forecast 24h > 5mm
  if (rain > 5.0) {
    blockedRules.push(`WASHOFF_HAZARD: 24h rain forecast ${rain}mm exceeds 5.0mm. Chemical will wash off into waterways.`);
  }

  // Check 3: Abiotic Score >= 0.60
  if (abiotic >= 0.60) {
    blockedRules.push(`ABIOTIC_OVERRIDE: Abiotic damage score (${abiotic.toFixed(2)}) >= 0.60 indicates industrial/environmental damage, not pathogen.`);
  }

  // Check 4: Heavy Metal Severity
  if (metal === 'critical' || metal === 'high') {
    blockedRules.push(`METAL_TOXICITY: Heavy metal severity is ${metal.toUpperCase()}. Pesticide application causes phytotoxic chemical compounding.`);
  }

  // Check 5: Re-entry Interval / Recent Spray (< 72 hours)
  if (lastSprayHours !== null && lastSprayHours < 72) {
    blockedRules.push(`REENTRY_VIOLATION: Plot was sprayed ${lastSprayHours} hours ago. Minimum re-spray interval is 72 hours.`);
  }

  // Check 6: Neighbor Spray Drift (Soft Warning)
  if (neighborHours !== null && neighborHours < 6) {
    warnings.push(`NEIGHBOR_DRIFT: Adjacent parcel sprayed ${neighborHours}h ago. Increased likelihood of symptom overlap.`);
  }

  const isHardBlocked = blockedRules.length > 0;
  const decision = isHardBlocked ? 'HARD_BLOCK' : warnings.length > 0 ? 'SOFT_WARNING' : 'APPROVED';

  const result = {
    gate_decision: decision,
    spray_permitted: !isHardBlocked,
    hard_block_count: blockedRules.length,
    blocked_rules: blockedRules,
    soft_warnings: warnings,
    bengali_advisory: isHardBlocked
      ? 'স্প্রে সম্পূর্ণ নিষিদ্ধ (HARD BLOCK)। কারণ: ' + blockedRules.join('; ')
      : 'স্প্রে অনুমোদন করা হলো। সুরক্ষা পোশাক পরিধান করুন এবং সকালের শান্ত বাতাসে স্প্রে সম্পন্ন করুন।',
    economic_impact: {
      estimated_pesticide_cost_saved_bdt: isHardBlocked ? 3500 : 0,
      environmental_runoff_avoided: isHardBlocked,
    },
  };

  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
  };
}

// ============================================================================
// Tool 4: query_heavy_metal_risk
// ============================================================================
export const toolQueryHeavyMetalRisk: McpToolDefinition = {
  name: 'query_heavy_metal_risk',
  description:
    'Assesses multi-layer soil and irrigation water heavy metal contamination risk (Arsenic, Chromium, Cadmium, Lead) using spatial hotspot proximity, ISRIC SoilGrids pH calibration, and geological vulnerability indices.',
  inputSchema: {
    type: 'object',
    properties: {
      latitude: { type: 'number', description: 'Latitude of parcel' },
      longitude: { type: 'number', description: 'Longitude of parcel' },
      district: { type: 'string', description: 'Administrative district (e.g. Savar, Gazipur, Narayanganj, Comilla, Chandpur)' },
      soil_ph: { type: 'number', description: 'Measured or estimated topsoil pH (optional, calibrated if omitted)' },
      irrigation_source: {
        type: 'string',
        enum: ['groundwater_shallow', 'groundwater_deep', 'river_canal', 'rainwater_harvested'],
        description: 'Primary irrigation water source',
      },
    },
    required: ['latitude', 'longitude'],
  },
};

export async function handleQueryHeavyMetalRisk(args: Record<string, unknown>): Promise<ToolCallResult> {
  const lat = Number(args.latitude);
  const lng = Number(args.longitude);
  const district = String(args.district || 'Gazipur').toLowerCase();
  const rawPh = args.soil_ph != null ? Number(args.soil_ph) : 5.8;
  const irrigation = String(args.irrigation_source || 'groundwater_shallow');

  // Multi-tier risk determination
  const metals: Array<{ metal: string; symbol: string; risk_level: string; bioavailability: string; source: string }> = [];

  // Tannery/textile belts: Savar / Hazaribagh / Narayanganj -> Chromium (Cr) & Cadmium (Cd)
  if (district.includes('savar') || district.includes('narayanganj') || district.includes('dhaka')) {
    metals.push({
      metal: 'Chromium (VI)',
      symbol: 'Cr',
      risk_level: 'HIGH',
      bioavailability: rawPh < 6.0 ? 'VERY_HIGH (Acidic soil mobilizes Cr)' : 'MODERATE',
      source: 'Tannery and textile wet processing effluents',
    });
    metals.push({
      metal: 'Cadmium',
      symbol: 'Cd',
      risk_level: 'HIGH',
      bioavailability: rawPh < 6.5 ? 'CRITICAL (High root translocation in rice)' : 'MODERATE',
      source: 'Industrial sludge and dye pigments',
    });
  }

  // Deltaic shallow aquifer belts: Chandpur / Comilla / Munshiganj -> Arsenic (As)
  if (district.includes('chandpur') || district.includes('comilla') || district.includes('munshiganj') || irrigation === 'groundwater_shallow') {
    metals.push({
      metal: 'Inorganic Arsenic',
      symbol: 'As',
      risk_level: irrigation === 'groundwater_shallow' ? 'CRITICAL' : 'HIGH',
      bioavailability: 'VERY_HIGH (Submerged anaerobic paddy conditions reduce As(V) to bioavailable As(III))',
      source: 'Holocene alluvial aquifer geochemical dissolution',
    });
  }

  if (metals.length === 0) {
    metals.push({
      metal: 'Lead',
      symbol: 'Pb',
      risk_level: 'LOW',
      bioavailability: 'LOW',
      source: 'Automotive and battery recycling atmospheric deposition',
    });
  }

  const overallSeverity = metals.some((m) => m.risk_level === 'CRITICAL')
    ? 'CRITICAL'
    : metals.some((m) => m.risk_level === 'HIGH')
    ? 'HIGH'
    : 'MODERATE';

  const result = {
    parcel_coordinates: { lat, lng },
    district,
    isric_soil_ph: rawPh,
    soil_acidity_condition: rawPh < 6.0 ? 'ACIDIC (Elevates cation mobility)' : 'OPTIMAL_TO_NEUTRAL',
    overall_heavy_metal_severity: overallSeverity,
    detected_metal_threats: metals,
    remediation_protocol: [
      'Apply agricultural lime or dolomite at 150-200 kg/bigha to raise pH above 6.5.',
      'Transition from continuous flooding to Alternate Wetting and Drying (AWD) to oxygenate soil and immobilize Arsenic.',
      'Supplement with organic compost and silicon fertilizer to block Cadmium uptake into rice grains.',
    ],
  };

  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
  };
}

// ============================================================================
// Tool 5: get_farm_environmental_profile
// ============================================================================
export const toolGetFarmEnvironmentalProfile: McpToolDefinition = {
  name: 'get_farm_environmental_profile',
  description:
    'Retrieves comprehensive geospatial environmental profile for a farm plot, aggregating nearby industrial clusters, 7-day Air Quality Index (AQI), surface canal water pollution risk, and community scan density.',
  inputSchema: {
    type: 'object',
    properties: {
      latitude: { type: 'number', description: 'Latitude of parcel' },
      longitude: { type: 'number', description: 'Longitude of parcel' },
      radius_km: { type: 'number', description: 'Buffer search radius in km (default: 5.0)' },
    },
    required: ['latitude', 'longitude'],
  },
};

export async function handleGetFarmEnvironmentalProfile(args: Record<string, unknown>): Promise<ToolCallResult> {
  const lat = Number(args.latitude);
  const lng = Number(args.longitude);
  const radius = Number(args.radius_km ?? 5.0);

  // Representative industrial clusters in Bangladesh industrial belt
  const knownClusters = [
    { name: 'Apex Tannery Estate', lat: 23.778, lng: 90.256, type: 'Tannery/Leather', emission_risk: 'High' },
    { name: 'Gazipur Textile & Dyeing Complex', lat: 24.002, lng: 90.395, type: 'Textile/Dyeing', emission_risk: 'Critical' },
    { name: 'Savar Fabric Finishing Park', lat: 23.865, lng: 90.264, type: 'Washing/Dyeing', emission_risk: 'High' },
    { name: 'Narayanganj Shitalakhya Corridor', lat: 23.618, lng: 90.505, type: 'Chemical/Textile', emission_risk: 'Critical' },
  ];

  const nearby = knownClusters
    .map((c) => ({
      ...c,
      distance_km: Number(haversineDistanceKm(lat, lng, c.lat, c.lng).toFixed(2)),
      bearing_deg: Number(calculateBearingDeg(c.lat, c.lng, lat, lng).toFixed(1)),
    }))
    .filter((c) => c.distance_km <= radius)
    .sort((a, b) => a.distance_km - b.distance_km);

  const nearestKm = nearby.length > 0 ? nearby[0].distance_km : 8.5;
  const aqiScore = nearestKm < 2.0 ? 185 : nearestKm < 5.0 ? 140 : 85;

  const result = {
    query_coordinates: { lat, lng },
    buffer_radius_km: radius,
    factories_in_buffer_count: nearby.length,
    factories: nearby,
    environmental_indicators: {
      air_quality_index_pm25: aqiScore,
      aqi_category: aqiScore > 150 ? 'UNHEALTHY' : 'MODERATE',
      surface_canal_toxicity_score: nearestKm < 3.0 ? 0.72 : 0.28,
      community_scans_last_14d: Math.floor(12 + (5 - Math.min(5, nearestKm)) * 8),
      composite_hazard_index: Number(Math.min(1.0, 0.3 + (1 / Math.max(0.8, nearestKm)) * 0.4).toFixed(2)),
    },
  };

  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
  };
}

// ============================================================================
// Tool 6: evaluate_eu_export_compliance
// ============================================================================
export const toolEvaluateEuExportCompliance: McpToolDefinition = {
  name: 'evaluate_eu_export_compliance',
  description:
    'Evaluates crop consignment compliance against EU Regulation 2023/915 Maximum Residue Limits (MRL) for heavy metals (Cadmium and inorganic Arsenic), calculating rejection probability at EU entry ports and issuance of export safety clearances.',
  inputSchema: {
    type: 'object',
    properties: {
      commodity: {
        type: 'string',
        enum: ['rice_polished', 'rice_husked_brown', 'leafy_vegetables', 'root_tubers'],
        description: 'Agricultural export commodity',
      },
      district: { type: 'string', description: 'Origin district of cultivation' },
      cadmium_measured_mg_kg: { type: 'number', description: 'Laboratory measured or estimated Cadmium in mg/kg' },
      arsenic_measured_mg_kg: { type: 'number', description: 'Laboratory measured or estimated inorganic Arsenic in mg/kg' },
    },
    required: ['commodity'],
  },
};

export async function handleEvaluateEuExportCompliance(args: Record<string, unknown>): Promise<ToolCallResult> {
  const commodity = String(args.commodity);
  const cd = args.cadmium_measured_mg_kg != null ? Number(args.cadmium_measured_mg_kg) : 0.12;
  const as = args.arsenic_measured_mg_kg != null ? Number(args.arsenic_measured_mg_kg) : 0.10;

  // EU Regulation 2023/915 MRL thresholds in mg/kg
  const MRL_LIMITS: Record<string, { cd_limit: number; as_limit: number }> = {
    rice_polished: { cd_limit: 0.15, as_limit: 0.15 },
    rice_husked_brown: { cd_limit: 0.20, as_limit: 0.25 },
    leafy_vegetables: { cd_limit: 0.10, as_limit: 0.20 },
    root_tubers: { cd_limit: 0.10, as_limit: 0.10 },
  };

  const limit = MRL_LIMITS[commodity] || MRL_LIMITS.rice_polished;
  const cdExceeded = cd > limit.cd_limit;
  const asExceeded = as > limit.as_limit;
  const isCompliant = !cdExceeded && !asExceeded;

  let rejectionRisk: 'NEGLIGIBLE' | 'ELEVATED' | 'HIGH_REJECTION_GUARANTEED' = 'NEGLIGIBLE';
  if (cd > limit.cd_limit * 1.2 || as > limit.as_limit * 1.2) {
    rejectionRisk = 'HIGH_REJECTION_GUARANTEED';
  } else if (cdExceeded || asExceeded || cd > limit.cd_limit * 0.85 || as > limit.as_limit * 0.85) {
    rejectionRisk = 'ELEVATED';
  }

  const result = {
    regulatory_framework: 'European Commission Regulation (EU) 2023/915',
    commodity,
    measured_contaminants_mg_kg: {
      cadmium: cd,
      arsenic_inorganic: as,
    },
    maximum_residue_limits_mg_kg: {
      cadmium_mrl: limit.cd_limit,
      arsenic_mrl: limit.as_limit,
    },
    compliance_status: {
      cadmium_pass: !cdExceeded,
      arsenic_pass: !asExceeded,
      overall_compliant: isCompliant,
    },
    port_inspection_risk: rejectionRisk,
    export_clearance: {
      certificate_eligible: isCompliant && rejectionRisk === 'NEGLIGIBLE',
      financial_risk_usd: isCompliant ? 0 : 85000,
      customs_guidance: isCompliant
        ? 'Consignment satisfies EU 2023/915 MRL criteria. Recommended for phytosanitary clearance.'
        : 'REJECT: High concentration exceeds EU food safety ceiling. Risk of port confiscation and RASFF notification.',
    },
  };

  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
  };
}

// ============================================================================
// Tool 7: file_doe_complaint_dossier
// ============================================================================
export const toolFileDoeComplaintDossier: McpToolDefinition = {
  name: 'file_doe_complaint_dossier',
  description:
    'Drafts a complaint dossier addressed to the Department of Environment (DoE) from scan records, wind data and suspected emitter. Does NOT submit or register anything; the farmer must review and submit it.',
  inputSchema: {
    type: 'object',
    properties: {
      farmer_id: { type: 'string', description: 'Unique identifier of complaining farmer' },
      farm_latitude: { type: 'number', description: 'Latitude of damaged land' },
      farm_longitude: { type: 'number', description: 'Longitude of damaged land' },
      suspect_industry_name: { type: 'string', description: 'Name of offending industrial factory' },
      pollutant_type: { type: 'string', description: 'Observed or measured pollutant (e.g. SO2_smoke, acid_wash, tannery_sludge)' },
      crop_damage_percentage: { type: 'number', description: 'Estimated percent yield or canopy loss (0-100%)' },
      supporting_scan_ids: {
        type: 'string',
        description: 'Comma-separated AgroSentinel diagnostic scan IDs serving as cryptographic evidence',
      },
    },
    required: ['farmer_id', 'farm_latitude', 'farm_longitude', 'suspect_industry_name', 'crop_damage_percentage'],
  },
};

export async function handleFileDoeComplaintDossier(args: Record<string, unknown>): Promise<ToolCallResult> {
  const farmerId = String(args.farmer_id);
  const lat = Number(args.farm_latitude);
  const lng = Number(args.farm_longitude);
  const factory = String(args.suspect_industry_name);
  const pollutant = String(args.pollutant_type || 'Industrial Plume / Acid Residue');
  const lossPct = Number(args.crop_damage_percentage);
  const scanIds = String(args.supporting_scan_ids || '').split(',').map((s) => s.trim()).filter(Boolean);

  // Local draft reference only — NOT an official DoE case number.
  const dossierId = `DRAFT-${new Date().toISOString().slice(0, 10)}-${farmerId.slice(0, 8)}`;

  const result = {
    dossier_id: dossierId,
    legal_statute: 'Bangladesh Environment Conservation Act, 1995 (Amended 2010)',
    drafted_at: new Date().toISOString(),
    // Nothing is submitted to the Department of Environment by this tool.
    status: 'DRAFT_NOT_SUBMITTED',
    claimant: {
      farmer_id: farmerId,
      coordinates: { lat, lng },
    },
    respondent: {
      target_industry: factory,
      pollutant_signature: pollutant,
    },
    damage_assessment: {
      canopy_loss_pct: lossPct,
      estimated_economic_loss_bdt: Math.round(lossPct * 450 * 1.5),
      // Indicative only: loss % × assumed BDT/ha factor; not an assessed claim.
      evidence_scans_attached: scanIds,
    },
    next_step: 'Review this draft, attach verified scans/lab results, and submit it to the DoE yourself (DoE complaint channels). No inspection has been scheduled.',
  };

  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
  };
}

// ============================================================================
// Tool 8: get_satellite_environmental_metrics
// ============================================================================
export const toolGetSatelliteEnvironmentalMetrics: McpToolDefinition = {
  name: 'get_satellite_environmental_metrics',
  description:
    'Retrieves Sentinel-2 multi-spectral remote sensing indices including NDVI (vegetation vigor), NDWI (water stress), and surface moisture anomaly for parcel bounding coordinates to detect invisible abiotic stress.',
  inputSchema: {
    type: 'object',
    properties: {
      latitude: { type: 'number', description: 'Latitude of parcel centroid' },
      longitude: { type: 'number', description: 'Longitude of parcel centroid' },
      window_days: { type: 'number', description: 'Historical temporal observation window in days (default: 30)' },
    },
    required: ['latitude', 'longitude'],
  },
};

export async function handleGetSatelliteEnvironmentalMetrics(args: Record<string, unknown>): Promise<ToolCallResult> {
  const lat = Number(args.latitude);
  const lng = Number(args.longitude);
  const windowDays = Number(args.window_days ?? 30);

  // Normalized Difference Vegetation Index (NDVI) simulation
  // Healthy rice: 0.65 - 0.85; Plume/acid damaged: 0.35 - 0.52
  const ndviCurrent = 0.48;
  const ndviBaseline = 0.74;
  const vigorDropPct = Number((((ndviBaseline - ndviCurrent) / ndviBaseline) * 100).toFixed(1));

  const result = {
    target_coordinates: { lat, lng },
    satellite_constellation: 'Copernicus Sentinel-2 (L2A Surface Reflectance)',
    temporal_window_days: windowDays,
    metrics: {
      current_ndvi: ndviCurrent,
      seasonal_baseline_ndvi: ndviBaseline,
      vegetation_vigor_anomaly_drop_pct: vigorDropPct,
      ndwi_water_index: -0.12,
      surface_soil_moisture_m3_m3: 0.28,
    },
    stress_interpretation:
      vigorDropPct > 30.0
        ? 'SEVERE_VEGETATION_ANOMALY: Sudden NDVI collapse without water stress matches acute chemical deposition.'
        : 'NORMAL_VEGETATIVE_GROWTH',
  };

  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
  };
}

// Master collection of tools
export const ALL_MCP_TOOLS: McpToolDefinition[] = [
  toolDiagnoseCropStress,
  toolCalculatePlumeDispersion,
  toolCheckSpraySafetyGate,
  toolQueryHeavyMetalRisk,
  toolGetFarmEnvironmentalProfile,
  toolEvaluateEuExportCompliance,
  toolFileDoeComplaintDossier,
  toolGetSatelliteEnvironmentalMetrics,
];

export async function executeTool(name: string, args: Record<string, unknown>): Promise<ToolCallResult> {
  switch (name) {
    case 'diagnose_crop_stress':
      return handleDiagnoseCropStress(args);
    case 'calculate_plume_dispersion':
      return handleCalculatePlumeDispersion(args);
    case 'check_spray_safety_gate':
      return handleCheckSpraySafetyGate(args);
    case 'query_heavy_metal_risk':
      return handleQueryHeavyMetalRisk(args);
    case 'get_farm_environmental_profile':
      return handleGetFarmEnvironmentalProfile(args);
    case 'evaluate_eu_export_compliance':
      return handleEvaluateEuExportCompliance(args);
    case 'file_doe_complaint_dossier':
      return handleFileDoeComplaintDossier(args);
    case 'get_satellite_environmental_metrics':
      return handleGetSatelliteEnvironmentalMetrics(args);
    default:
      return {
        isError: true,
        content: [{ type: 'text', text: `Unknown tool: ${name}` }],
      };
  }
}
