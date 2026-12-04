import type { Metadata } from 'next';
import { FleetDashboard } from '@/components/FleetDashboard';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Desk · DarwinDesk',
};

/**
 * Renders the desk shell immediately. The live ENSv2 fleet snapshot is loaded
 * client-side (via /api/ens/fleet) so navigation never blocks on Sepolia RPC.
 */
export default async function DeskPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const agentParam = Array.isArray(params.agent) ? params.agent[0] : params.agent;

  return <FleetDashboard initialSnapshot={null} initialError={null} focusAgent={agentParam ?? null} />;
}
