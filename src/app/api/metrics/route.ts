import { headers } from "next/headers";
import { getMetrics } from "@/lib/metrics";

export async function GET() {
  await headers();

  try {
    return Response.json(getMetrics());
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Failed to compute metrics." }, { status: 500 });
  }
}
