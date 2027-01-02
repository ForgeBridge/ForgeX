import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CreatorGuarantees } from './CreatorGuarantees'

const market = { tokenId: 'CTOKEN', curveId: 'CCURVE', tokenAdmin: 'CCURVE' }

describe('CreatorGuarantees', () => {
  it('shows the verified badge when the curve is admin and the reserve is known', () => {
    render(<CreatorGuarantees {...market} isReserveKnown />)
    expect(screen.getByText('Verified on-chain')).toBeInTheDocument()
  })

  it('withholds the verified badge when the reserve is unknown', () => {
    render(<CreatorGuarantees {...market} isReserveKnown={false} />)
    expect(screen.queryByText('Verified on-chain')).not.toBeInTheDocument()
    expect(screen.getByText('Warning: Unknown reserve')).toBeInTheDocument()
  })
})
