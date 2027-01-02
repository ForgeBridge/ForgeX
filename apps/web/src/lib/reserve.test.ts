import { describe, expect, it } from 'vitest'
import { USDC_SAC_TESTNET, XLM_SAC_TESTNET } from './constants'
import { getKnownReserveSymbol } from './reserve'

describe('getKnownReserveSymbol', () => {
  it('recognises the XLM and USDC reserve contracts', () => {
    expect(getKnownReserveSymbol(XLM_SAC_TESTNET)).toBe('XLM')
    expect(getKnownReserveSymbol(USDC_SAC_TESTNET)).toBe('USDC')
  })

  it('does not vouch for unknown or missing reserves', () => {
    expect(getKnownReserveSymbol(`C${'A'.repeat(55)}`)).toBeNull()
    expect(getKnownReserveSymbol('')).toBeNull()
  })
})
