#!/usr/bin/env bash
set -euo pipefail

echo "Deploying ForgeX contracts to Stellar Testnet..."

cd "$(dirname "$0")/.."

command -v soroban &>/dev/null || { echo "Error: soroban CLI not found. Install with: cargo install soroban-cli"; exit 1; }

export SOROBAN_RPC_URL="${SOROBAN_RPC_URL:-https://soroban-testnet.stellar.org}"
export SOROBAN_NETWORK_PASSPHRASE="${SOROBAN_NETWORK_PASSPHRASE:-Test SDF Network ; September 2015}"
export SOROBAN_ACCOUNT="${SOROBAN_ACCOUNT:?SOROBAN_ACCOUNT (deployer secret key) not set}"

# Native XLM and Circle testnet USDC Stellar Asset Contracts.
XLM_SAC="${XLM_SAC:-CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC}"
USDC_SAC="${USDC_SAC:-CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA}"

echo "Building contracts..."
./scripts/build-contracts.sh

echo "Uploading Token WASM..."
TOKEN_WASM_HASH=$(soroban contract upload \
  --wasm target/wasm32v1-none/release/forgex_token.wasm \
  --rpc-url "$SOROBAN_RPC_URL" \
  --network-passphrase "$SOROBAN_NETWORK_PASSPHRASE" \
  --source-account "$SOROBAN_ACCOUNT")
echo "Token WASM hash: $TOKEN_WASM_HASH"

echo "Uploading Bonding Curve WASM..."
CURVE_WASM_HASH=$(soroban contract upload \
  --wasm target/wasm32v1-none/release/forgex_bonding_curve.wasm \
  --rpc-url "$SOROBAN_RPC_URL" \
  --network-passphrase "$SOROBAN_NETWORK_PASSPHRASE" \
  --source-account "$SOROBAN_ACCOUNT")
echo "Bonding Curve WASM hash: $CURVE_WASM_HASH"

echo "Deploying Factory contract..."
FACTORY_ID=$(soroban contract deploy \
  --wasm target/wasm32v1-none/release/forgex_factory.wasm \
  --rpc-url "$SOROBAN_RPC_URL" \
  --network-passphrase "$SOROBAN_NETWORK_PASSPHRASE" \
  --source-account "$SOROBAN_ACCOUNT")
echo "Factory contract ID: $FACTORY_ID"

echo "Initializing Factory (admin + trusted WASM hashes)..."
soroban contract invoke \
  --id "$FACTORY_ID" \
  --rpc-url "$SOROBAN_RPC_URL" \
  --network-passphrase "$SOROBAN_NETWORK_PASSPHRASE" \
  --source-account "$SOROBAN_ACCOUNT" \
  -- initialize \
  --admin "$SOROBAN_ACCOUNT" \
  --token-wasm-hash "$TOKEN_WASM_HASH" \
  --curve-wasm-hash "$CURVE_WASM_HASH" \
  --reserve-asset "$XLM_SAC"

echo "Approving USDC as a reserve asset..."
soroban contract invoke \
  --id "$FACTORY_ID" \
  --rpc-url "$SOROBAN_RPC_URL" \
  --network-passphrase "$SOROBAN_NETWORK_PASSPHRASE" \
  --source-account "$SOROBAN_ACCOUNT" \
  -- set_reserve_allowed \
  --asset "$USDC_SAC" \
  --allowed true

echo "Deploying standalone Bonding Curve contract (legacy trading singleton)..."
BONDING_CURVE_ID=$(soroban contract deploy \
  --wasm target/wasm32v1-none/release/forgex_bonding_curve.wasm \
  --rpc-url "$SOROBAN_RPC_URL" \
  --network-passphrase "$SOROBAN_NETWORK_PASSPHRASE" \
  --source-account "$SOROBAN_ACCOUNT")
echo "Bonding Curve contract ID: $BONDING_CURVE_ID"

cat > .env.testnet <<ENV
SOROBAN_NETWORK=testnet
SOROBAN_RPC_URL=$SOROBAN_RPC_URL
SOROBAN_NETWORK_PASSPHRASE=$SOROBAN_NETWORK_PASSPHRASE
FACTORY_CONTRACT_ID=$FACTORY_ID
BONDING_CURVE_CONTRACT_ID=$BONDING_CURVE_ID
TOKEN_WASM_HASH=$TOKEN_WASM_HASH
CURVE_WASM_HASH=$CURVE_WASM_HASH
ENV

echo "Deployment complete. Contract IDs saved to .env.testnet"
