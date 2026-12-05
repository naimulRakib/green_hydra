import type { McpResourceDefinition } from './types';

export const ALL_MCP_RESOURCES: McpResourceDefinition[] = [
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

export async function readResource(uri: string): Promise<{ contents: Array<{ uri: string; mimeType: string; text: string }> }> {
  switch (uri) {
    case 'agrosentinel://standards/eu-mrl-2023-915': {
      const data = {
        regulation: 'Regulation (EU) 2023/915 of 25 April 2023',
        description: 'Maximum levels for certain contaminants in foodstuffs',
        effective_date: '2023-05-25',
        limits: [
          { commodity: 'rice_polished', contaminant: 'Cadmium (Cd)', max_mg_kg: 0.15 },
          { commodity: 'rice_polished', contaminant: 'Inorganic Arsenic (As)', max_mg_kg: 0.15 },
          { commodity: 'rice_husked_brown', contaminant: 'Cadmium (Cd)', max_mg_kg: 0.20 },
          { commodity: 'rice_husked_brown', contaminant: 'Inorganic Arsenic (As)', max_mg_kg: 0.25 },
          { commodity: 'leafy_vegetables', contaminant: 'Cadmium (Cd)', max_mg_kg: 0.10 },
          { commodity: 'root_tubers', contaminant: 'Cadmium (Cd)', max_mg_kg: 0.10 },
          { commodity: 'root_tubers', contaminant: 'Inorganic Arsenic (As)', max_mg_kg: 0.10 },
        ],
        enforcement_actions: 'Immediate RASFF border notification, consignment seizure, or mandatory destruction at EU port of entry.',
      };
      return {
        contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }],
      };
    }

    case 'agrosentinel://protocols/safety-gate-rules': {
      const data = {
        protocol: 'Deterministic Spray Safety Gate V2',
        objective: 'Zero unnecessary pesticide application in abiotic/industrial crop damage',
        gates: [
          { step: 1, parameter: 'wind_speed_10m', threshold: '> 15 km/h', action: 'HARD_BLOCK', reason: 'High drift hazard onto waterways and non-target crops' },
          { step: 2, parameter: 'rain_forecast_24h', threshold: '> 5.0 mm', action: 'HARD_BLOCK', reason: 'Washoff hazard into aquatic ecosystems with zero plant uptake' },
          { step: 3, parameter: 'abiotic_damage_score', threshold: '>= 0.60', action: 'HARD_BLOCK', reason: 'Abiotic industrial stress cannot be mitigated with pesticides' },
          { step: 4, parameter: 'heavy_metal_severity', threshold: 'critical | high', action: 'HARD_BLOCK', reason: 'Chemical spray compounds phytotoxicity in heavy metal soils' },
          { step: 5, parameter: 'reentry_interval', threshold: '< 72 hours', action: 'HARD_BLOCK', reason: 'Prevents chemical over-saturation on active foliage' },
          { step: 6, parameter: 'neighbor_spray_event', threshold: '< 500m & < 6 hours', action: 'SOFT_WARNING', reason: 'Advisory alert for potential cross-farm drift symptoms' },
        ],
      };
      return {
        contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }],
      };
    }

    case 'agrosentinel://factories/bangladesh-clusters': {
      const data = {
        inventory_version: '2026.1-postgis',
        clusters: [
          {
            cluster_id: 'cluster-gazipur-textile',
            name: 'Gazipur Dyeing & Textile Zone',
            lat: 24.002,
            lng: 90.395,
            primary_effluents: ['SO2', 'Sulfuric acid aerosols', 'Azo dye effluents'],
            estimated_active_units: 340,
          },
          {
            cluster_id: 'cluster-savar-tannery',
            name: 'Hemayetpur Savar Tannery Industrial Estate',
            lat: 23.778,
            lng: 90.256,
            primary_effluents: ['Chromium (VI)', 'Hydrogen Sulfide', 'Sodium Sulfide sludge'],
            estimated_active_units: 155,
          },
          {
            cluster_id: 'cluster-narayanganj-shitalakhya',
            name: 'Narayanganj Shitalakhya Industrial Corridor',
            lat: 23.618,
            lng: 90.505,
            primary_effluents: ['Cadmium', 'Lead', 'Heavy metal dye discharge'],
            estimated_active_units: 420,
          },
        ],
      };
      return {
        contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }],
      };
    }

    default:
      throw new Error(`Resource not found: ${uri}`);
  }
}
