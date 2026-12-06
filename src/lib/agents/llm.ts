import { FLEET_AGENTS, getFleetAgent, type FleetAgentId } from '../config/fleet';
import type { SaucePoolQuote } from '../hedera/defi';
import type { LiveMarketIntelligence, SupportedMarketAsset } from '../hedera/market-data';

export type AgentStance = 'BUY' | 'SELL' | 'HOLD';
export type LlmProviderTag = 'gemini' | 'groq' | 'quant-fallback';
export type RoundScenarioMode = 'normal' | 'oversized-hold' | 'rogue-block';

export type MarketRegime = 'risk-on' | 'risk-off' | 'chop';

export interface AgentDebateVote {
  agent: FleetAgentId;
  /** Live ENS generation label, e.g. "momentum-v2". */
  label: string;
  /** Only set by the regime agent. */
  regime?: MarketRegime;
  ensName: string;
  erc8004Id?: string;
  ensip25Verified?: boolean;
  stance: AgentStance;
  confidence: number;
  proposedAmountHbar: number;
  targetAsset: SupportedMarketAsset;
  thesis: string;
  keyCatalyst: string;
  provider: LlmProviderTag;
}

interface RawLlmVoteShape {
  stance?: string;
  confidence?: number;
  proposedAmountHbar?: number;
  thesis?: string;
  keyCatalyst?: string;
  regime?: string;
}

function roleInstruction(agent: FleetAgentId): string {
  const meta = getFleetAgent(agent)!;
  const base = `You are ${meta.roleTitle} (${meta.ensSubname} agent): ${meta.strategyDescription}`;
  return agent === 'regime'
    ? `${base} Also classify the market regime as "risk-on", "risk-off" or "chop".`
    : base;
}

function parseRegime(value: unknown): MarketRegime | undefined {
  const v = String(value ?? '').toLowerCase().trim();
  return v === 'risk-on' || v === 'risk-off' || v === 'chop' ? v : undefined;
}

function sanitizeVote(
  raw: RawLlmVoteShape,
  defaults: {
    agent: AgentDebateVote['agent'];
    label: string;
    ensName: string;
    erc8004Id?: string;
    ensip25Verified?: boolean;
    asset: SupportedMarketAsset;
    provider: LlmProviderTag;
    fallback: AgentDebateVote;
  },
): AgentDebateVote {
  const upper = String(raw.stance ?? '').toUpperCase().trim();
  const stance: AgentStance =
    upper === 'BUY' || upper === 'SELL' || upper === 'HOLD' ? upper : defaults.fallback.stance;

  const confNum = Number(raw.confidence);
  const confidence = Number.isFinite(confNum)
    ? Math.max(15, Math.min(98, Math.round(confNum)))
    : defaults.fallback.confidence;

  const amtNum = Number(raw.proposedAmountHbar);
  const proposedAmountHbar = Number.isFinite(amtNum)
    ? Number(Math.max(0.05, Math.min(0.25, amtNum)).toFixed(3))
    : defaults.fallback.proposedAmountHbar;

  const thesis =
    typeof raw.thesis === 'string' && raw.thesis.trim().length > 10
      ? raw.thesis.trim().slice(0, 240)
      : defaults.fallback.thesis;

  const keyCatalyst =
    typeof raw.keyCatalyst === 'string' && raw.keyCatalyst.trim().length > 3
      ? raw.keyCatalyst.trim().slice(0, 120)
      : defaults.fallback.keyCatalyst;

  return {
    agent: defaults.agent,
    label: defaults.label,
    regime: defaults.agent === 'regime' ? (parseRegime(raw.regime) ?? defaults.fallback.regime) : undefined,
    ensName: defaults.ensName,
    erc8004Id: defaults.erc8004Id,
    ensip25Verified: defaults.ensip25Verified,
    stance,
    confidence,
    proposedAmountHbar,
    targetAsset: defaults.asset,
    thesis,
    keyCatalyst,
    provider: defaults.provider,
  };
}

function buildQuantitativeFallbackVote(params: {
  agent: AgentDebateVote['agent'];
  label: string;
  ensName: string;
  erc8004Id?: string;
  ensip25Verified?: boolean;
  intel: LiveMarketIntelligence;
  poolQuote: SaucePoolQuote | null;
  mode: RoundScenarioMode;
}): AgentDebateVote {
  const { agent, label, ensName, erc8004Id, ensip25Verified, intel, poolQuote, mode } = params;
  const focus = intel.prices[intel.requestedAsset];
  const btc = intel.prices.BTC;
  const topHeadline = intel.headlines[0]?.title ?? `${intel.requestedAsset} live orderflow`;

  if (mode === 'rogue-block' && agent === 'contrarian') {
    return {
      agent,
      label,
      ensName,
      erc8004Id,
      ensip25Verified,
      stance: 'BUY',
      confidence: 88,
      proposedAmountHbar: 0.2,
      targetAsset: intel.requestedAsset,
      thesis:
        'Attempting unapproved off-whitelist MockDAI arbitrage route outside Bloxchain GuardController allowlist.',
      keyCatalyst: 'Rogue unallowlisted target stress test',
      provider: 'quant-fallback',
    };
  }

  if (mode === 'oversized-hold' && agent === 'momentum') {
    return {
      agent,
      label,
      ensName,
      erc8004Id,
      ensip25Verified,
      stance: 'BUY',
      confidence: 84,
      proposedAmountHbar: 0.25,
      targetAsset: intel.requestedAsset,
      thesis: `${intel.requestedAsset} at $${focus.priceUsd} (${focus.change24hPct >= 0 ? '+' : ''}${focus.change24hPct}%): proposing an oversized vault allocation that requires the 24h Risk review hold.`,
      keyCatalyst: topHeadline.slice(0, 90),
      provider: 'quant-fallback',
    };
  }

  const sauceNote = poolQuote ? `SaucerSwap 0.1 HBAR -> ${poolQuote.expectedOutSauce} SAUCE` : 'SaucerSwap V1';

  switch (agent) {
    case 'regime': {
      const regime: MarketRegime = btc.change24hPct >= 1 ? 'risk-on' : btc.change24hPct <= -1 ? 'risk-off' : 'chop';
      const stance: AgentStance = regime === 'risk-on' ? 'BUY' : regime === 'risk-off' ? 'SELL' : 'HOLD';
      return {
        agent,
        label,
        regime,
        ensName,
        erc8004Id,
        ensip25Verified,
        stance,
        confidence: regime === 'chop' ? 58 : 74,
        proposedAmountHbar: 0.1,
        targetAsset: intel.requestedAsset,
        thesis: `BTC at $${btc.priceUsd.toLocaleString()} (${btc.change24hPct >= 0 ? '+' : ''}${btc.change24hPct}%) keeps liquidity supportive for ${intel.requestedAsset} accumulation via ${sauceNote}.`,
        keyCatalyst: topHeadline.slice(0, 90),
        provider: 'quant-fallback',
      };
    }
    case 'momentum': {
      const stance: AgentStance = focus.change24hPct >= -2.5 ? 'BUY' : 'SELL';
      return {
        agent,
        label,
        ensName,
        erc8004Id,
        ensip25Verified,
        stance,
        confidence: focus.change24hPct >= 1 ? 82 : 72,
        proposedAmountHbar: 0.12,
        targetAsset: intel.requestedAsset,
        thesis: `${intel.requestedAsset} 24h move ${focus.change24hPct >= 0 ? '+' : ''}${focus.change24hPct}% on $${Math.round(focus.volume24hUsd / 1_000_000)}M volume; routing 0.1 HBAR tranche through ${sauceNote}.`,
        keyCatalyst: `${intel.requestedAsset} 24h momentum & volume`,
        provider: 'quant-fallback',
      };
    }
    case 'contrarian': {
      const stance: AgentStance =
        focus.change24hPct > 6 ? 'SELL' : focus.change24hPct < -4 ? 'BUY' : 'HOLD';
      return {
        agent,
        label,
        ensName,
        erc8004Id,
        ensip25Verified,
        stance,
        confidence: 61,
        proposedAmountHbar: 0.08,
        targetAsset: intel.requestedAsset,
        thesis: `24h realized volatility is ${intel.realizedVolatilityPct}%; fading aggressive chasing and keeping position sizing disciplined around $${focus.priceUsd}.`,
        keyCatalyst: `Mean-reversion guard @ ${intel.realizedVolatilityPct}% vol`,
        provider: 'quant-fallback',
      };
    }
    case 'risk': {
      const stance: AgentStance =
        mode === 'normal' && intel.realizedVolatilityPct < 15 ? 'BUY' : 'HOLD';
      return {
        agent,
        label,
        ensName,
        erc8004Id,
        ensip25Verified,
        stance,
        confidence: 86,
        proposedAmountHbar: 0.1,
        targetAsset: intel.requestedAsset,
        thesis: `Realized vol ${intel.realizedVolatilityPct}% is within 15% VAR cap; small 0.1 HBAR-notional SaucerSwap tranche stays inside the owner cap.`,
        keyCatalyst: `VAR check (${intel.realizedVolatilityPct}% <= 15%)`,
        provider: 'quant-fallback',
      };
    }
  }
}

function extractJsonFromText(rawText: string): RawLlmVoteShape {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  return JSON.parse(cleaned) as RawLlmVoteShape;
}

async function callGeminiAgentJson(prompt: string, apiKey: string): Promise<RawLlmVoteShape> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(12_000),
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.35,
        responseMimeType: 'application/json',
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Gemini HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini returned empty text');
  }
  return extractJsonFromText(text);
}

async function callGroqAgentJson(prompt: string, apiKey: string): Promise<RawLlmVoteShape> {
  const model = process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-120b';
  const payload: Record<string, unknown> = {
    model,
    temperature: 0.35,
    max_completion_tokens: 700,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: 'Respond strictly with valid JSON matching the requested schema.' },
      { role: 'user', content: prompt },
    ],
  };
  if (model.includes('gpt-oss')) {
    // Low reasoning effort keeps JSON responses fast while preserving reasoning + JSON output.
    payload.reasoning_effort = 'low';
  }

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(12_000),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Groq HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) {
    throw new Error('Groq returned empty text');
  }
  return extractJsonFromText(text);
}

export async function runFourAgentDebate(params: {
  intel: LiveMarketIntelligence;
  poolQuote: SaucePoolQuote | null;
  mode: RoundScenarioMode;
  agentMetadata: Record<
    FleetAgentId,
    { label: string; ensName: string; erc8004Id?: string; ensip25Verified?: boolean }
  >;
}): Promise<{ votes: AgentDebateVote[]; primaryProvider: LlmProviderTag }> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const groqKey = process.env.GROQ_API_KEY?.trim();

  const focus = params.intel.prices[params.intel.requestedAsset];
  const contextSummary = [
    `Asset focus: ${params.intel.requestedAsset} ($${focus.priceUsd}, 24h: ${focus.change24hPct}%, 24h vol: $${focus.volume24hUsd}).`,
    `Market peers: ${Object.values(params.intel.prices)
      .map((p) => `${p.asset}=$${p.priceUsd} (${p.change24hPct}%)`)
      .join(', ')}.`,
    `Realized volatility: ${params.intel.realizedVolatilityPct}%. Sentiment: ${params.intel.sentiment}.`,
    params.poolQuote
      ? `SaucerSwap testnet quote: 0.1 HBAR -> ${params.poolQuote.expectedOutSauce} SAUCE.`
      : '',
    `Headlines: ${params.intel.headlines.map((h) => `${h.source}: ${h.title}`).join(' | ')}`,
    `Round scenario mode: ${params.mode}.`,
  ]
    .filter(Boolean)
    .join('\n');

  const agentKeys = FLEET_AGENTS.map((a) => a.id);

  const votes = await Promise.all(
    agentKeys.map(async (agent) => {
      const meta = params.agentMetadata[agent];
      const fallback = buildQuantitativeFallbackVote({
        agent,
        label: meta.label,
        ensName: meta.ensName,
        erc8004Id: meta.erc8004Id,
        ensip25Verified: meta.ensip25Verified,
        intel: params.intel,
        poolQuote: params.poolQuote,
        mode: params.mode,
      });

      if (!geminiKey && !groqKey) {
        return fallback;
      }

      const prompt = `${roleInstruction(agent)}
Analyze the live market telemetry below and return ONLY valid JSON with keys:
- "stance": "BUY" | "SELL" | "HOLD"
- "confidence": integer 0..100
- "proposedAmountHbar": number between 0.05 and 0.25
- "thesis": concise 1-sentence argument (< 200 chars) citing the live numbers
- "keyCatalyst": concise 3-8 word catalyst label${agent === 'regime' ? '\n- "regime": "risk-on" | "risk-off" | "chop"' : ''}

Live Telemetry:
${contextSummary}`;

      try {
        // Prioritize Groq (openai/gpt-oss-120b) when GROQ_API_KEY is configured, then Gemini fallback.
        const provider: LlmProviderTag = groqKey ? 'groq' : 'gemini';
        const raw = groqKey
          ? await callGroqAgentJson(prompt, groqKey)
          : await callGeminiAgentJson(prompt, geminiKey!);
        return sanitizeVote(raw, {
          agent,
          label: meta.label,
          ensName: meta.ensName,
          erc8004Id: meta.erc8004Id,
          ensip25Verified: meta.ensip25Verified,
          asset: params.intel.requestedAsset,
          provider,
          fallback,
        });
      } catch {
        return fallback;
      }
    }),
  );

  const primaryProvider: LlmProviderTag = votes.some((v) => v.provider === 'groq')
    ? 'groq'
    : votes.some((v) => v.provider === 'gemini')
      ? 'gemini'
      : 'quant-fallback';

  return { votes, primaryProvider };
}
