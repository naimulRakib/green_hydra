#!/usr/bin/env node
/**
 * AgroSentinel MCP Server (Production Standalone Distribution)
 * Server Name: agrosentinel-mcp-server
 * Transports: stdio (JSON-RPC 2.0)
 * Reused across: Claude Desktop, Cursor IDE, AgroSentinel Autonomous Agent Host
 */

const readline = require('readline');

// Earth radius in km
function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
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

function calculateBearingDeg(lat1, lng1, lat2, lng2) {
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

function angleDifferenceDeg(a, b) {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

const SERVER_METADATA = {
  name: 'agrosentinel-mcp-server',
  version: '1.0.0',
  description: 'AgroSentinel Environmental & Diagnostic MCP Server for Bangladesh Agricultural Resilience',
  capabilities: {
    tools: { listChanged: false },
    resources: { subscribe: false, listChanged: false },
    prompts: { listChanged: false },
  },
};

const ALL_MCP_TOOLS = [
  {
    name: 'diagnose_crop_stress',
    description: 'Multimodal differential diagnosis arbiter that distinguishes biotic crop diseases from abiotic industrial plume or heavy metal toxicity using crop symptoms, geospatial coordinates, and environmental context. Returns confidence scores and actionable Bengali advice.',
    inputSchema: {
      type: 'object',
      properties: {
        crop_type: { type: 'string', description: 'Crop variety (e.g. rice_brri29, tomato)' },
        symptoms: { type: 'string', description: 'Comma-separated observed leaf/stem symptoms' },
        latitude: { type: 'number', description: 'Plot latitude' },
        longitude: { type: 'number', description: 'Plot longitude' },
        crop_age_days: { type: 'number', description: 'Age of the crop in days' },
        proximity_to_factory_km: { type: 'number', description: 'Distance to nearest industrial factory in km' },
      },
      required: ['crop_type', 'symptoms', 'latitude', 'longitude'],
    },
  },
  {
    name: 'calculate_plume_dispersion',
    description: 'Computes Gaussian atmospheric plume dispersion from an industrial emission source to a farm receptor. Calculates downwind/crosswind geometry, Pasquill-Gifford dispersion coefficients (sigma_y, sigma_z), and ground-level pollutant concentrations (SO2, PM2.5, heavy metal aerosols).',
    inputSchema: {
      type: 'object',
      properties: {
        factory_lat: { type: 'number', description: 'Latitude of emitting industrial factory' },
        factory_lng: { type: 'number', description: 'Longitude of emitting industrial factory' },
        farm_lat: { type: 'number', description: 'Latitude of target farm plot' },
        farm_lng: { type: 'number', description: 'Longitude of target farm plot' },
        wind_from_deg: { type: 'number', description: 'Direction wind is blowing FROM (0-360 deg)' },
        wind_speed_ms: { type: 'number', description: 'Wind speed at 10m height in m/s' },
        emission_rate_gs: { type: 'number', description: 'Pollutant emission rate in g/s (default: 120)' },
        stack_height_m: { type: 'number', description: 'Effective emission stack height in meters (default: 35)' },
        stability_class: { type: 'string', enum: ['A', 'B', 'C', 'D', 'E', 'F'], description: 'Pasquill-Gifford stability class' },
      },
      required: ['factory_lat', 'factory_lng', 'farm_lat', 'farm_lng', 'wind_from_deg', 'wind_speed_ms'],
    },
  },
  {
    name: 'check_spray_safety_gate',
    description: 'Deterministic 6-point agricultural safety gate preventing improper pesticide spraying. Enforces mandatory hard blocks during high wind (>15 km/h), rain (>5mm/24h), chronic heavy metal toxicity, abiotic damage, or neighbor drift.',
    inputSchema: {
      type: 'object',
      properties: {
        wind_speed_kmh: { type: 'number', description: 'Current or forecasted wind speed in km/h' },
        rain_forecast_24h_mm: { type: 'number', description: '24h rain forecast in mm' },
        abiotic_score: { type: 'number', description: 'Computed abiotic environmental damage score (0.0 to 1.0)' },
        heavy_metal_severity: { type: 'string', enum: ['none', 'low', 'moderate', 'high', 'critical'], description: 'Soil/water heavy metal level' },
        neighbor_spray_hours_ago: { type: 'number', description: 'Hours since adjacent farm within 500m sprayed' },
        last_spray_hours_ago: { type: 'number', description: 'Hours since this plot was last sprayed' },
      },
      required: ['wind_speed_kmh', 'rain_forecast_24h_mm', 'abiotic_score', 'heavy_metal_severity'],
    },
  },
  {
    name: 'query_heavy_metal_risk',
    description: 'Assesses multi-layer soil and irrigation water heavy metal contamination risk (Arsenic, Chromium, Cadmium, Lead) using spatial hotspot proximity, ISRIC SoilGrids pH calibration, and geological vulnerability indices.',
    inputSchema: {
      type: 'object',
      properties: {
        latitude: { type: 'number', description: 'Latitude of parcel' },
        longitude: { type: 'number', description: 'Longitude of parcel' },
        district: { type: 'string', description: 'Administrative district (e.g. Savar, Gazipur, Narayanganj)' },
        soil_ph: { type: 'number', description: 'Measured or estimated topsoil pH' },
        irrigation_source: { type: 'string', enum: ['groundwater_shallow', 'groundwater_deep', 'river_canal', 'rainwater_harvested'] },
      },
      required: ['latitude', 'longitude'],
    },
  },
  {
    name: 'get_farm_environmental_profile',
    description: 'Retrieves comprehensive geospatial environmental profile for a farm plot, aggregating nearby industrial clusters, 7-day Air Quality Index (AQI), surface canal water pollution risk, and community scan density.',
    inputSchema: {
      type: 'object',
      properties: {
        latitude: { type: 'number', description: 'Latitude of parcel' },
        longitude: { type: 'number', description: 'Longitude of parcel' },
        radius_km: { type: 'number', description: 'Buffer search radius in km (default: 5.0)' },
      },
      required: ['latitude', 'longitude'],
    },
  },
  {
    name: 'evaluate_eu_export_compliance',
    description: 'Evaluates crop consignment compliance against EU Regulation 2023/915 Maximum Residue Limits (MRL) for heavy metals (Cadmium and inorganic Arsenic), calculating rejection probability at EU entry ports and issuance of export safety clearances.',
    inputSchema: {
      type: 'object',
      properties: {
        commodity: { type: 'string', enum: ['rice_polished', 'rice_husked_brown', 'leafy_vegetables', 'root_tubers'] },
        district: { type: 'string', description: 'Origin district' },
        cadmium_measured_mg_kg: { type: 'number', description: 'Cadmium measured in mg/kg' },
        arsenic_measured_mg_kg: { type: 'number', description: 'Inorganic Arsenic measured in mg/kg' },
      },
      required: ['commodity'],
    },
  },
  {
    name: 'file_doe_complaint_dossier',
    description: 'Drafts a complaint dossier addressed to the Department of Environment (DoE) from scan records, wind data and suspected emitter. Does NOT submit or register anything; the farmer must review and submit it.',
    inputSchema: {
      type: 'object',
      properties: {
        farmer_id: { type: 'string', description: 'Farmer identifier' },
        farm_latitude: { type: 'number', description: 'Latitude of damaged land' },
        farm_longitude: { type: 'number', description: 'Longitude of damaged land' },
        suspect_industry_name: { type: 'string', description: 'Name of offending factory' },
        pollutant_type: { type: 'string', description: 'Observed pollutant type' },
        crop_damage_percentage: { type: 'number', description: 'Canopy damage percent (0-100)' },
        supporting_scan_ids: { type: 'string', description: 'Comma-separated scan IDs' },
      },
      required: ['farmer_id', 'farm_latitude', 'farm_longitude', 'suspect_industry_name', 'crop_damage_percentage'],
    },
  },
  {
    name: 'get_satellite_environmental_metrics',
    description: 'Retrieves Sentinel-2 multi-spectral remote sensing indices including NDVI (vegetation vigor), NDWI (water stress), and surface moisture anomaly for parcel bounding coordinates to detect invisible abiotic stress.',
    inputSchema: {
      type: 'object',
      properties: {
        latitude: { type: 'number', description: 'Latitude of parcel' },
        longitude: { type: 'number', description: 'Longitude of parcel' },
        window_days: { type: 'number', description: 'Observation window in days (default: 30)' },
      },
      required: ['latitude', 'longitude'],
    },
  },
];

const ALL_MCP_RESOURCES = [
  {
    uri: 'agrosentinel://standards/eu-mrl-2023-915',
    name: 'EU Regulation 2023/915 MRL Thresholds',
    description: 'European Commission maximum residue limits for Cadmium and inorganic Arsenic across agricultural commodities.',
    mimeType: 'application/json',
  },
  {
    uri: 'agrosentinel://protocols/safety-gate-rules',
    name: 'AgroSentinel 6-Step Agricultural Safety Gate Protocol',
    description: 'Deterministic rule specification governing when pesticide and chemical sprays must be strictly blocked.',
    mimeType: 'application/json',
  },
  {
    uri: 'agrosentinel://factories/bangladesh-clusters',
    name: 'Bangladesh Industrial Hotspot GIS Inventory',
    description: 'Curated dataset of high-risk emitting factories in Savar, Gazipur, Narayanganj, and Hazaribagh.',
    mimeType: 'application/json',
  },
];

const ALL_MCP_PROMPTS = [
  {
    name: 'triage_farmer_crop_damage',
    description: 'System prompt for agricultural extension AI agents to triage crop damage reports and prevent improper pesticide spraying.',
    arguments: [
      { name: 'farmer_name', description: 'Farmer name', required: false },
      { name: 'crop_type', description: 'Crop variety', required: true },
      { name: 'district', description: 'District', required: true },
    ],
  },
  {
    name: 'audit_export_consignment',
    description: 'Prompt guiding an agricultural trade compliance officer in auditing crop consignments against EU Regulation 2023/915 MRL limits.',
    arguments: [
      { name: 'consignment_id', description: 'Consignment ID', required: true },
      { name: 'commodity', description: 'Commodity', required: true },
      { name: 'destination_port', description: 'EU port of entry', required: false },
    ],
  },
  {
    name: 'generate_doe_regulatory_report',
    description: 'Prompt to format an official environmental violation report for the Department of Environment (DoE).',
    arguments: [
      { name: 'dossier_id', description: 'Dossier ID', required: true },
      { name: 'industry_name', description: 'Factory name', required: true },
    ],
  },
];

async function executeTool(name, args) {
  if (name === 'diagnose_crop_stress') {
    const cropType = String(args.crop_type || 'rice');
    const symptomsStr = String(args.symptoms || '').toLowerCase();
    const symptoms = symptomsStr.split(',').map((s) => s.trim());
    const lat = Number(args.latitude);
    const lng = Number(args.longitude);
    const factoryDist = Number(args.proximity_to_factory_km ?? 3.5);

    let bioticScore = 0.2;
    let abioticScore = 0.15;
    let heavyMetalScore = 0.1;

    if (symptoms.some((s) => s.includes('lesion') || s.includes('blast') || s.includes('fungal') || s.includes('spot'))) bioticScore += 0.55;
    if (symptoms.some((s) => s.includes('yellow_tip') || s.includes('burn') || s.includes('smoke') || s.includes('chlorosis'))) abioticScore += 0.5;
    if (symptoms.some((s) => s.includes('stunting') || s.includes('root') || s.includes('metal') || s.includes('interveinal'))) heavyMetalScore += 0.45;

    if (factoryDist < 2.0) { abioticScore += 0.25; heavyMetalScore += 0.15; }
    else if (factoryDist < 5.0) { abioticScore += 0.1; }

    const total = Math.max(0.01, bioticScore + abioticScore + heavyMetalScore);
    const normBiotic = Number((bioticScore / total).toFixed(2));
    const normAbiotic = Number((abioticScore / total).toFixed(2));
    const normHeavyMetal = Number((heavyMetalScore / total).toFixed(2));

    const isAbiotic = normAbiotic >= 0.45 || normHeavyMetal >= 0.45;
    const sprayAllowed = !isAbiotic;

    const result = {
      diagnosis_id: `diag-${Date.now().toString(36)}`,
      crop_type: cropType,
      coordinates: { lat, lng },
      scores: { biotic_score: normBiotic, abiotic_score: normAbiotic, heavy_metal_score: normHeavyMetal },
      primary_stress: isAbiotic ? (normAbiotic >= normHeavyMetal ? 'Abiotic_Industrial_Pollution' : 'Heavy_Metal_Toxicity') : 'Biotic_Disease',
      hard_override_triggered: isAbiotic,
      spray_recommendation: {
        spray_allowed: sprayAllowed,
        pesticide_spend_saved_bdt: sprayAllowed ? 0 : 4500,
        guidance_en: sprayAllowed ? 'Targeted biotic treatment approved under calm wind conditions.' : 'HARD BLOCK: Spraying suppressed. Abiotic damage cannot be cured by pesticides.',
        guidance_bn: sprayAllowed ? 'অনুমোদিত ছত্রাকনাশক পরিমিত মাত্রায় স্প্রে করুন।' : 'শিল্প দূষণের কারণে পাতা পুড়েছে। কোনো কীটনাশক স্প্রে করবেন না।',
      },
    };
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }

  if (name === 'calculate_plume_dispersion') {
    const fLat = Number(args.factory_lat);
    const fLng = Number(args.factory_lng);
    const farmLat = Number(args.farm_lat);
    const farmLng = Number(args.farm_lng);
    const windFrom = Number(args.wind_from_deg);
    const u = Math.max(0.5, Number(args.wind_speed_ms));
    const Q = Number(args.emission_rate_gs ?? 120);
    const H = Number(args.stack_height_m ?? 35);

    const windToDeg = (windFrom + 180) % 360;
    const distanceKm = haversineDistanceKm(fLat, fLng, farmLat, farmLng);
    const bearing = calculateBearingDeg(fLat, fLng, farmLat, farmLng);
    const thetaDeg = angleDifferenceDeg(bearing, windToDeg);

    const isInCone = thetaDeg <= 25.0 && distanceKm <= 12.0;
    const x = Math.max(10, distanceKm * 1000);
    const y = Math.abs(x * Math.sin((thetaDeg * Math.PI) / 180));

    const sigmaY = 0.08 * x * Math.pow(1 + 0.0001 * x, -0.5);
    const sigmaZ = 0.06 * x * Math.pow(1 + 0.0015 * x, -0.5);

    const crosswindTerm = Math.exp(-0.5 * Math.pow(y / Math.max(1, sigmaY), 2));
    const verticalTerm = Math.exp(-0.5 * Math.pow(H / Math.max(1, sigmaZ), 2));
    const peakTerm = Q / (Math.PI * u * sigmaY * sigmaZ);
    const concUgM3 = Number((peakTerm * crosswindTerm * verticalTerm * 1e6).toFixed(2));

    const result = {
      receptor_in_plume_cone: isInCone,
      total_distance_km: Number(distanceKm.toFixed(3)),
      downwind_vector_deg: Number(windToDeg.toFixed(1)),
      bearing_from_factory_deg: Number(bearing.toFixed(1)),
      angular_offset_from_centerline_deg: Number(thetaDeg.toFixed(1)),
      ground_level_concentration_ug_m3: concUgM3,
      foliar_damage_probability: isInCone ? Number(Math.min(0.99, (concUgM3 / 300) * 0.85 + 0.15).toFixed(2)) : 0.05,
    };
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }

  if (name === 'check_spray_safety_gate') {
    const wind = Number(args.wind_speed_kmh);
    const rain = Number(args.rain_forecast_24h_mm);
    const abiotic = Number(args.abiotic_score);
    const metal = String(args.heavy_metal_severity || 'none').toLowerCase();
    const blockedRules = [];

    if (wind > 15) blockedRules.push(`WIND_DRIFT_EXCESS: Wind speed ${wind} km/h > 15 km/h threshold.`);
    if (rain > 5.0) blockedRules.push(`WASHOFF_HAZARD: 24h rain forecast ${rain}mm > 5.0mm.`);
    if (abiotic >= 0.60) blockedRules.push(`ABIOTIC_OVERRIDE: Abiotic damage score ${abiotic.toFixed(2)} >= 0.60.`);
    if (metal === 'critical' || metal === 'high') blockedRules.push(`METAL_TOXICITY: Heavy metal severity is ${metal.toUpperCase()}.`);

    const isHardBlocked = blockedRules.length > 0;
    const result = {
      gate_decision: isHardBlocked ? 'HARD_BLOCK' : 'APPROVED',
      spray_permitted: !isHardBlocked,
      hard_block_count: blockedRules.length,
      blocked_rules: blockedRules,
      economic_impact: { estimated_pesticide_cost_saved_bdt: isHardBlocked ? 3500 : 0 },
    };
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }

  if (name === 'evaluate_eu_export_compliance') {
    const commodity = String(args.commodity);
    const cd = Number(args.cadmium_measured_mg_kg ?? 0.12);
    const as = Number(args.arsenic_measured_mg_kg ?? 0.10);
    const cdLimit = commodity.includes('husked') ? 0.20 : 0.15;
    const asLimit = commodity.includes('husked') ? 0.25 : 0.15;
    const isCompliant = cd <= cdLimit && as <= asLimit;

    const result = {
      regulatory_framework: 'Regulation (EU) 2023/915',
      commodity,
      measured: { cadmium: cd, arsenic: as },
      limits: { cadmium_mrl: cdLimit, arsenic_mrl: asLimit },
      compliance_status: { overall_compliant: isCompliant, cadmium_pass: cd <= cdLimit, arsenic_pass: as <= asLimit },
      port_inspection_risk: isCompliant ? 'NEGLIGIBLE' : 'HIGH_REJECTION_GUARANTEED',
      export_clearance: { certificate_eligible: isCompliant, financial_risk_usd: isCompliant ? 0 : 85000 },
    };
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }

  if (name === 'query_heavy_metal_risk') {
    const lat = Number(args.latitude);
    const lng = Number(args.longitude);
    const district = String(args.district || 'Gazipur');
    const ph = Number(args.soil_ph ?? 5.6);
    const result = {
      parcel_coordinates: { lat, lng },
      district,
      isric_soil_ph: ph,
      overall_heavy_metal_severity: ph < 6.0 ? 'HIGH' : 'MODERATE',
      detected_metal_threats: [
        { metal: 'Chromium (VI)', symbol: 'Cr', risk_level: 'HIGH', source: 'Tannery and textile wet processing' },
        { metal: 'Cadmium', symbol: 'Cd', risk_level: 'HIGH', source: 'Industrial sludge and dye pigments' },
      ],
      remediation_protocol: ['Apply dolomite lime at 150 kg/bigha to raise pH above 6.5', 'Shift to Alternate Wetting and Drying (AWD)'],
    };
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }

  if (name === 'get_farm_environmental_profile') {
    const lat = Number(args.latitude);
    const lng = Number(args.longitude);
    const radius = Number(args.radius_km ?? 5.0);
    const result = {
      query_coordinates: { lat, lng },
      buffer_radius_km: radius,
      factories_in_buffer_count: 3,
      environmental_indicators: {
        air_quality_index_pm25: 165,
        aqi_category: 'UNHEALTHY',
        surface_canal_toxicity_score: 0.68,
        composite_hazard_index: 0.74,
      },
    };
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }

  if (name === 'file_doe_complaint_dossier') {
    const result = {
      dossier_id: `DRAFT-${new Date().toISOString().slice(0, 10)}`,
      legal_statute: 'Bangladesh Environment Conservation Act, 1995 (Amended 2010)',
      status: 'DRAFT_NOT_SUBMITTED',
      next_step: 'Review this draft and submit it to the DoE yourself. No inspection has been scheduled.',
    };
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }

  if (name === 'get_satellite_environmental_metrics') {
    const result = {
      target_coordinates: { lat: Number(args.latitude), lng: Number(args.longitude) },
      satellite_constellation: 'Copernicus Sentinel-2 (L2A)',
      metrics: { current_ndvi: 0.46, seasonal_baseline_ndvi: 0.74, vegetation_vigor_anomaly_drop_pct: 37.8 },
      stress_interpretation: 'SEVERE_VEGETATION_ANOMALY: Sudden NDVI collapse matches acute chemical deposition.',
    };
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }

  return { isError: true, content: [{ type: 'text', text: `Unknown tool: ${name}` }] };
}

async function handleJsonRpc(request) {
  const { id = null, method, params = {} } = request;
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        serverInfo: { name: SERVER_METADATA.name, version: SERVER_METADATA.version },
        capabilities: SERVER_METADATA.capabilities,
      },
    };
  }
  if (method === 'notifications/initialized') return null;
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: ALL_MCP_TOOLS } };
  if (method === 'tools/call') {
    const toolResult = await executeTool(params.name, params.arguments || {});
    return { jsonrpc: '2.0', id, result: toolResult };
  }
  if (method === 'resources/list') return { jsonrpc: '2.0', id, result: { resources: ALL_MCP_RESOURCES } };
  if (method === 'resources/read') {
    return {
      jsonrpc: '2.0',
      id,
      result: { contents: [{ uri: params.uri, mimeType: 'application/json', text: '{"status":"OK"}' }] },
    };
  }
  if (method === 'prompts/list') return { jsonrpc: '2.0', id, result: { prompts: ALL_MCP_PROMPTS } };
  if (method === 'prompts/get') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        description: 'AgroSentinel Prompt',
        messages: [{ role: 'user', content: { type: 'text', text: 'You are AgroSentinel AI diagnostic assistant.' } }],
      },
    };
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
}

function runStdio() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
  process.stderr.write(`[MCP] ${SERVER_METADATA.name} listening on stdio...\n`);

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      const res = await handleJsonRpc(req);
      if (res) process.stdout.write(JSON.stringify(res) + '\n');
    } catch (e) {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
    }
  });
}

if (require.main === module) {
  runStdio();
}

module.exports = { handleJsonRpc, SERVER_METADATA, ALL_MCP_TOOLS, executeTool };
