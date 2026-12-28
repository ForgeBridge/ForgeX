export interface CurveParams {
  virtual_xlm_reserve: string
  virtual_token_reserve: string
  curve_supply: string
}

export interface CurveInfo {
  token_id: string
  reserve_asset: string
  params: CurveParams
  reserve: string
  tokens_sold: string
  price: string
  market_cap: string
  admin: string
  fee_rate: string
  cap: string
  graduated: boolean
  admin_fees: string
}

export interface CurveState {
  reserve: string
  tokens_sold: string
}

export interface TradeResult {
  amount: string
  hash: string
}
