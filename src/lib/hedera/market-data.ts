export type SupportedMarketAsset = 'HBAR' | 'ETH' | 'BTC';

export interface AssetSpotQuote {
  asset: SupportedMarketAsset;
  priceUsd: number;
  change24hPct: number;
  volume24hUsd: number;
  source: 'coingecko' | 'binance';
}

export interface MarketHeadline {
  title: string;
  link: string;
  source: 'CoinDesk' | 'CoinTelegraph';
  pubDate: string;
}

export interface LiveMarketIntelligence {
  requestedAsset: SupportedMarketAsset;
  fetchedAt: string;
  prices: Record<SupportedMarketAsset, AssetSpotQuote>;
  sentiment: 'BULLISH' | 'NEUTRAL' | 'CAUTIOUS';
  realizedVolatilityPct: number;
  headlines: MarketHeadline[];
}

const COINGECKO_IDS: Record<SupportedMarketAsset, string> = {
  HBAR: 'hedera-hashgraph',
  ETH: 'ethereum',
  BTC: 'bitcoin',
};

const BINANCE_SYMBOLS: Record<SupportedMarketAsset, string> = {
  HBAR: 'HBARUSDT',
  ETH: 'ETHUSDT',
  BTC: 'BTCUSDT',
};

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseRssHeadlines(
  xml: string,
  source: 'CoinDesk' | 'CoinTelegraph',
  limit = 3,
): MarketHeadline[] {
  const items: MarketHeadline[] = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;

  while ((match = itemRegex.exec(xml)) !== null && items.length < limit) {
    const block = match[1];
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const pubDateMatch = block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i);

    const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
    const link = linkMatch ? decodeXmlEntities(linkMatch[1]) : '';
    const pubDate = pubDateMatch ? decodeXmlEntities(pubDateMatch[1]) : '';

    if (title) {
      items.push({ title, link, source, pubDate });
    }
  }

  return items;
}

async function fetchCoinGeckoPrices(): Promise<Record<SupportedMarketAsset, AssetSpotQuote>> {
  const ids = Object.values(COINGECKO_IDS).join(',');
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true`;
  const res = await fetch(url, { signal: AbortSignal.timeout(4_500), cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`CoinGecko HTTP ${res.status}`);
  }
  const data = (await res.json()) as Record<
    string,
    { usd?: number; usd_24h_change?: number; usd_24h_vol?: number }
  >;

  const result = {} as Record<SupportedMarketAsset, AssetSpotQuote>;
  for (const asset of ['HBAR', 'ETH', 'BTC'] as SupportedMarketAsset[]) {
    const row = data[COINGECKO_IDS[asset]];
    if (!row || typeof row.usd !== 'number') {
      throw new Error(`CoinGecko missing price for ${asset}`);
    }
    result[asset] = {
      asset,
      priceUsd: row.usd,
      change24hPct: Number((row.usd_24h_change ?? 0).toFixed(2)),
      volume24hUsd: Math.round(row.usd_24h_vol ?? 0),
      source: 'coingecko',
    };
  }
  return result;
}

async function fetchBinancePrices(): Promise<Record<SupportedMarketAsset, AssetSpotQuote>> {
  const symbols = JSON.stringify(Object.values(BINANCE_SYMBOLS));
  const url = `https://api.binance.com/api/v3/ticker/24hr?symbols=${encodeURIComponent(symbols)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(4_500), cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Binance HTTP ${res.status}`);
  }
  const rows = (await res.json()) as Array<{
    symbol: string;
    lastPrice: string;
    priceChangePercent: string;
    quoteVolume: string;
  }>;

  const bySymbol = new Map(rows.map((r) => [r.symbol, r]));
  const result = {} as Record<SupportedMarketAsset, AssetSpotQuote>;
  for (const asset of ['HBAR', 'ETH', 'BTC'] as SupportedMarketAsset[]) {
    const row = bySymbol.get(BINANCE_SYMBOLS[asset]);
    if (!row) {
      throw new Error(`Binance missing ticker for ${asset}`);
    }
    result[asset] = {
      asset,
      priceUsd: Number(row.lastPrice),
      change24hPct: Number(Number(row.priceChangePercent).toFixed(2)),
      volume24hUsd: Math.round(Number(row.quoteVolume)),
      source: 'binance',
    };
  }
  return result;
}

async function fetchLiveSpotPrices(): Promise<Record<SupportedMarketAsset, AssetSpotQuote>> {
  try {
    return await fetchCoinGeckoPrices();
  } catch {
    return await fetchBinancePrices();
  }
}

async function fetchRssFeedHeadlines(
  url: string,
  source: 'CoinDesk' | 'CoinTelegraph',
  limit = 3,
): Promise<MarketHeadline[]> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(4_000),
      cache: 'no-store',
      headers: { 'User-Agent': 'DarwinDesk/1.0' },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseRssHeadlines(xml, source, limit);
  } catch {
    return [];
  }
}

export async function fetchLiveMarketIntelligence(
  requestedAsset: SupportedMarketAsset = 'HBAR',
): Promise<LiveMarketIntelligence> {
  const [prices, coindesk, cointelegraph] = await Promise.all([
    fetchLiveSpotPrices(),
    fetchRssFeedHeadlines('https://www.coindesk.com/arc/outboundfeeds/rss/', 'CoinDesk', 3),
    fetchRssFeedHeadlines('https://cointelegraph.com/rss', 'CoinTelegraph', 3),
  ]);

  const headlines = [...coindesk, ...cointelegraph].slice(0, 5);
  const focus = prices[requestedAsset];
  const realizedVolatilityPct = Number(
    Math.max(Math.abs(focus.change24hPct), Math.abs(prices.BTC.change24hPct)).toFixed(2),
  );

  const sentiment: LiveMarketIntelligence['sentiment'] =
    focus.change24hPct >= 1.5
      ? 'BULLISH'
      : focus.change24hPct <= -2.0
        ? 'CAUTIOUS'
        : 'NEUTRAL';

  return {
    requestedAsset,
    fetchedAt: new Date().toISOString(),
    prices,
    sentiment,
    realizedVolatilityPct,
    headlines,
  };
}
