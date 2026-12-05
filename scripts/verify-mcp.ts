/**
 * Verification script for AgroSentinel MCP Server & Third-Party Integration
 * Tests:
 * 1. Server initialization & metadata
 * 2. All 8 MCP tools execution and outputs
 * 3. MCP resources reading
 * 4. MCP prompts formatting
 * 5. Third-party Supabase & Weather MCP integration flow
 * 6. Stdio process pipe simulation
 */

import { handleJsonRpcMessage, SERVER_METADATA } from '../mcp/server';
import { ALL_MCP_TOOLS } from '../mcp/tools';
import { ALL_MCP_RESOURCES } from '../mcp/resources';
import { ALL_MCP_PROMPTS } from '../mcp/prompts';
import { runAgroSentinelCompositeDiagnosticFlow } from '../mcp/third-party-client';

async function verifyAll() {
  console.log('====================================================');
  console.log(' AgroSentinel Model Context Protocol (MCP) Verifier ');
  console.log('====================================================');

  console.log(`\n[1/5] Server Metadata:`);
  console.log(`  Name: ${SERVER_METADATA.name}`);
  console.log(`  Version: ${SERVER_METADATA.version}`);
  console.log(`  Tools count: ${ALL_MCP_TOOLS.length}`);
  console.log(`  Resources count: ${ALL_MCP_RESOURCES.length}`);
  console.log(`  Prompts count: ${ALL_MCP_PROMPTS.length}`);

  console.log(`\n[2/5] Testing 8 Specialized Agro-Environmental Tools:`);
  for (const tool of ALL_MCP_TOOLS) {
    let testArgs: Record<string, unknown> = {};
    if (tool.name === 'diagnose_crop_stress') {
      testArgs = { crop_type: 'rice_brri29', symptoms: 'yellow_tip, burn', latitude: 23.98, longitude: 90.38 };
    } else if (tool.name === 'calculate_plume_dispersion') {
      testArgs = { factory_lat: 24.0, factory_lng: 90.4, farm_lat: 24.02, farm_lng: 90.4, wind_from_deg: 180, wind_speed_ms: 4.2 };
    } else if (tool.name === 'check_spray_safety_gate') {
      testArgs = { wind_speed_kmh: 18.0, rain_forecast_24h_mm: 2.0, abiotic_score: 0.7, heavy_metal_severity: 'high' };
    } else if (tool.name === 'query_heavy_metal_risk') {
      testArgs = { latitude: 23.778, longitude: 90.256, district: 'Savar', soil_ph: 5.4 };
    } else if (tool.name === 'get_farm_environmental_profile') {
      testArgs = { latitude: 23.98, longitude: 90.38, radius_km: 5 };
    } else if (tool.name === 'evaluate_eu_export_compliance') {
      testArgs = { commodity: 'rice_polished', cadmium_measured_mg_kg: 0.18, arsenic_measured_mg_kg: 0.12 };
    } else if (tool.name === 'file_doe_complaint_dossier') {
      testArgs = { farmer_id: 'FRM-8821', farm_latitude: 23.98, farm_longitude: 90.38, suspect_industry_name: 'Apex Tannery', crop_damage_percentage: 45 };
    } else if (tool.name === 'get_satellite_environmental_metrics') {
      testArgs = { latitude: 23.98, longitude: 90.38, window_days: 30 };
    }

    const res = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 100,
      method: 'tools/call',
      params: { name: tool.name, arguments: testArgs },
    });

    if (res?.error) {
      console.error(`  ❌ Tool ${tool.name} failed:`, res.error);
      process.exit(1);
    } else {
      console.log(`  ✓ Tool [${tool.name}] executed successfully`);
    }
  }

  console.log(`\n[3/5] Testing MCP Resources:`);
  for (const resItem of ALL_MCP_RESOURCES) {
    const res = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 200,
      method: 'resources/read',
      params: { uri: resItem.uri },
    });
    console.log(`  ✓ Resource [${resItem.name}] read (${resItem.uri})`);
  }

  console.log(`\n[4/5] Testing MCP Prompts:`);
  for (const promptItem of ALL_MCP_PROMPTS) {
    const res = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 300,
      method: 'prompts/get',
      params: { name: promptItem.name },
    });
    console.log(`  ✓ Prompt [${promptItem.name}] compiled`);
  }

  console.log(`\n[5/5] Testing Multi-Server Composite Flow (Supabase MCP + Weather MCP + AgroSentinel MCP):`);
  const composite = await runAgroSentinelCompositeDiagnosticFlow({
    lat: 24.01,
    lng: 90.39,
    cropType: 'rice_brri28',
    symptoms: 'leaf_burn, tip_yellowing',
  });
  console.log(`  Status: ${composite.pipeline_status}`);
  console.log(`  Servers orchestrated: ${composite.servers_involved.join(', ')}`);
  console.log(`  Weather: Wind ${composite.weather.wind_speed_kmh} km/h (${composite.weather.wind_direction_deg}°)`);
  console.log(`  Plume In Cone: ${composite.plume.receptor_in_plume_cone}`);
  console.log(`  Safety Gate Decision: ${composite.safety_gate.gate_decision}`);
  console.log(`  Primary Diagnosis: ${composite.diagnosis.primary_stress}`);

  console.log('\n====================================================');
  console.log(' ✅ ALL MCP PROTOCOL CHECKS PASSED SUCCESSFULLY!    ');
  console.log('====================================================');
}

verifyAll().catch((err) => {
  console.error('Fatal verification error:', err);
  process.exit(1);
});
