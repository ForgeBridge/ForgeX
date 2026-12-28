'use client'

import { create } from 'zustand'
import { usePrivy } from '@privy-io/react-auth'
import { useSignRawHash } from '@privy-io/react-auth/extended-chains'
import { NETWORKS, DEFAULT_NETWORK } from '../lib/constants'
import { isPrivyConfigured } from '../components/providers/PrivyProvider'

export type SupportedNetwork = 'testnet' | 'mainnet'

export interface WalletState {
  address: string | null
  balance: string | null
  isConnected: boolean
  isConnecting: boolean
  isFunding: boolean
  error: string | null
  network: SupportedNetwork
  networkPassphrase: string | null
  isNetworkMismatch: boolean
  lastBalanceUpdate: number | null
  setNetwork: (network: SupportedNetwork) => void
  connect: () => Promise<void>
  disconnect: () => void
  clearError: () => void
  checkNetwork: () => Promise<void>
  fetchBalance: () => Promise<void>
  fundTestnet: () => Promise<boolean>
  setBalance: (balance: string | null) => void
  /** Pass as an SDK signer. Returns signed XDR. */
  signTransaction: ((envelopeXdr: string) => Promise<string>) | null
}

function makeFreighterSigner(
  address: string,
  getNetwork: () => SupportedNetwork,
): (envelopeXdr: string) => Promise<string> {
  return async (envelopeXdr: string): Promise<string> => {
    const freighter = await import('@stellar/freighter-api')
    const network = getNetwork()
    const networkPassphrase = NETWORKS[network].networkPassphrase
    const res = await freighter.signTransaction(envelopeXdr, {
      networkPassphrase,
      address,
    })
    if (res.error) {
      throw new Error(
        typeof res.error === 'string'
          ? res.error
          : res.error.message || 'Freighter rejected transaction signing',
      )
    }
    if (!res.signedTxXdr) {
      throw new Error('Freighter did not return a signed transaction')
    }
    return res.signedTxXdr
  }
}

export const useWalletStore = create<WalletState>((set, get) => ({
  address: null,
  balance: null,
  isConnected: false,
  isConnecting: false,
  isFunding: false,
  error: null,
  network:
    (process.env.NEXT_PUBLIC_DEFAULT_NETWORK as SupportedNetwork) ||
    DEFAULT_NETWORK,
  networkPassphrase: null,
  isNetworkMismatch: false,
  lastBalanceUpdate: null,
  signTransaction: null,

  setBalance: (balance: string | null) =>
    set({ balance, lastBalanceUpdate: Date.now() }),

  setNetwork: (network: SupportedNetwork) => {
    const { networkPassphrase, isConnected } = get()
    const expectedPassphrase = NETWORKS[network]?.networkPassphrase
    const isMismatch = Boolean(
      isConnected &&
        networkPassphrase &&
        networkPassphrase !== expectedPassphrase,
    )
    set({ network, isNetworkMismatch: isMismatch })
  },

  checkNetwork: async () => {
    const { isConnected, network } = get()
    if (!isConnected) return
    const expectedPassphrase = NETWORKS[network]?.networkPassphrase
    try {
      const freighter = await import('@stellar/freighter-api')
      const details = await freighter.getNetworkDetails()
      if (!details.error && details.networkPassphrase) {
        set({
          networkPassphrase: details.networkPassphrase,
          isNetworkMismatch: details.networkPassphrase !== expectedPassphrase,
        })
        return
      }
    } catch {
      // Non-Freighter or non-browser environment
    }
    set({ networkPassphrase: expectedPassphrase, isNetworkMismatch: false })
  },

  fetchBalance: async () => {
    const { address, isConnected, network } = get()
    if (!address || !isConnected) {
      set({ balance: null })
      return
    }
    try {
      const horizonUrl = NETWORKS[network]?.horizonUrl
      if (!horizonUrl) return
      const response = await fetch(`${horizonUrl}/accounts/${address}`)
      if (response.status === 404) {
        // Account exists in wallet but is not yet funded on-chain.
        set({ balance: '0', lastBalanceUpdate: Date.now() })
        return
      }
      if (!response.ok) return
      const data = (await response.json()) as {
        balances?: Array<{ asset_type: string; balance: string }>
      }
      const native = data.balances?.find((b) => b.asset_type === 'native')
      if (native?.balance !== undefined) {
        const formatted = Number.parseFloat(native.balance).toFixed(2)
        set({ balance: formatted, lastBalanceUpdate: Date.now() })
      }
    } catch {
      // Leave existing balance unchanged on transient network failure
    }
  },

  fundTestnet: async () => {
    const { address, network } = get()
    if (!address || network !== 'testnet') return false
    set({ isFunding: true, error: null })
    try {
      const res = await fetch(
        `https://friendbot.stellar.org?addr=${encodeURIComponent(address)}`,
      )
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        // Friendbot returns 400 if already funded; refresh balance either way.
        if (!text.includes('createAccountAlreadyExist')) {
          throw new Error(text || `Friendbot failed (${res.status})`)
        }
      }
      await get().fetchBalance()
      return true
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to fund testnet wallet'
      set({ error: msg })
      return false
    } finally {
      set({ isFunding: false })
    }
  },

  connect: async () => {
    set({ isConnecting: true, error: null })
    try {
      const freighter = await import('@stellar/freighter-api')
      const connected = await freighter.isConnected()
      if (!connected.isConnected) {
        throw new Error(
          'Freighter wallet extension not detected. Install Freighter (freighter.app) and refresh.',
        )
      }

      const access = await freighter.requestAccess()
      if (access.error) {
        throw new Error(
          typeof access.error === 'string'
            ? access.error
            : access.error.message || 'Wallet connection was rejected',
        )
      }
      if (!access.address) {
        throw new Error('No Stellar public key returned by Freighter')
      }

      const details = await freighter.getNetworkDetails()
      const currentNetwork = get().network
      const expectedPassphrase = NETWORKS[currentNetwork].networkPassphrase
      const actualPassphrase =
        !details.error && details.networkPassphrase
          ? details.networkPassphrase
          : expectedPassphrase

      set({
        address: access.address,
        isConnected: true,
        isConnecting: false,
        error: null,
        networkPassphrase: actualPassphrase,
        isNetworkMismatch: actualPassphrase !== expectedPassphrase,
        signTransaction: makeFreighterSigner(
          access.address,
          () => get().network,
        ),
      })
      await get().fetchBalance()
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to connect Freighter'
      set({ isConnecting: false, error: msg })
    }
  },

  disconnect: () => {
    set({
      address: null,
      balance: null,
      isConnected: false,
      isConnecting: false,
      isFunding: false,
      error: null,
      networkPassphrase: null,
      isNetworkMismatch: false,
      lastBalanceUpdate: null,
      signTransaction: null,
    })
  },

  clearError: () => {
    set({ error: null })
  },
}))

/**
 * Optional Privy bridge hook. Only activates if NEXT_PUBLIC_PRIVY_APP_ID is
 * configured; Freighter works directly via `useWalletStore().connect()` even
 * when Privy is not configured.
 */
export function usePrivyBridge() {
  const privyConfigured = isPrivyConfigured()
  const { ready, authenticated, user } = usePrivy()
  const { signRawHash } = useSignRawHash()

  if (!privyConfigured) return

  const stellarAddress = findStellarAddress(user)
  const current = useWalletStore.getState()
  if (
    ready &&
    authenticated &&
    stellarAddress &&
    !current.isConnected &&
    current.address !== stellarAddress
  ) {
    const passphrase = NETWORKS[current.network]?.networkPassphrase ?? null
    useWalletStore.setState({
      address: stellarAddress,
      isConnected: true,
      isConnecting: false,
      error: null,
      networkPassphrase: passphrase,
      isNetworkMismatch: false,
      signTransaction: makePrivySigner(
        signRawHash as any,
        stellarAddress,
        useWalletStore,
      ),
    })
    current.fetchBalance()
  }
}

function findStellarAddress(
  user: ReturnType<typeof usePrivy>['user'],
): string | null {
  if (!user?.wallet) return null
  const w = user.wallet
  if (typeof w?.address === 'string' && w.address.startsWith('G')) {
    return w.address
  }
  return null
}

function makePrivySigner(
  signRawHash: (input: {
    address: string
    chainType: string
    hash: `0x${string}`
  }) => Promise<{ signature: string }>,
  address: string,
  store: typeof useWalletStore,
) {
  return async (envelopeXdr: string): Promise<string> => {
    const { xdr, TransactionBuilder, StrKey } = await import(
      '@stellar/stellar-sdk'
    )
    const state = store.getState()
    const passphrase =
      state.networkPassphrase ?? NETWORKS[state.network]?.networkPassphrase ?? ''

    const tx = TransactionBuilder.fromXDR(envelopeXdr, passphrase)
    const txHash = tx.hash()
    const hashHex = `0x${Buffer.from(txHash).toString('hex')}`

    const { signature: sigHex } = await signRawHash({
      address,
      chainType: 'stellar',
      hash: hashHex as `0x${string}`,
    })

    const sigBytes = Buffer.from(sigHex.replace(/^0x/, ''), 'hex')
    const pubKeyBytes = StrKey.decodeEd25519PublicKey(address)
    const hintBytes = pubKeyBytes.slice(-4)
    const hintBuffer = Buffer.alloc(4)
    hintBuffer.set(hintBytes)

    const decoratedSig = new xdr.DecoratedSignature({
      hint: hintBuffer,
      signature: sigBytes,
    })

    const envelope = tx.toEnvelope()
    const v1Env = envelope.v1()
    const sigs = v1Env.signatures()
    sigs.push(decoratedSig)
    v1Env.signatures(sigs)
    const signedEnvelope = new (xdr.TransactionEnvelope as any).envelopeTypeTx(
      v1Env,
    )

    return signedEnvelope.toXDR('base64')
  }
}
