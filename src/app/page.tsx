import { redirect } from 'next/navigation';
import { LandingPage } from '@/components/landing/LandingPage';

/**
 * Marketing landing page. ENSIP-26 `web` endpoints already published on-chain
 * point at `/?agent=<slug>`; those links are forwarded to the desk so every
 * existing agent record keeps resolving to the agent's live view.
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const agent = Array.isArray(params.agent) ? params.agent[0] : params.agent;
  if (agent) {
    redirect(`/app?agent=${encodeURIComponent(agent)}`);
  }
  return <LandingPage />;
}
