'use client'

import { useState, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import { parseTokenAmount } from '@forgex/sdk'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { useWalletStore } from '../../hooks/useWallet'
import { useSoroban } from '../../hooks/useSoroban'
import { useToastStore } from '../../hooks/useToast'
import { FACTORY_CONTRACT_ID, CURVE_DEFAULTS, RESERVE_ASSETS, type ReserveAssetKey } from '../../lib/constants'

const steps = [
  { id: 1, label: 'Token Info' },
  { id: 2, label: 'Supply & Fee' },
  { id: 3, label: 'Optional Details' },
  { id: 4, label: 'Review' },
]

export function CreateTokenForm() {
  const router = useRouter()
  const { isConnected, isConnecting, address, connect, network, signTransaction } =
    useWalletStore()
  const { addToast, updateToast } = useToastStore()
  const soroban = useSoroban()

  const [currentStep, setCurrentStep] = useState(1)
  const [name, setName] = useState('')
  const [symbol, setSymbol] = useState('')
  const [maxSupply, setMaxSupply] = useState('1000000000')
  const [decimals, setDecimals] = useState('7')
  const [feeBps, setFeeBps] = useState(String(CURVE_DEFAULTS.feeRateBps))
  const [reserveAssetKey, setReserveAssetKey] = useState<ReserveAssetKey>('XLM')
  const [description, setDescription] = useState('')
  const [imageUri, setImageUri] = useState('')
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [txError, setTxError] = useState<string | null>(null)
  const [createdResult, setCreatedResult] = useState<{
    tokenId: string
    curveId: string
    txHash: string
  } | null>(null)

  const errors = useMemo(() => {
    const errs: Record<string, string> = {}
    const trimmedName = name.trim()
    if (!trimmedName) errs.name = 'Token name is required'
    else if (trimmedName.length > 32) errs.name = 'Max 32 characters'

    const trimmedSymbol = symbol.trim().toUpperCase()
    if (!trimmedSymbol) errs.symbol = 'Symbol is required'
    else if (!/^[A-Z0-9]{1,12}$/.test(trimmedSymbol))
      errs.symbol = '1-12 alphanumeric characters'

    const numSupply = Number(maxSupply.trim())
    if (!maxSupply.trim()) errs.maxSupply = 'Required'
    else if (Number.isNaN(numSupply) || !Number.isInteger(numSupply) || numSupply < 800_000_000)
      errs.maxSupply = 'Must be an integer >= 800,000,000 (curve supply)'

    const numDec = Number(decimals.trim())
    if (!decimals.trim()) errs.decimals = 'Required'
    else if (Number.isNaN(numDec) || numDec !== 7)
      errs.decimals = 'Must be 7 (matches XLM stroop precision)'

    const numFee = Number(feeBps.trim())
    if (Number.isNaN(numFee) || !Number.isInteger(numFee) || numFee < 0 || numFee > 100)
      errs.feeBps = '0 to 100 bps (hard-capped at 1%)'

    if (description.length > 500) errs.description = 'Max 500 characters'

    const trimmedUri = imageUri.trim()
    if (
      trimmedUri &&
      !trimmedUri.startsWith('https://') &&
      !trimmedUri.startsWith('ipfs://')
    )
      errs.imageUri = 'Must start with https:// or ipfs://'

    return errs
  }, [name, symbol, maxSupply, decimals, feeBps, description, imageUri])

  const markTouched = (field: string) => {
    setTouched((prev) => ({ ...prev, [field]: true }))
  }

  const canProceed = (step: number) => {
    if (step === 1) return !errors.name && !errors.symbol && name.trim() && symbol.trim()
    if (step === 2)
      return (
        !errors.maxSupply &&
        !errors.decimals &&
        !errors.feeBps &&
        maxSupply.trim() &&
        decimals.trim()
      )
    return true
  }

  const handleSubmit = async () => {
    if (!isConnected || !address) {
      await connect()
      return
    }
    if (!signTransaction) {
      setTxError('Wallet signer is not available. Connect Freighter and try again.')
      return
    }
    if (!FACTORY_CONTRACT_ID) {
      setTxError('Factory contract ID is not configured.')
      return
    }

    setTxError(null)
    setIsSubmitting(true)

    const sym = symbol.trim().toUpperCase()
    const pendingToastId = addToast({
      type: 'pending',
      title: 'Forging Token On-Chain',
      message: `Deploying $${sym} token and constant-product curve on Stellar ${network}...`,
    })

    try {
      const dec = parseInt(decimals, 10) || 7
      const maxSupplyBaseUnits = parseTokenAmount(maxSupply.trim(), dec).toString()
      const params = {
        name: name.trim(),
        symbol: sym,
        decimals: dec,
        max_supply: maxSupplyBaseUnits,
        image_uri: imageUri.trim(),
        description: description.trim(),
        curve_params: {
          virtual_xlm_reserve: CURVE_DEFAULTS.virtualXlmReserve.toString(),
          virtual_token_reserve: CURVE_DEFAULTS.virtualTokenReserve.toString(),
          curve_supply: CURVE_DEFAULTS.curveSupply.toString(),
        },
        fee_rate: String(parseInt(feeBps, 10) || 0),
      }

      const result =
        reserveAssetKey === 'XLM'
          ? await soroban.createToken(FACTORY_CONTRACT_ID, address, params, {
              sourceAccount: address,
              signers: [signTransaction],
            })
          : await soroban.createTokenWithReserve(
              FACTORY_CONTRACT_ID,
              address,
              params,
              RESERVE_ASSETS[reserveAssetKey].contractId,
              {
                sourceAccount: address,
                signers: [signTransaction],
              },
            )

      updateToast(pendingToastId, {
        type: 'success',
        title: 'Token Forged On-Chain!',
        message: `$${sym} deployed with curve as permanent token admin.`,
        txHash: result.hash,
        explorerUrl: `https://stellar.expert/explorer/${network}/tx/${result.hash}`,
        durationMs: 7000,
      })

      setCreatedResult({
        tokenId: result.tokenId,
        curveId: result.curveId,
        txHash: result.hash,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create token'
      updateToast(pendingToastId, {
        type: 'error',
        title: 'Creation Failed',
        message: msg,
        durationMs: 7000,
      })
      setTxError(msg)
    } finally {
      setIsSubmitting(false)
    }
  }

  if (createdResult) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        className="bg-card rounded-lg border border-success/30 p-8 text-center space-y-4"
      >
        <div className="w-12 h-12 bg-success/10 text-success rounded-full flex items-center justify-center mx-auto">
          <svg
            aria-hidden="true"
            className="w-6 h-6"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.5}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h3 className="text-lg font-semibold text-foreground">Token Deployed On-Chain</h3>
        <p className="text-sm text-muted-foreground">
          The bonding curve is permanently set as the token admin. You cannot mint, seize,
          pause, revoke, upgrade, or raise fees.
        </p>
        <div className="bg-muted p-3 rounded-md text-xs font-mono break-all text-left space-y-1.5">
          <div>
            <span className="text-muted-foreground">Token: </span>
            <a
              href={`https://stellar.expert/explorer/${network}/contract/${createdResult.tokenId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-primary"
            >
              {createdResult.tokenId}
            </a>
          </div>
          <div>
            <span className="text-muted-foreground">Curve: </span>
            <a
              href={`https://stellar.expert/explorer/${network}/contract/${createdResult.curveId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-primary"
            >
              {createdResult.curveId}
            </a>
          </div>
          <div>
            <span className="text-muted-foreground">Tx: </span>
            <a
              href={`https://stellar.expert/explorer/${network}/tx/${createdResult.txHash}`}
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-primary"
            >
              {createdResult.txHash}
            </a>
          </div>
        </div>
        <div className="flex justify-center gap-3 pt-2">
          <Button onClick={() => router.push(`/token/${createdResult.tokenId}`)}>
            View & Trade
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setCreatedResult(null)
              setName('')
              setSymbol('')
              setCurrentStep(1)
            }}
          >
            Create Another
          </Button>
        </div>
      </motion.div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Step Indicator */}
      <div className="flex items-center gap-2">
        {steps.map((step, i) => (
          <div key={step.id} className="flex items-center gap-2 flex-1">
            <div className="flex items-center gap-2 flex-1">
              <div
                aria-hidden="true"
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 transition-colors ${
                  currentStep >= step.id
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground border border-border'
                }`}
              >
                {currentStep > step.id ? '✓' : step.id}
              </div>
              <span
                className={`text-xs font-medium hidden sm:block ${
                  currentStep >= step.id ? 'text-foreground' : 'text-muted-foreground'
                }`}
              >
                {step.label}
              </span>
            </div>
            {i < steps.length - 1 && (
              <div
                className={`h-px flex-1 ${
                  currentStep > step.id ? 'bg-primary' : 'bg-border'
                }`}
              />
            )}
          </div>
        ))}
      </div>

      {txError && (
        <div
          role="alert"
          className="bg-destructive/10 border border-destructive/20 text-destructive p-3 rounded-md text-sm break-words"
        >
          {txError}
        </div>
      )}

      <AnimatePresence initial={false}>
        <motion.div
          key={currentStep}
          initial={{ opacity: 0, x: 8 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -8 }}
          transition={{ duration: 0.2 }}
          className="bg-card rounded-lg border border-border p-6"
        >
          {currentStep === 1 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Token Identity</h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Choose a unique name and ticker (1-32 chars).
                </p>
              </div>
              <Input
                label="Token Name *"
                placeholder="e.g. Stellar Orbit"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => markTouched('name')}
                error={touched.name ? errors.name : undefined}
              />
              <Input
                label="Token Symbol *"
                placeholder="e.g. ORBIT"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                onBlur={() => markTouched('symbol')}
                error={touched.symbol ? errors.symbol : undefined}
              />
            </div>
          )}

          {currentStep === 2 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Supply & Immutable Fee
                </h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Parameters are locked on-chain at creation and cannot be changed later.
                </p>
              </div>
              <Input
                label="Max Supply *"
                type="number"
                placeholder="1000000000"
                value={maxSupply}
                onChange={(e) => setMaxSupply(e.target.value)}
                onBlur={() => markTouched('maxSupply')}
                error={touched.maxSupply ? errors.maxSupply : undefined}
              />
              <Input
                label="Decimals *"
                type="number"
                value={decimals}
                onChange={(e) => setDecimals(e.target.value)}
                onBlur={() => markTouched('decimals')}
                error={touched.decimals ? errors.decimals : undefined}
              />
              <Input
                label="Immutable Creator Fee (bps, 0-100 = 0%-1%)"
                type="number"
                min={0}
                max={100}
                value={feeBps}
                onChange={(e) => setFeeBps(e.target.value)}
                onBlur={() => markTouched('feeBps')}
                error={touched.feeBps ? errors.feeBps : undefined}
              />
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-foreground block">
                  Reserve Asset
                </label>
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Reserve Asset">
                  {(['XLM', 'USDC'] as ReserveAssetKey[]).map((key) => {
                    const asset = RESERVE_ASSETS[key]
                    const active = reserveAssetKey === key
                    return (
                      <button
                        key={key}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setReserveAssetKey(key)}
                        className={`min-h-[48px] px-3 py-2 text-left border-2 transition-colors cursor-pointer ${
                          active
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-foreground bg-transparent text-foreground hover:border-primary'
                        }`}
                      >
                        <div className="text-sm font-bold">{asset.symbol}</div>
                        <div className={`text-[11px] ${active ? 'text-primary-foreground/85' : 'text-muted-foreground'}`}>
                          {asset.label}
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
              <div className="bg-muted/50 border border-border p-3 text-xs text-muted-foreground space-y-1">
                <p>
                  <strong className="text-foreground">Constant-Product Curve:</strong>{' '}
                  2,000 {reserveAssetKey} virtual reserve · 1B virtual tokens · 800M curve supply (8,000 {reserveAssetKey}
                  {' '}to sell out, 25x price growth).
                </p>
                <p>
                  <strong className="text-foreground">Anti-Rug Lock:</strong> Curve is set as
                  token admin. Creator cannot mint, seize, pause, freeze, or raise fees.
                </p>
              </div>
            </div>
          )}

          {currentStep === 3 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Optional Details</h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Add an icon URL and short description.
                </p>
              </div>
              <Input
                label="Image URL"
                placeholder="https://... or ipfs://..."
                value={imageUri}
                onChange={(e) => setImageUri(e.target.value)}
                onBlur={() => markTouched('imageUri')}
                error={touched.imageUri ? errors.imageUri : undefined}
              />
              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <label
                    htmlFor="token-description"
                    className="text-sm font-medium text-muted-foreground"
                  >
                    Description
                  </label>
                  <span className="text-xs text-muted-foreground">
                    {description.length}/500
                  </span>
                </div>
                <textarea
                  id="token-description"
                  rows={3}
                  className="w-full px-3 py-2 rounded-md bg-background border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                  placeholder="Tell traders about your token..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  onBlur={() => markTouched('description')}
                />
                {touched.description && errors.description && (
                  <p className="text-xs text-destructive">{errors.description}</p>
                )}
              </div>
            </div>
          )}

          {currentStep === 4 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Review & Launch</h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Sign with Freighter to deploy real token & curve contracts on Stellar{' '}
                  {network}.
                </p>
              </div>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between py-2 border-b border-border">
                  <span className="text-muted-foreground">Name</span>
                  <span className="font-medium text-foreground">{name}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-border">
                  <span className="text-muted-foreground">Symbol</span>
                  <span className="font-medium text-foreground">
                    ${symbol.toUpperCase()}
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-border">
                  <span className="text-muted-foreground">Max Supply</span>
                  <span className="font-mono font-medium text-foreground">{maxSupply}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-border">
                  <span className="text-muted-foreground">Reserve Asset</span>
                  <span className="font-mono font-medium text-foreground">
                    {RESERVE_ASSETS[reserveAssetKey].label}
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-border">
                  <span className="text-muted-foreground">Immutable Fee</span>
                  <span className="font-mono font-medium text-foreground">
                    {(Number(feeBps) / 100).toFixed(2)}% ({feeBps} bps)
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-border">
                  <span className="text-muted-foreground">Token Admin</span>
                  <span className="font-mono text-xs text-success">
                    Bonding Curve (creator locked out)
                  </span>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      {/* Navigation */}
      <div className="flex justify-between">
        {currentStep > 1 ? (
          <Button variant="secondary" onClick={() => setCurrentStep((s) => s - 1)}>
            Back
          </Button>
        ) : (
          <div />
        )}

        {currentStep < 4 ? (
          !isConnected ? (
            <Button onClick={connect} disabled={isConnecting}>
              {isConnecting ? 'Connecting...' : 'Connect Freighter'}
            </Button>
          ) : (
            <Button
              onClick={() => setCurrentStep((s) => s + 1)}
              disabled={!canProceed(currentStep)}
            >
              Continue
            </Button>
          )
        ) : (
          <Button onClick={handleSubmit} disabled={isSubmitting}>
            {isSubmitting
              ? 'Forging On-Chain...'
              : !isConnected
                ? 'Connect Freighter'
                : 'Launch Token'}
          </Button>
        )}
      </div>
    </div>
  )
}
