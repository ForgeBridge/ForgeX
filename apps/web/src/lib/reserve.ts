import { RESERVE_ASSETS } from './constants'

/** Shown in place of a symbol when a curve's reserve asset is not recognised. */
export const UNKNOWN_RESERVE_SYMBOL = 'unknown asset'

/**
 * Symbol of a recognised reserve asset, or null for anything else. An
 * unrecognised reserve is an arbitrary contract that could move a trader's other
 * assets, so callers must never label it as XLM or USDC, or offer trading.
 */
export function getKnownReserveSymbol(reserveAsset: string): string | null {
  const known = Object.values(RESERVE_ASSETS).find(
    (asset) => asset.contractId === reserveAsset,
  )
  return known?.symbol ?? null
}
