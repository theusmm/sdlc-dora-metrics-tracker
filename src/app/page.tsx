import { Dashboard } from "@/components/dashboard";
import { getMetrics } from "@/lib/metrics";

export default function Home() {
  return <Dashboard metrics={getMetrics()} />;
}
