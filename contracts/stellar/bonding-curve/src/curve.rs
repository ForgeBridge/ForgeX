use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, token, Address, Env, IntoVal, String,
    Symbol,
};

use crate::math::{
    calculate_buy_cost, calculate_fee, calculate_price, calculate_sell_payout, validate_params,
    SCALE,
};

/// TTL extension constants (~30 days at ~5s per ledger).
const DAY_IN_LEDGERS: u32 = 17_280;
const INSTANCE_BUMP_AMOUNT: u32 = 30 * DAY_IN_LEDGERS;
const INSTANCE_LIFETIME_THRESHOLD: u32 = INSTANCE_BUMP_AMOUNT - DAY_IN_LEDGERS;
const PERSISTENT_BUMP_AMOUNT: u32 = 30 * DAY_IN_LEDGERS;
const PERSISTENT_LIFETIME_THRESHOLD: u32 = PERSISTENT_BUMP_AMOUNT - DAY_IN_LEDGERS;

/// Parameters of a constant-product bonding curve with virtual reserves.
///
/// The invariant is `(virtual_xlm_reserve + reserve) * (virtual_token_reserve - tokens_sold) >= k`
/// where `k = virtual_xlm_reserve * virtual_token_reserve`.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct CurveParams {
    /// Virtual reserve of the reserve asset (e.g. XLM in stroops). Must be > 0.
    pub virtual_xlm_reserve: i128,
    /// Virtual reserve of the token (in base units). Must be > `curve_supply`.
    pub virtual_token_reserve: i128,
    /// Maximum tokens that can be sold on the curve (in base units). Must be > 0.
    pub curve_supply: i128,
}

/// Current on-chain state of a deployed bonding curve. Returned by
/// [`BondingCurveContract::get_curve_info`].
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct CurveInfo {
    /// Address of the token contract this curve prices.
    pub token_id: Address,
    /// Address of the reserve asset (XLM Stellar Asset Contract by default).
    pub reserve_asset: Address,
    /// The curve's constant-product virtual-reserve parameters.
    pub params: CurveParams,
    /// Real reserve asset balance accumulated from buys and depleted by sells.
    pub reserve: i128,
    /// Total number of token base units issued through the curve so far.
    pub tokens_sold: i128,
    /// Current spot price per whole token (scaled by `SCALE = 10_000_000`).
    pub price: i128,
    /// Current market cap (`price * tokens_sold / SCALE`), in reserve asset base units.
    pub market_cap: i128,
    /// Admin allowed to manage the curve.
    pub admin: Address,
    /// Current fee rate in basis points.
    pub fee_rate: i128,
    /// Maximum tokens that can be sold.
    pub cap: i128,
    /// Whether the curve has graduated (reached cap).
    pub graduated: bool,
    /// Accumulated admin fees not yet withdrawn.
    pub admin_fees: i128,
}

/// A constant-product bonding curve with virtual reserves that holds real
/// reserve-asset funds (XLM SAC by default) and mints/burns real tokens.
#[contract]
pub struct BondingCurveContract;

const IN_FLIGHT: Symbol = symbol_short!("in_flight");

#[contractimpl]
impl BondingCurveContract {
    /// Configures the curve for a token and reserve asset. Can only be called
    /// once; a second call panics so admin, token, reserve asset, and reserve
    /// state can never be overwritten.
    pub fn initialize(
        env: Env,
        token_id: Address,
        reserve_asset: Address,
        curve_params: CurveParams,
        admin: Address,
    ) {
        if env.storage().instance().has(&"token_id") {
            panic!("bonding curve: already initialized");
        }
        validate_params(&curve_params);
        let cap = curve_params.curve_supply;
        env.storage().instance().set(&"token_id", &token_id);
        env.storage()
            .instance()
            .set(&"reserve_asset", &reserve_asset);
        env.storage().instance().set(&"curve_params", &curve_params);
        env.storage().instance().set(&"admin", &admin);
        env.storage().instance().set(&"fee_rate", &0i128);
        env.storage().instance().set(&"min_buy", &0i128);
        env.storage().instance().set(&"max_buy", &i128::MAX);
        env.storage().instance().set(&"min_sell", &0i128);
        env.storage().instance().set(&"max_sell", &i128::MAX);
        env.storage().instance().set(&"cap", &cap);
        env.storage().instance().set(&"graduated", &false);
        Self::set_persistent(&env, &"reserve", &0i128);
        Self::set_persistent(&env, &"tokens_sold", &0i128);
        Self::set_persistent(&env, &"admin_fees", &0i128);
        Self::extend_instance_ttl(&env);
    }

    /// Buys `amount_out` token base units for `buyer`, who must authorize the call.
    ///
    /// Transfers `cost + fee` of `reserve_asset` from `buyer` to this curve
    /// contract, updates reserve/supply/fee accounting, and mints `amount_out`
    /// tokens from `token_id` to `buyer`. Buy cost and fee round UP; zero-cost
    /// trades are rejected.
    pub fn buy(env: Env, buyer: Address, amount_out: i128, max_cost: i128, deadline: u64) -> i128 {
        buyer.require_auth();
        if env.ledger().timestamp() > deadline {
            panic!("bonding curve: buy deadline expired");
        }
        Self::enter(&env);
        if amount_out <= 0 {
            panic!("bonding curve: buy amount must be positive");
        }
        let min_buy: i128 = env.storage().instance().get(&"min_buy").unwrap_or(0);
        let max_buy: i128 = env
            .storage()
            .instance()
            .get(&"max_buy")
            .unwrap_or(i128::MAX);
        if amount_out < min_buy {
            panic!("bonding curve: buy amount below minimum");
        }
        if amount_out > max_buy {
            panic!("bonding curve: buy amount exceeds maximum");
        }
        let params: CurveParams = env.storage().instance().get(&"curve_params").unwrap();
        let cap: i128 = env
            .storage()
            .instance()
            .get(&"cap")
            .unwrap_or(params.curve_supply);
        let tokens_sold: i128 = env.storage().persistent().get(&"tokens_sold").unwrap();
        let new_tokens_sold = tokens_sold
            .checked_add(amount_out)
            .unwrap_or_else(|| panic!("bonding curve: buy supply overflow"));
        if new_tokens_sold > cap || new_tokens_sold > params.curve_supply {
            panic!("bonding curve: buy would exceed curve cap");
        }

        let fee_rate: i128 = env.storage().instance().get(&"fee_rate").unwrap_or(0);
        let reserve: i128 = env.storage().persistent().get(&"reserve").unwrap();
        let admin_fees: i128 = env.storage().persistent().get(&"admin_fees").unwrap();

        let cost = calculate_buy_cost(&params, reserve, tokens_sold, amount_out);
        if cost <= 0 {
            panic!("bonding curve: zero cost trade");
        }
        let fee = calculate_fee(cost, fee_rate);
        let owed = cost
            .checked_add(fee)
            .unwrap_or_else(|| panic!("bonding curve: fee overflow"));
        if owed > max_cost {
            panic!("bonding curve: buy cost exceeds slippage limit");
        }

        let new_reserve = reserve
            .checked_add(cost)
            .unwrap_or_else(|| panic!("bonding curve: reserve overflow"));
        let new_admin_fees = admin_fees
            .checked_add(fee)
            .unwrap_or_else(|| panic!("bonding curve: fee overflow"));

        let reserve_asset: Address = env.storage().instance().get(&"reserve_asset").unwrap();
        let token_id: Address = env.storage().instance().get(&"token_id").unwrap();
        let curve_addr = env.current_contract_address();

        // 1. Transfer reserve asset (cost + fee) from buyer to curve.
        token::Client::new(&env, &reserve_asset).transfer(&buyer, &curve_addr, &owed);

        // 2. Update curve state and extend TTLs.
        Self::set_persistent(&env, &"reserve", &new_reserve);
        Self::set_persistent(&env, &"tokens_sold", &new_tokens_sold);
        Self::set_persistent(&env, &"admin_fees", &new_admin_fees);
        if new_tokens_sold >= cap {
            env.storage().instance().set(&"graduated", &true);
        }
        Self::extend_instance_ttl(&env);

        // 3. Mint purchased tokens to buyer.
        let _: i128 = env.invoke_contract(
            &token_id,
            &Symbol::new(&env, "mint"),
            soroban_sdk::vec![
                &env,
                buyer.clone().into_val(&env),
                amount_out.into_val(&env),
            ],
        );

        let new_price = calculate_price(&params, new_reserve, new_tokens_sold);
        env.events().publish(
            (String::from_str(&env, "Buy"), buyer.clone()),
            (
                buyer.clone(),
                amount_out,
                cost,
                fee,
                new_price,
                new_reserve,
                new_admin_fees,
            ),
        );
        Self::exit(&env);
        owed
    }

    /// Sells `amount_in` token base units from `seller`, who must authorize the call.
    ///
    /// Burns `amount_in` tokens from `seller`, updates reserve/supply/fee
    /// accounting, and transfers `payout - fee` of `reserve_asset` from this
    /// curve contract to `seller`. Payout rounds DOWN and fee rounds UP;
    /// zero-payout trades are rejected.
    pub fn sell(
        env: Env,
        seller: Address,
        amount_in: i128,
        min_payout: i128,
        deadline: u64,
    ) -> i128 {
        seller.require_auth();
        if env.ledger().timestamp() > deadline {
            panic!("bonding curve: sell deadline expired");
        }
        Self::enter(&env);
        if amount_in <= 0 {
            panic!("bonding curve: sell amount must be positive");
        }
        let min_sell: i128 = env.storage().instance().get(&"min_sell").unwrap_or(0);
        let max_sell: i128 = env
            .storage()
            .instance()
            .get(&"max_sell")
            .unwrap_or(i128::MAX);
        if amount_in < min_sell {
            panic!("bonding curve: sell amount below minimum");
        }
        if amount_in > max_sell {
            panic!("bonding curve: sell amount exceeds maximum");
        }

        let params: CurveParams = env.storage().instance().get(&"curve_params").unwrap();
        let fee_rate: i128 = env.storage().instance().get(&"fee_rate").unwrap_or(0);
        let tokens_sold: i128 = env.storage().persistent().get(&"tokens_sold").unwrap();
        let reserve: i128 = env.storage().persistent().get(&"reserve").unwrap();
        let admin_fees: i128 = env.storage().persistent().get(&"admin_fees").unwrap();

        if amount_in > tokens_sold {
            panic!("bonding curve: sell amount exceeds tokens sold");
        }
        let payout = calculate_sell_payout(&params, reserve, tokens_sold, amount_in);
        if payout <= 0 {
            panic!("bonding curve: zero payout trade");
        }
        let fee = calculate_fee(payout, fee_rate);
        let net = payout
            .checked_sub(fee)
            .unwrap_or_else(|| panic!("bonding curve: fee underflow"));
        if net <= 0 {
            panic!("bonding curve: zero payout trade");
        }
        if net < min_payout {
            panic!("bonding curve: sell payout below slippage limit");
        }

        let new_reserve = reserve
            .checked_sub(payout)
            .unwrap_or_else(|| panic!("bonding curve: reserve underflow"));
        let new_tokens_sold = tokens_sold
            .checked_sub(amount_in)
            .unwrap_or_else(|| panic!("bonding curve: supply underflow"));
        let new_admin_fees = admin_fees
            .checked_add(fee)
            .unwrap_or_else(|| panic!("bonding curve: fee overflow"));

        let reserve_asset: Address = env.storage().instance().get(&"reserve_asset").unwrap();
        let token_id: Address = env.storage().instance().get(&"token_id").unwrap();
        let curve_addr = env.current_contract_address();

        // 1. Update curve state and extend TTLs.
        Self::set_persistent(&env, &"reserve", &new_reserve);
        Self::set_persistent(&env, &"tokens_sold", &new_tokens_sold);
        Self::set_persistent(&env, &"admin_fees", &new_admin_fees);
        Self::extend_instance_ttl(&env);

        // 2. Burn sold tokens from seller.
        let _: i128 = env.invoke_contract(
            &token_id,
            &Symbol::new(&env, "burn"),
            soroban_sdk::vec![
                &env,
                seller.clone().into_val(&env),
                amount_in.into_val(&env),
            ],
        );

        // 3. Transfer net payout (payout - fee) of reserve asset to seller.
        token::Client::new(&env, &reserve_asset).transfer(&curve_addr, &seller, &net);

        let new_price = calculate_price(&params, new_reserve, new_tokens_sold);
        env.events().publish(
            (String::from_str(&env, "Sell"), seller.clone()),
            (
                seller.clone(),
                amount_in,
                payout,
                fee,
                new_price,
                new_reserve,
                new_admin_fees,
            ),
        );
        Self::exit(&env);
        net
    }

    /// Quotes `(cost, fee)` for buying `amount_out` token base units at the
    /// current curve state without modifying state.
    pub fn quote_buy(env: Env, amount_out: i128) -> (i128, i128) {
        let params: CurveParams = env.storage().instance().get(&"curve_params").unwrap();
        let reserve: i128 = env.storage().persistent().get(&"reserve").unwrap();
        let tokens_sold: i128 = env.storage().persistent().get(&"tokens_sold").unwrap();
        let fee_rate: i128 = env.storage().instance().get(&"fee_rate").unwrap_or(0);
        let cost = calculate_buy_cost(&params, reserve, tokens_sold, amount_out);
        let fee = calculate_fee(cost, fee_rate);
        (cost, fee)
    }

    /// Quotes `(payout, fee)` for selling `amount_in` token base units at the
    /// current curve state without modifying state.
    pub fn quote_sell(env: Env, amount_in: i128) -> (i128, i128) {
        let params: CurveParams = env.storage().instance().get(&"curve_params").unwrap();
        let reserve: i128 = env.storage().persistent().get(&"reserve").unwrap();
        let tokens_sold: i128 = env.storage().persistent().get(&"tokens_sold").unwrap();
        let fee_rate: i128 = env.storage().instance().get(&"fee_rate").unwrap_or(0);
        let payout = calculate_sell_payout(&params, reserve, tokens_sold, amount_in);
        let fee = calculate_fee(payout, fee_rate);
        (payout, fee)
    }

    /// Returns the reserve asset address (XLM SAC by default).
    pub fn get_reserve_asset(env: Env) -> Address {
        env.storage().instance().get(&"reserve_asset").unwrap()
    }

    /// Returns the current spot price per whole token (scaled by `SCALE`).
    pub fn get_price(env: Env) -> i128 {
        let params: CurveParams = env.storage().instance().get(&"curve_params").unwrap();
        let reserve: i128 = env.storage().persistent().get(&"reserve").unwrap();
        let tokens_sold: i128 = env.storage().persistent().get(&"tokens_sold").unwrap();
        calculate_price(&params, reserve, tokens_sold)
    }

    /// Returns the current buy spot price per whole token.
    pub fn get_buy_price(env: Env) -> i128 {
        Self::get_price(env)
    }

    /// Returns the current sell spot price per whole token.
    pub fn get_sell_price(env: Env) -> i128 {
        Self::get_price(env)
    }

    /// Returns the current real reserve balance (in reserve asset base units).
    pub fn get_reserve(env: Env) -> i128 {
        env.storage().persistent().get(&"reserve").unwrap()
    }

    /// Returns how many token base units have been sold so far.
    pub fn get_tokens_sold(env: Env) -> i128 {
        env.storage().persistent().get(&"tokens_sold").unwrap()
    }

    /// Returns the current market cap: `price * tokens_sold / SCALE`.
    pub fn get_market_cap(env: Env) -> i128 {
        let params: CurveParams = env.storage().instance().get(&"curve_params").unwrap();
        let reserve: i128 = env.storage().persistent().get(&"reserve").unwrap();
        let tokens_sold: i128 = env.storage().persistent().get(&"tokens_sold").unwrap();
        let price = calculate_price(&params, reserve, tokens_sold);
        price
            .checked_mul(tokens_sold)
            .unwrap_or_else(|| panic!("bonding curve: market cap overflow"))
            / SCALE
    }

    /// Returns the accumulated admin fees not yet withdrawn.
    pub fn get_admin_fees(env: Env) -> i128 {
        env.storage().persistent().get(&"admin_fees").unwrap_or(0)
    }

    /// Claims the accumulated admin fees and transfers real reserve-asset funds
    /// to `recipient`. Admin only. Guaranteed never to touch the curve reserve.
    pub fn withdraw_fees(env: Env, recipient: Address) -> i128 {
        let admin: Address = env.storage().instance().get(&"admin").unwrap();
        admin.require_auth();
        Self::enter(&env);

        let amount: i128 = env.storage().persistent().get(&"admin_fees").unwrap_or(0);
        if amount <= 0 {
            panic!("bonding curve: no fees to withdraw");
        }
        let reserve: i128 = env.storage().persistent().get(&"reserve").unwrap();
        let reserve_asset: Address = env.storage().instance().get(&"reserve_asset").unwrap();
        let curve_addr = env.current_contract_address();
        let asset_client = token::Client::new(&env, &reserve_asset);

        let contract_balance = asset_client.balance(&curve_addr);
        let remaining = contract_balance
            .checked_sub(amount)
            .unwrap_or_else(|| panic!("bonding curve: insufficient balance for fee withdrawal"));
        if remaining < reserve {
            panic!("bonding curve: fee withdrawal cannot touch reserve");
        }

        Self::set_persistent(&env, &"admin_fees", &0i128);
        Self::extend_instance_ttl(&env);

        asset_client.transfer(&curve_addr, &recipient, &amount);

        env.events().publish(
            (String::from_str(&env, "WithdrawFees"), admin),
            (recipient, amount),
        );
        Self::exit(&env);
        amount
    }

    /// Returns a snapshot of the curve's full state.
    pub fn get_curve_info(env: Env) -> CurveInfo {
        let token_id: Address = env.storage().instance().get(&"token_id").unwrap();
        let reserve_asset: Address = env.storage().instance().get(&"reserve_asset").unwrap();
        let params: CurveParams = env.storage().instance().get(&"curve_params").unwrap();
        let reserve: i128 = env.storage().persistent().get(&"reserve").unwrap();
        let tokens_sold: i128 = env.storage().persistent().get(&"tokens_sold").unwrap();
        let admin: Address = env.storage().instance().get(&"admin").unwrap();
        let fee_rate: i128 = env.storage().instance().get(&"fee_rate").unwrap_or(0);
        let cap: i128 = env
            .storage()
            .instance()
            .get(&"cap")
            .unwrap_or(params.curve_supply);
        let graduated: bool = env.storage().instance().get(&"graduated").unwrap_or(false);
        let admin_fees: i128 = env.storage().persistent().get(&"admin_fees").unwrap_or(0);
        let price = calculate_price(&params, reserve, tokens_sold);
        let market_cap = price
            .checked_mul(tokens_sold)
            .unwrap_or_else(|| panic!("bonding curve: market cap overflow"))
            / SCALE;
        CurveInfo {
            token_id,
            reserve_asset,
            params,
            reserve,
            tokens_sold,
            price,
            market_cap,
            admin,
            fee_rate,
            cap,
            graduated,
            admin_fees,
        }
    }

    /// Returns the current fee rate in basis points (0-10000).
    pub fn get_fee_rate(env: Env) -> i128 {
        env.storage().instance().get(&"fee_rate").unwrap_or(0)
    }

    /// Sets the fee rate in basis points. Admin only. Must be 0-10000.
    pub fn set_fee_rate(env: Env, rate: i128) {
        let admin: Address = env.storage().instance().get(&"admin").unwrap();
        admin.require_auth();
        if !(0..=10000).contains(&rate) {
            panic!("bonding curve: fee rate out of bounds");
        }
        env.storage().instance().set(&"fee_rate", &rate);
        Self::extend_instance_ttl(&env);
        env.events()
            .publish((String::from_str(&env, "SetFeeRate"), admin), (rate,));
    }

    /// Sets the minimum and maximum buy amounts. Admin only.
    pub fn set_buy_limits(env: Env, min_buy: i128, max_buy: i128) {
        let admin: Address = env.storage().instance().get(&"admin").unwrap();
        admin.require_auth();
        if min_buy > max_buy {
            panic!("bonding curve: invalid buy limits");
        }
        env.storage().instance().set(&"min_buy", &min_buy);
        env.storage().instance().set(&"max_buy", &max_buy);
        Self::extend_instance_ttl(&env);
        env.events().publish(
            (String::from_str(&env, "SetBuyLimits"), admin),
            (min_buy, max_buy),
        );
    }

    /// Sets the minimum and maximum sell amounts. Admin only.
    pub fn set_sell_limits(env: Env, min_sell: i128, max_sell: i128) {
        let admin: Address = env.storage().instance().get(&"admin").unwrap();
        admin.require_auth();
        if min_sell > max_sell {
            panic!("bonding curve: invalid sell limits");
        }
        env.storage().instance().set(&"min_sell", &min_sell);
        env.storage().instance().set(&"max_sell", &max_sell);
        Self::extend_instance_ttl(&env);
        env.events().publish(
            (String::from_str(&env, "SetSellLimits"), admin),
            (min_sell, max_sell),
        );
    }

    /// Returns the current curve cap (maximum tokens that can be sold).
    pub fn get_cap(env: Env) -> i128 {
        let params: CurveParams = env.storage().instance().get(&"curve_params").unwrap();
        env.storage()
            .instance()
            .get(&"cap")
            .unwrap_or(params.curve_supply)
    }

    /// Sets the curve cap. Admin only.
    pub fn set_cap(env: Env, cap: i128) {
        let admin: Address = env.storage().instance().get(&"admin").unwrap();
        admin.require_auth();
        let params: CurveParams = env.storage().instance().get(&"curve_params").unwrap();
        let tokens_sold: i128 = env.storage().persistent().get(&"tokens_sold").unwrap();
        if cap < tokens_sold || cap > params.curve_supply {
            panic!("bonding curve: invalid cap");
        }
        env.storage().instance().set(&"cap", &cap);
        Self::extend_instance_ttl(&env);
        env.events()
            .publish((String::from_str(&env, "SetCap"), admin), (cap,));
    }

    /// Returns whether the curve has graduated (reached its cap).
    pub fn is_graduated(env: Env) -> bool {
        env.storage().instance().get(&"graduated").unwrap_or(false)
    }

    /// Returns the current reserve ratio: `(reserve * SCALE) / market_cap`.
    pub fn get_reserve_ratio(env: Env) -> i128 {
        let reserve: i128 = env.storage().persistent().get(&"reserve").unwrap();
        let market_cap = Self::get_market_cap(env.clone());
        if market_cap == 0 {
            return 0;
        }
        reserve
            .checked_mul(SCALE)
            .unwrap_or_else(|| panic!("bonding curve: reserve ratio overflow"))
            / market_cap
    }
}

impl BondingCurveContract {
    fn extend_instance_ttl(env: &Env) {
        env.storage()
            .instance()
            .extend_ttl(INSTANCE_LIFETIME_THRESHOLD, INSTANCE_BUMP_AMOUNT);
    }

    fn set_persistent<K, V>(env: &Env, key: &K, value: &V)
    where
        K: soroban_sdk::IntoVal<Env, soroban_sdk::Val>,
        V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>,
    {
        env.storage().persistent().set(key, value);
        env.storage().persistent().extend_ttl(
            key,
            PERSISTENT_LIFETIME_THRESHOLD,
            PERSISTENT_BUMP_AMOUNT,
        );
    }

    /// Raises the reentrancy flag, refusing entry if the guard is already up.
    fn enter(env: &Env) {
        let in_flight: bool = env.storage().persistent().get(&IN_FLIGHT).unwrap_or(false);
        if in_flight {
            panic!("bonding curve: reentrancy guard triggered");
        }
        Self::set_persistent(env, &IN_FLIGHT, &true);
    }

    /// Clears the reentrancy flag once a liquidity operation completes.
    fn exit(env: &Env) {
        Self::set_persistent(env, &IN_FLIGHT, &false);
    }
}
