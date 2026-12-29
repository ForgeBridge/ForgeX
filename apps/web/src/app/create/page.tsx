'use client'

import { CreateTokenForm } from '../../components/tokens/CreateTokenForm'

export default function CreateTokenPage() {
  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-8 py-8">
      <div className="mb-8 border-b-2 border-foreground pb-4">
        <h1
          className="font-extrabold tracking-tight text-foreground text-4xl sm:text-5xl leading-none"
          style={{ fontStretch: '75%' }}
        >
          Launch a token
        </h1>
        <p className="text-sm sm:text-base text-muted-foreground mt-2">
          Deploy a SEP-41 token and constant-product bonding curve on Stellar Testnet. The curve is set as the permanent token admin.
        </p>
      </div>

      <CreateTokenForm />
    </div>
  )
}
