import { SorobanRpc, scValToNative, xdr } from '@stellar/stellar-sdk'

import type { InvokeOptions, InvokeResult, ReadOptions, SorobanClient } from '../client'
import { address, i128, structVal, u64 } from '../abi'
import type { CurveInfo, CurveParams, TradeResult } from '../types/curve'

export class BondingCurveClient {
  constructor(
    private client: SorobanClient,
    private contractId: string,
  ) {}

  async initialize(
    tokenId: string,
    reserveAsset: string,
    curveParams: CurveParams,
    admin: string,
    feeRate: string,
    options: InvokeOptions,
  ): Promise<InvokeResult> {
    const result = await this.invoke(
      'initialize',
      [
        address(tokenId),
        address(reserveAsset),
        this.encodeCurveParams(curveParams),
        address(admin),
        i128(feeRate),
      ],
      options,
    )
    this.assertSuccess(result, 'initialize')
    return result
  }

  async buy(
    buyer: string,
    amountOut: string,
    maxCost: string,
    deadline: number | bigint,
    options: InvokeOptions,
  ): Promise<TradeResult> {
    const result = await this.invoke(
      'buy',
      [address(buyer), i128(amountOut), i128(maxCost), u64(deadline)],
      options,
    )
    this.assertSuccess(result, 'buy')
    return {
      amount: this.retvalAmount(result.retval),
      hash: result.hash,
    }
  }

  async sell(
    seller: string,
    amountIn: string,
    minPayout: string,
    deadline: number | bigint,
    options: InvokeOptions,
  ): Promise<TradeResult> {
    const result = await this.invoke(
      'sell',
      [address(seller), i128(amountIn), i128(minPayout), u64(deadline)],
      options,
    )
    this.assertSuccess(result, 'sell')
    return {
      amount: this.retvalAmount(result.retval),
      hash: result.hash,
    }
  }

  async withdrawFees(recipient: string, options: InvokeOptions): Promise<TradeResult> {
    const result = await this.invoke('withdraw_fees', [address(recipient)], options)
    this.assertSuccess(result, 'withdraw_fees')
    return {
      amount: this.retvalAmount(result.retval),
      hash: result.hash,
    }
  }

  async quoteBuy(
    amountOut: string,
    options: ReadOptions = {},
  ): Promise<{ cost: string; fee: string }> {
    const retval = await this.read('quote_buy', [i128(amountOut)], options)
    const native = retval ? (scValToNative(retval) as unknown[]) : ['0', '0']
    return {
      cost: String(native[0] ?? '0'),
      fee: String(native[1] ?? '0'),
    }
  }

  async quoteSell(
    amountIn: string,
    options: ReadOptions = {},
  ): Promise<{ payout: string; fee: string }> {
    const retval = await this.read('quote_sell', [i128(amountIn)], options)
    const native = retval ? (scValToNative(retval) as unknown[]) : ['0', '0']
    return {
      payout: String(native[0] ?? '0'),
      fee: String(native[1] ?? '0'),
    }
  }

  async getReserveAsset(options: ReadOptions = {}): Promise<string> {
    const retval = await this.read('get_reserve_asset', [], options)
    return retval ? String(scValToNative(retval)) : ''
  }

  async getPrice(options: ReadOptions = {}): Promise<string> {
    const retval = await this.read('get_price', [], options)
    return this.retvalAmount(retval)
  }

  async getReserve(options: ReadOptions = {}): Promise<string> {
    const retval = await this.read('get_reserve', [], options)
    return this.retvalAmount(retval)
  }

  async getTokensSold(options: ReadOptions = {}): Promise<string> {
    const retval = await this.read('get_tokens_sold', [], options)
    return this.retvalAmount(retval)
  }

  async getMarketCap(options: ReadOptions = {}): Promise<string> {
    const retval = await this.read('get_market_cap', [], options)
    return this.retvalAmount(retval)
  }

  async getFeeRate(options: ReadOptions = {}): Promise<string> {
    const retval = await this.read('get_fee_rate', [], options)
    return this.retvalAmount(retval)
  }

  async getAdminFees(options: ReadOptions = {}): Promise<string> {
    const retval = await this.read('get_admin_fees', [], options)
    return this.retvalAmount(retval)
  }

  async getCurveInfo(options: ReadOptions = {}): Promise<CurveInfo> {
    const retval = await this.read('get_curve_info', [], options)
    return retval ? this.decodeCurveInfo(scValToNative(retval)) : this.emptyCurveInfo()
  }

  getContractId(): string {
    return this.contractId
  }

  private encodeCurveParams(params: CurveParams): xdr.ScVal {
    return structVal({
      virtual_xlm_reserve: i128(params.virtual_xlm_reserve),
      virtual_token_reserve: i128(params.virtual_token_reserve),
      curve_supply: i128(params.curve_supply),
    })
  }

  private decodeCurveInfo(native: unknown): CurveInfo {
    if (native && typeof native === 'object' && !Array.isArray(native)) {
      const rec = native as Record<string, unknown>
      const p = (rec.params ?? {}) as Record<string, unknown>
      return {
        token_id: String(rec.token_id ?? ''),
        reserve_asset: String(rec.reserve_asset ?? ''),
        params: {
          virtual_xlm_reserve: String(p.virtual_xlm_reserve ?? '0'),
          virtual_token_reserve: String(p.virtual_token_reserve ?? '0'),
          curve_supply: String(p.curve_supply ?? '0'),
        },
        reserve: String(rec.reserve ?? '0'),
        tokens_sold: String(rec.tokens_sold ?? '0'),
        price: String(rec.price ?? '0'),
        market_cap: String(rec.market_cap ?? '0'),
        admin: String(rec.admin ?? ''),
        fee_rate: String(rec.fee_rate ?? '0'),
        cap: String(rec.cap ?? '0'),
        graduated: Boolean(rec.graduated),
        admin_fees: String(rec.admin_fees ?? '0'),
      }
    }
    return this.emptyCurveInfo()
  }

  private emptyCurveInfo(): CurveInfo {
    return {
      token_id: '',
      reserve_asset: '',
      params: {
        virtual_xlm_reserve: '0',
        virtual_token_reserve: '0',
        curve_supply: '0',
      },
      reserve: '0',
      tokens_sold: '0',
      price: '0',
      market_cap: '0',
      admin: '',
      fee_rate: '0',
      cap: '0',
      graduated: false,
      admin_fees: '0',
    }
  }

  private assertSuccess(result: InvokeResult, method: string): void {
    if (result.status === SorobanRpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(
        `Transaction failed (${method}): ${result.error || 'unknown error'} (tx: ${result.hash})`,
      )
    }
  }

  private retvalAmount(retval?: xdr.ScVal): string {
    if (!retval) {
      return '0'
    }
    return scValToNative(retval).toString()
  }

  private read(
    method: string,
    args: xdr.ScVal[],
    options: ReadOptions = {},
  ): Promise<xdr.ScVal | undefined> {
    return this.client.read(this.contractId, method, args, options)
  }

  private invoke(
    method: string,
    args: xdr.ScVal[],
    options: InvokeOptions,
  ): Promise<InvokeResult> {
    return this.client.invoke(this.contractId, method, args, options)
  }
}
