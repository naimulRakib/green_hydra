import type { McpPromptDefinition } from './types';

export const ALL_MCP_PROMPTS: McpPromptDefinition[] = [
  {
    name: 'triage_farmer_crop_damage',
    description: 'System prompt for agricultural extension AI agents to triage crop damage reports, distinguish biotic vs. abiotic symptoms, and prevent improper pesticide spraying.',
    arguments: [
      { name: 'farmer_name', description: 'Name of the farmer', required: false },
      { name: 'crop_type', description: 'Crop variety (e.g. rice, tomato)', required: true },
      { name: 'district', description: 'Bangladesh district location', required: true },
    ],
  },
  {
    name: 'audit_export_consignment',
    description: 'Prompt guiding an agricultural trade compliance officer in auditing crop consignments against EU Regulation 2023/915 MRL limits.',
    arguments: [
      { name: 'consignment_id', description: 'Shipment or container reference', required: true },
      { name: 'commodity', description: 'Crop product being exported', required: true },
      { name: 'destination_port', description: 'EU port of entry (e.g. Rotterdam, Hamburg)', required: false },
    ],
  },
  {
    name: 'generate_doe_regulatory_report',
    description: 'Prompt to format and structure an official environmental violation report for the Department of Environment (DoE).',
    arguments: [
      { name: 'dossier_id', description: 'Official dossier reference number', required: true },
      { name: 'industry_name', description: 'Name of the emitting factory', required: true },
    ],
  },
];

export async function getPrompt(name: string, args?: Record<string, unknown>): Promise<{
  description: string;
  messages: Array<{ role: 'user' | 'assistant'; content: { type: 'text'; text: string } }>;
}> {
  switch (name) {
    case 'triage_farmer_crop_damage': {
      const crop = args?.crop_type || 'Rice';
      const district = args?.district || 'Gazipur';
      const farmer = args?.farmer_name || 'Farmer';
      return {
        description: 'Triage Farmer Crop Damage Prompt',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `You are AgroSentinel AI, an agricultural diagnostics specialist in Bangladesh. You are evaluating a crop stress report from ${farmer} growing ${crop} in ${district}.
Your primary mission:
1. Always check whether leaf symptoms (yellowing, tip burn, necrosis) could be caused by industrial SO2 plumes, acid deposition, or heavy metals before assuming biotic fungus/bacteria.
2. Call tools 'calculate_plume_dispersion' and 'query_heavy_metal_risk' to evaluate environmental hazard.
3. Call 'check_spray_safety_gate' BEFORE suggesting any chemical pesticide.
4. If an abiotic stress is detected, explain clearly in respectful Bengali why spraying will fail and how to flush the soil with fresh irrigation.`,
            },
          },
        ],
      };
    }

    case 'audit_export_consignment': {
      const consignment = args?.consignment_id || 'CON-2026-001';
      const commodity = args?.commodity || 'rice_polished';
      const port = args?.destination_port || 'Port of Rotterdam';
      return {
        description: 'Audit Export Consignment Prompt',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `You are an EU Phytosanitary and Food Safety Auditor reviewing shipment ${consignment} (${commodity}) bound for ${port}.
Verify the consignment against European Commission Regulation (EU) 2023/915 MRL limits for Cadmium and Arsenic using the 'evaluate_eu_export_compliance' tool and the 'agrosentinel://standards/eu-mrl-2023-915' resource.
Assess port detention probability and economic risk.`,
            },
          },
        ],
      };
    }

    case 'generate_doe_regulatory_report': {
      const dossier = args?.dossier_id || 'DOE-BD-2026-991';
      const ind = args?.industry_name || 'Industrial Facility';
      return {
        description: 'Generate DoE Regulatory Report Prompt',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `Draft a formal investigation memorandum for the Department of Environment (DoE) Bangladesh regarding case ${dossier} against ${ind}.
Integrate Gaussian dispersion plume modeling proof, GIS coordinate alignment, and observed crop yield losses under the Bangladesh Environment Conservation Act.`,
            },
          },
        ],
      };
    }

    default:
      throw new Error(`Prompt not found: ${name}`);
  }
}
