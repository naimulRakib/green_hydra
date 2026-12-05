import { describe, it, expect } from 'vitest';
import { handleJsonRpcMessage, SERVER_METADATA } from '../../mcp/server';
import { ALL_MCP_TOOLS } from '../../mcp/tools';
import { ALL_MCP_RESOURCES } from '../../mcp/resources';
import { ALL_MCP_PROMPTS } from '../../mcp/prompts';
import {
  McpClient,
  LocalMcpTransport,
  ThirdPartyMcpTransport,
  runAgroSentinelCompositeDiagnosticFlow,
} from '../../mcp/third-party-client';

describe('AgroSentinel MCP Server Protocol & Tools', () => {
  it('should initialize and return server capabilities', async () => {
    const res = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05' },
    });

    expect(res).not.toBeNull();
    expect(res?.result).toBeDefined();
    const result = res?.result as { serverInfo: { name: string }; capabilities: { tools: object } };
    expect(result.serverInfo.name).toBe('agrosentinel-mcp-server');
    expect(result.capabilities.tools).toBeDefined();
  });

  it('should list exactly 8 specialized agro-environmental tools', async () => {
    const res = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    });

    const result = res?.result as { tools: typeof ALL_MCP_TOOLS };
    expect(result.tools).toHaveLength(8);
    const toolNames = result.tools.map((t) => t.name);
    expect(toolNames).toContain('diagnose_crop_stress');
    expect(toolNames).toContain('calculate_plume_dispersion');
    expect(toolNames).toContain('check_spray_safety_gate');
    expect(toolNames).toContain('query_heavy_metal_risk');
    expect(toolNames).toContain('get_farm_environmental_profile');
    expect(toolNames).toContain('evaluate_eu_export_compliance');
    expect(toolNames).toContain('file_doe_complaint_dossier');
    expect(toolNames).toContain('get_satellite_environmental_metrics');
  });

  it('calculate_plume_dispersion: should compute downwind dispersion and detect receptor in cone', async () => {
    // Factory at (24.00, 90.40), Farm at (24.03, 90.40) directly North
    // Wind blowing FROM South (180 deg) -> Plume travels North (0 deg)
    const res = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'calculate_plume_dispersion',
        arguments: {
          factory_lat: 24.0,
          factory_lng: 90.4,
          farm_lat: 24.03,
          farm_lng: 90.4,
          wind_from_deg: 180, // Wind blowing North
          wind_speed_ms: 3.5,
          emission_rate_gs: 150,
          stack_height_m: 35,
          stability_class: 'D',
        },
      },
    });

    expect(res?.result).toBeDefined();
    const toolCall = res?.result as { content: Array<{ text: string }> };
    const parsed = JSON.parse(toolCall.content[0].text);
    expect(parsed.receptor_in_plume_cone).toBe(true);
    expect(parsed.total_distance_km).toBeGreaterThan(3.0);
    expect(parsed.ground_level_concentration_ug_m3).toBeGreaterThan(0);
    expect(parsed.foliar_damage_probability).toBeGreaterThan(0.2);
  });

  it('check_spray_safety_gate: should enforce HARD_BLOCK when wind exceeds 15 km/h', async () => {
    const res = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'check_spray_safety_gate',
        arguments: {
          wind_speed_kmh: 19.5, // > 15 threshold
          rain_forecast_24h_mm: 1.0,
          abiotic_score: 0.2,
          heavy_metal_severity: 'low',
        },
      },
    });

    const parsed = JSON.parse((res?.result as { content: Array<{ text: string }> }).content[0].text);
    expect(parsed.gate_decision).toBe('HARD_BLOCK');
    expect(parsed.spray_permitted).toBe(false);
    expect(parsed.blocked_rules[0]).toContain('WIND_DRIFT_EXCESS');
  });

  it('evaluate_eu_export_compliance: should flag excessive Cadmium as port rejection risk under EU 2023/915', async () => {
    const res = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'evaluate_eu_export_compliance',
        arguments: {
          commodity: 'rice_polished',
          cadmium_measured_mg_kg: 0.28, // Exceeds EU limit 0.15 mg/kg
          arsenic_measured_mg_kg: 0.08,
        },
      },
    });

    const parsed = JSON.parse((res?.result as { content: Array<{ text: string }> }).content[0].text);
    expect(parsed.compliance_status.overall_compliant).toBe(false);
    expect(parsed.compliance_status.cadmium_pass).toBe(false);
    expect(parsed.port_inspection_risk).toBe('HIGH_REJECTION_GUARANTEED');
    expect(parsed.export_clearance.certificate_eligible).toBe(false);
  });

  it('diagnose_crop_stress: should classify abiotic smoke burn and provide Bengali guidance', async () => {
    const res = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'diagnose_crop_stress',
        arguments: {
          crop_type: 'rice_brri29',
          symptoms: 'yellow_tips, smoke_burn, leaf_desiccation',
          latitude: 23.985,
          longitude: 90.38,
          proximity_to_factory_km: 1.2,
        },
      },
    });

    const parsed = JSON.parse((res?.result as { content: Array<{ text: string }> }).content[0].text);
    expect(parsed.primary_stress).toBe('Abiotic_Industrial_Pollution');
    expect(parsed.hard_override_triggered).toBe(true);
    expect(parsed.spray_recommendation.spray_allowed).toBe(false);
    expect(parsed.spray_recommendation.guidance_bn).toContain('কীটনাশক স্প্রে করবেন না');
  });

  it('should list and read MCP resources', async () => {
    const listRes = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 7,
      method: 'resources/list',
    });
    const resources = (listRes?.result as { resources: typeof ALL_MCP_RESOURCES }).resources;
    expect(resources).toHaveLength(3);

    const readRes = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 8,
      method: 'resources/read',
      params: { uri: 'agrosentinel://standards/eu-mrl-2023-915' },
    });
    const contents = (readRes?.result as { contents: Array<{ text: string }> }).contents;
    expect(contents[0].text).toContain('Regulation (EU) 2023/915');
  });

  it('should list and get MCP prompts', async () => {
    const listRes = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 9,
      method: 'prompts/list',
    });
    const prompts = (listRes?.result as { prompts: typeof ALL_MCP_PROMPTS }).prompts;
    expect(prompts).toHaveLength(3);

    const getRes = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 10,
      method: 'prompts/get',
      params: {
        name: 'triage_farmer_crop_damage',
        arguments: { crop_type: 'Rice', district: 'Gazipur' },
      },
    });
    const promptData = getRes?.result as { messages: Array<{ content: { text: string } }> };
    expect(promptData.messages[0].content.text).toContain('AgroSentinel AI');
  });
});

describe('Third-Party MCP Integration & Multi-Server Orchestration', () => {
  it('should connect to Supabase MCP and Open-Meteo Weather MCP as third-party servers', async () => {
    const supabaseClient = new McpClient('Test-Supabase', new ThirdPartyMcpTransport('supabase-mcp'));
    const weatherClient = new McpClient('Test-Weather', new ThirdPartyMcpTransport('weather-mcp'));

    const sbTools = await supabaseClient.listTools();
    const weatherTools = await weatherClient.listTools();

    expect(sbTools.map((t) => t.name)).toContain('execute_sql');
    expect(sbTools.map((t) => t.name)).toContain('list_tables');
    expect(weatherTools.map((t) => t.name)).toContain('get_current_weather');
  });

  it('should run complete multi-server composite workflow combining 3 MCP servers', async () => {
    const compositeResult = await runAgroSentinelCompositeDiagnosticFlow({
      lat: 24.015,
      lng: 90.395,
      cropType: 'rice_brri28',
      symptoms: 'yellow_tips, chlorosis',
    });

    expect(compositeResult.pipeline_status).toBe('SUCCESS');
    expect(compositeResult.servers_involved).toEqual([
      'supabase-mcp',
      'weather-mcp',
      'agrosentinel-mcp-server',
    ]);
    expect(compositeResult.weather.wind_speed_kmh).toBeDefined();
    expect(compositeResult.plume.receptor_in_plume_cone).toBeDefined();
    expect(compositeResult.safety_gate.gate_decision).toBeDefined();
    expect(compositeResult.diagnosis.primary_stress).toBeDefined();
  });
});
