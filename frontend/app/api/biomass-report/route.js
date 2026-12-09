import { NextResponse } from "next/server";
import { createBiomassReport, normalizeReportFacts } from "../../../lib/biomassReport.mjs";
import { createClient } from "../../../utils/supabase/server";

export async function POST(request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ message: "Sign in to generate a report." }, { status: 401 });

  const facts = normalizeReportFacts(await request.json().catch(() => null));
  if (!facts) return NextResponse.json({ message: "Select a valid biomass result first." }, { status: 400 });

  return NextResponse.json(await createBiomassReport(facts));
}
