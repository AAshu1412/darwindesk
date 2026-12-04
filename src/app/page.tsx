import { FleetDashboard } from '@/components/FleetDashboard';
import { loadLiveFleetSnapshot } from '@/lib/ens/fleet';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  let snapshot = null;
  let error: string | null = null;

  try {
    snapshot = await loadLiveFleetSnapshot();
  } catch (err) {
    error = err instanceof Error ? err.message : 'Unable to connect to Sepolia RPC';
  }

  return <FleetDashboard initialSnapshot={snapshot} initialError={error} />;
}
