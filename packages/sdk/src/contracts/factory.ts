import { SorobanRpc, scValToNative, xdr } from '@stellar/stellar-sdk'

import type { InvokeOptions, InvokeResult, ReadOptions, SorobanClient } from '../client'
import { address, bool, bytesN32, i128, structVal, u32, u64 } from '../abi'
import type { CreateTokenParams, TokenInfo } from '../types/token'
import type { CurveParams } from '../types/curve'

export class FactoryClient {
  constructor(
    private client: SorobanClient,
    private contractId: string,
  ) {}

  async initialize(
    admin: string,
    tokenWasmHash: string,
    curveWasmHash: string,
    reserveAsset: string,
    options: InvokeOptions,
  ): Promise<InvokeResult> {
    const result = await this.invoke(
      'initialize',
      [
        address(admin),
        bytesN32(tokenWasmHash),
        bytesN32(curveWasmHash),
        address(reserveAsset),
      ],
      options,
    )
    this.assertSuccess(result, 'initialize')
    return result
  }

  /**
   * Forges a token in one call: the factory deploys the token + bonding
   * curve contracts, makes the curve the permanent token admin, initializes
   * the curve with an immutable fee (0-100 bps), and registers the pair.
   */
  async createToken(
    creator: string,
    params: CreateTokenParams,
    options: InvokeOptions,
  ): Promise<{ tokenId: string; curveId: string; hash: string }> {
    const result = await this.invoke(
      'create_token',
      [address(creator), this.encodeCreateTokenParams(params)],
      options,
    )
    this.assertSuccess(result, 'create_token')
    const native = result.retval
      ? (scValToNative(result.retval) as unknown[])
      : []
    return {
      tokenId: String(native[0]),
      curveId: String(native[1]),
      hash: result.hash,
    }
  }

  /**
   * Forges a token backed by an admin-approved reserve asset SAC (e.g. Testnet
   * USDC) instead of the factory's default native XLM SAC. Fails with
   * `ReserveNotAllowed` (contract error 10) for any other reserve.
   */
  async createTokenWithReserve(
    creator: string,
    params: CreateTokenParams,
    reserveAsset: string,
    options: InvokeOptions,
  ): Promise<{ tokenId: string; curveId: string; hash: string }> {
    const result = await this.invoke(
      'create_token_with_reserve',
      [address(creator), this.encodeCreateTokenParams(params), address(reserveAsset)],
      options,
    )
    this.assertSuccess(result, 'create_token_with_reserve')
    const native = result.retval
      ? (scValToNative(result.retval) as unknown[])
      : []
    return {
      tokenId: String(native[0]),
      curveId: String(native[1]),
      hash: result.hash,
    }
  }

  async getReserveAsset(options: ReadOptions = {}): Promise<string> {
    const retval = await this.read('get_reserve_asset', [], options)
    return retval ? String(scValToNative(retval)) : ''
  }

  /** Whether new launches may use `asset` as their reserve. */
  async isReserveAllowed(asset: string, options: ReadOptions = {}): Promise<boolean> {
    const retval = await this.read('is_reserve_allowed', [address(asset)], options)
    return retval ? Boolean(scValToNative(retval)) : false
  }

  /** Approves or withdraws a reserve asset for future launches. Admin only. */
  async setReserveAllowed(
    asset: string,
    allowed: boolean,
    options: InvokeOptions,
  ): Promise<InvokeResult> {
    const result = await this.invoke(
      'set_reserve_allowed',
      [address(asset), bool(allowed)],
      options,
    )
    this.assertSuccess(result, 'set_reserve_allowed')
    return result
  }

  async getAllTokens(options: ReadOptions = {}): Promise<TokenInfo[]> {
    const retval = await this.read('get_all_tokens', [], options)
    if (!retval || retval.switch() === xdr.ScValType.scvVoid()) {
      return []
    }
    return (scValToNative(retval) as unknown[]).map((row) =>
      this.decodeTokenInfo(row),
    )
  }

  async getToken(
    tokenId: string,
    options: ReadOptions = {},
  ): Promise<TokenInfo> {
    const retval = await this.read('get_token', [address(tokenId)], options)
    return retval ? this.decodeTokenInfo(scValToNative(retval)) : this.emptyTokenInfo()
  }

  async getTokenCount(options: ReadOptions = {}): Promise<string> {
    const retval = await this.read('get_token_count', [], options)
    return retval ? scValToNative(retval).toString() : '0'
  }

  async getTokensPaginated(
    offset: number | bigint,
    limit: number | bigint,
    options: ReadOptions = {},
  ): Promise<TokenInfo[]> {
    const retval = await this.read(
      'get_tokens_paginated',
      [u64(offset), u64(limit)],
      options,
    )
    if (!retval || retval.switch() === xdr.ScValType.scvVoid()) {
      return []
    }
    return (scValToNative(retval) as unknown[][]).map((row) =>
      this.decodeTokenInfo(row),
    )
  }

  getContractId(): string {
    return this.contractId
  }

  private encodeCreateTokenParams(params: CreateTokenParams): xdr.ScVal {
    return structVal({
      name: xdr.ScVal.scvString(params.name),
      symbol: xdr.ScVal.scvString(params.symbol),
      decimals: u32(params.decimals),
      max_supply: i128(params.max_supply),
      image_uri: xdr.ScVal.scvString(params.image_uri),
      description: xdr.ScVal.scvString(params.description),
      curve_params: this.encodeCurveParams(params.curve_params),
      fee_rate: i128(params.fee_rate),
    })
  }

  private encodeCurveParams(params: CurveParams): xdr.ScVal {
    return structVal({
      virtual_xlm_reserve: i128(params.virtual_xlm_reserve),
      virtual_token_reserve: i128(params.virtual_token_reserve),
      curve_supply: i128(params.curve_supply),
    })
  }

  private decodeTokenInfo(native: unknown): TokenInfo {
    if (native && typeof native === 'object' && !Array.isArray(native)) {
      const rec = native as Record<string, unknown>
      return {
        token_id: String(rec.token_id ?? ''),
        curve_id: String(rec.curve_id ?? ''),
        creator: String(rec.creator ?? ''),
        name: String(rec.name ?? ''),
        symbol: String(rec.symbol ?? ''),
        decimals: Number(rec.decimals ?? 0),
        max_supply: String(rec.max_supply ?? '0'),
        image_uri: String(rec.image_uri ?? ''),
        description: String(rec.description ?? ''),
        created_at: Number(rec.created_at ?? 0),
      }
    }

    const row = (native ?? []) as unknown[]
    return {
      token_id: String(row[0] ?? ''),
      curve_id: String(row[1] ?? ''),
      creator: String(row[2] ?? ''),
      name: String(row[3] ?? ''),
      symbol: String(row[4] ?? ''),
      decimals: Number(row[5] ?? 0),
      max_supply: String(row[6] ?? '0'),
      image_uri: String(row[7] ?? ''),
      description: String(row[8] ?? ''),
      created_at: Number(row[9] ?? 0),
    }
  }

  private emptyTokenInfo(): TokenInfo {
    return {
      token_id: '',
      curve_id: '',
      creator: '',
      name: '',
      symbol: '',
      decimals: 0,
      max_supply: '0',
      image_uri: '',
      description: '',
      created_at: 0,
    }
  }

  private assertSuccess(result: InvokeResult, method: string): void {
    if (result.status === SorobanRpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(
        `Transaction failed (${method}): ${result.error || 'unknown error'} (tx: ${result.hash})`,
      )
    }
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
