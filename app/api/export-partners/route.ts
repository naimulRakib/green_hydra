import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { buildFeed, feedRows, normaliseRole, toCsv } from "@/lib/partners/feed";
import { loadFeedInput } from "@/lib/partners/load";

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  // No hardcoded project URL and no silent anon-key fallback.
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey);
}

// Demo keys are visible in the dashboard HTML, so they are effectively public.
// They only work when ENABLE_DEMO_API_KEYS=true (e.g. for a live demo).
const DEMO_KEYS_ENABLED = process.env.ENABLE_DEMO_API_KEYS === "true";
const DEMO_API_KEYS: Record<string, { org_name: string; org_type: string; tier: string }> = {
  "GOVT-DOE-BD-2026-KEY-991": {
    org_name: "Department of Environment (DoE)",
    org_type: "government",
    tier: "enterprise",
  },
  "INSUR-GREEN-DELTA-2026-KEY-442": {
    org_name: "Green Delta Insurance Ltd.",
    org_type: "insurance",
    tier: "premium",
  },
  "EXPORT-BENGAL-AGRI-2026-KEY-773": {
    org_name: "Bengal Agri Exports",
    org_type: "export_cert",
    tier: "premium",
  },
  "NGO-AGRO-RESEARCH-2026-KEY-114": {
    org_name: "AgroResearch Foundation",
    org_type: "ngo",
    tier: "premium",
  },
};

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const headerKey = req.headers.get("x-api-key") || "";
    const queryKey = searchParams.get("apiKey") || searchParams.get("api_key") || "";
    const format = searchParams.get("format") || "json";

    const supabase = getAdminClient();
    if (!supabase) {
      return NextResponse.json({ success: false, error: "Server not configured" }, { status: 500 });
    }

    // 1. Authenticate. Demo keys (header or link) only when explicitly enabled;
    //    real buyer keys only via the x-api-key header (never in URLs/logs).
    const demoKey = headerKey || queryKey;
    let buyerOrg = DEMO_KEYS_ENABLED ? (DEMO_API_KEYS[demoKey] || null) : null;
    const apiKey = headerKey;

    if (!buyerOrg && apiKey) {
      const { data: dbBuyer } = await supabase
        .from("data_buyers")
        .select("org_name, org_type, subscription_tier, is_active")
        .eq("api_key", apiKey)
        .maybeSingle();

      if (dbBuyer && dbBuyer.is_active) {
        buyerOrg = {
          org_name: dbBuyer.org_name,
          org_type: dbBuyer.org_type.toLowerCase(),
          tier: dbBuyer.subscription_tier || "standard",
        };
      }
    }

    if (!buyerOrg) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: valid x-api-key header required" },
        { status: 401 }
      );
    }

    // The data view is fixed by the buyer's licence, not by a query parameter.
    const role = normaliseRole(buyerOrg.org_type);
    const feed = buildFeed(role, buyerOrg.org_name, await loadFeedInput(supabase));

    if (format === "csv") {
      const csv = toCsv(feedRows(feed));
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="agrosentinel_${role}_${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    return NextResponse.json(feed, {
      headers: {
        "Cache-Control": "private, max-age=60",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, x-api-key, Authorization",
      },
    });
  } catch (err: unknown) {
    console.error("[ExportPartnersAPI] Error:", err);
    return NextResponse.json(
      { success: false, error: "Internal error processing institutional data feed." },
      { status: 500 }
    );
  }
}
