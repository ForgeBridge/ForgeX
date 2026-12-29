export const NETWORKS = {
  testnet: {
    rpcUrl: 'https://soroban-testnet.stellar.org',
    horizonUrl: 'https://horizon-testnet.stellar.org',
    networkPassphrase: 'Test SDF Network ; September 2015',
  },
  mainnet: {
    rpcUrl: 'https://soroban.stellar.org',
    horizonUrl: 'https://horizon.stellar.org',
    networkPassphrase: 'Public Global Stellar Network ; September 2015',
  },
} as const

export const DEFAULT_NETWORK = 'testnet'

// Live Stellar Testnet deployment (ForgeX constant-product non-ruggable suite).
// NEXT_PUBLIC_* env overrides take precedence when set.
export const FACTORY_CONTRACT_ID =
  process.env.NEXT_PUBLIC_FACTORY_CONTRACT_ID ||
  'CAKCHXHZTBWS4R7FWT23MXZV2XPUAWSJLTDLIH4YA7BKAZFMLQVDQ3U3'
export const BONDING_CURVE_CONTRACT_ID =
  process.env.NEXT_PUBLIC_BONDING_CURVE_CONTRACT_ID ||
  'CD2BJZ7U3XINI6FAS3TNYFPURAFADHI3TOHTGDK2FJXWQ4DZYBHXDVBO'
export const XLM_SAC_TESTNET =
  'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC'
export const USDC_SAC_TESTNET =
  'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'

export const RESERVE_ASSETS = {
  XLM: {
    symbol: 'XLM',
    label: 'Native XLM (Testnet SAC)',
    contractId: XLM_SAC_TESTNET,
  },
  USDC: {
    symbol: 'USDC',
    label: 'Testnet USDC (Circle SAC)',
    contractId: USDC_SAC_TESTNET,
  },
} as const

export type ReserveAssetKey = keyof typeof RESERVE_ASSETS

export const IPFS_GATEWAY =
  process.env.NEXT_PUBLIC_IPFS_GATEWAY || 'https://gateway.pinata.cloud'

export const STROOPS_PER_XLM = 10_000_000
export const SCALE = 10_000_000

/**
 * Default constant-product virtual-reserve bonding curve parameters:
 * - Virtual XLM reserve: 2,000 XLM
 * - Virtual token reserve: 1,000,000,000 tokens
 * - Curve supply: 800,000,000 tokens (100% sold raises 8,000 XLM, 25x price growth)
 * - Default immutable fee: 100 bps (1.00%, hard-capped at 1%)
 */
export const CURVE_DEFAULTS = {
  virtualXlmReserve: BigInt(2_000) * BigInt(STROOPS_PER_XLM),
  virtualTokenReserve: BigInt(1_000_000_000) * BigInt(SCALE),
  curveSupply: BigInt(800_000_000) * BigInt(SCALE),
  feeRateBps: 100,
}
