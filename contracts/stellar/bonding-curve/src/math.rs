use crate::curve::CurveParams;

/// 7-decimal fixed-point scale (1 whole token / 1 XLM = 10_000_000 base units / stroops).
pub const SCALE: i128 = 10_000_000;

/// Basis points denominator (10_000 bps = 100%).
pub const BPS_DENOMINATOR: i128 = 10_000;

/// Panics on overflow so that any curve computation exceeding `i128` fails the
/// transaction closed instead of silently wrapping or truncating.
fn need(v: Option<i128>, what: &str) -> i128 {
    v.unwrap_or_else(|| panic!("bonding curve: {what} overflow"))
}

/// Checked integer ceiling division: `ceil(num / den)` for `num >= 0, den > 0`.
pub fn ceil_div(num: i128, den: i128, what: &str) -> i128 {
    if num < 0 || den <= 0 {
        panic!("bonding curve: invalid {what} division inputs");
    }
    if num == 0 {
        return 0;
    }
    let adjusted = need(num.checked_add(den - 1), what);
    need(adjusted.checked_div(den), what)
}

/// Checked integer floor division: `floor(num / den)` for `num >= 0, den > 0`.
pub fn floor_div(num: i128, den: i128, what: &str) -> i128 {
    if num < 0 || den <= 0 {
        panic!("bonding curve: invalid {what} division inputs");
    }
    need(num.checked_div(den), what)
}

/// Validates constant-product virtual-reserve parameters.
///
/// Requires `virtual_xlm_reserve > 0`, `virtual_token_reserve > 0`,
/// `curve_supply > 0`, and `curve_supply < virtual_token_reserve` so the
/// denominator `virtual_token_reserve - tokens_sold` can never reach zero.
pub fn validate_params(params: &CurveParams) {
    if params.virtual_xlm_reserve <= 0
        || params.virtual_token_reserve <= 0
        || params.curve_supply <= 0
        || params.curve_supply >= params.virtual_token_reserve
    {
        panic!("bonding curve: invalid curve params");
    }
}

/// Returns the current virtual reserves `(X, Y)` where:
/// - `X = virtual_xlm_reserve + reserve`
/// - `Y = virtual_token_reserve - tokens_sold`
pub fn current_reserves(params: &CurveParams, reserve: i128, tokens_sold: i128) -> (i128, i128) {
    if reserve < 0 || tokens_sold < 0 || tokens_sold > params.curve_supply {
        panic!("bonding curve: invalid reserve or supply state");
    }
    let x = need(
        params.virtual_xlm_reserve.checked_add(reserve),
        "virtual xlm",
    );
    let y = need(
        params.virtual_token_reserve.checked_sub(tokens_sold),
        "virtual token",
    );
    if x <= 0 || y <= 0 {
        panic!("bonding curve: depleted virtual reserve");
    }
    (x, y)
}

/// Spot price per whole token (scaled by `SCALE = 10_000_000`, i.e. stroops per 1.0 token):
/// `P = (X * SCALE) / Y`.
pub fn calculate_price(params: &CurveParams, reserve: i128, tokens_sold: i128) -> i128 {
    let (x, y) = current_reserves(params, reserve, tokens_sold);
    let num = need(x.checked_mul(SCALE), "price");
    floor_div(num, y, "price")
}

/// Cost (in reserve asset base units / stroops) to buy `amount_out` token base units
/// from state `(reserve, tokens_sold)`.
///
/// Derived from constant product `(X + cost) * (Y - amount_out) >= X * Y`:
/// `cost = ceil(X * amount_out / (Y - amount_out))`.
///
/// Rounds UP so the invariant `k = X * Y` never decreases and small buys never
/// cost zero. Panics on overflow or invalid amounts.
pub fn calculate_buy_cost(
    params: &CurveParams,
    reserve: i128,
    tokens_sold: i128,
    amount_out: i128,
) -> i128 {
    if amount_out <= 0 {
        panic!("bonding curve: buy amount must be positive");
    }
    let (x, y) = current_reserves(params, reserve, tokens_sold);
    let new_y = need(y.checked_sub(amount_out), "buy token reserve");
    if new_y <= 0 {
        panic!("bonding curve: buy exceeds virtual token reserve");
    }
    let num = need(x.checked_mul(amount_out), "buy cost");
    ceil_div(num, new_y, "buy cost")
}

/// Payout (in reserve asset base units / stroops) for selling `amount_in` token base units
/// from state `(reserve, tokens_sold)`.
///
/// Derived from constant product `(X - payout) * (Y + amount_in) >= X * Y`:
/// `payout = floor(X * amount_in / (Y + amount_in))`.
///
/// Rounds DOWN so the invariant `k = X * Y` never decreases and buy-then-sell
/// can never produce a profit. Panics on overflow or invalid amounts.
pub fn calculate_sell_payout(
    params: &CurveParams,
    reserve: i128,
    tokens_sold: i128,
    amount_in: i128,
) -> i128 {
    if amount_in <= 0 {
        panic!("bonding curve: sell amount must be positive");
    }
    if amount_in > tokens_sold {
        panic!("bonding curve: sell amount exceeds tokens sold");
    }
    let (x, y) = current_reserves(params, reserve, tokens_sold);
    let new_y = need(y.checked_add(amount_in), "sell token reserve");
    let num = need(x.checked_mul(amount_in), "sell payout");
    floor_div(num, new_y, "sell payout")
}

/// Computes protocol/creator fee in reserve asset base units, rounded UP so fees
/// are never truncated to zero on positive-fee trades.
pub fn calculate_fee(amount: i128, fee_rate_bps: i128) -> i128 {
    if amount < 0 || fee_rate_bps < 0 {
        panic!("bonding curve: invalid fee inputs");
    }
    if fee_rate_bps == 0 || amount == 0 {
        return 0;
    }
    let num = need(amount.checked_mul(fee_rate_bps), "fee");
    ceil_div(num, BPS_DENOMINATOR, "fee")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Default realistic curve parameters:
    /// - Virtual XLM reserve: 2,000 XLM (20_000_000_000 stroops)
    /// - Virtual token reserve: 1,000,000,000 tokens (10_000_000_000_000_000 base units)
    /// - Curve supply: 800,000,000 tokens (8_000_000_000_000_000 base units)
    ///
    /// Selling 100% of curve supply raises 8,000 XLM and moves price 25x (0.000002 -> 0.00005 XLM).
    fn default_params() -> CurveParams {
        CurveParams {
            virtual_xlm_reserve: 2_000 * SCALE,
            virtual_token_reserve: 1_000_000_000 * SCALE,
            curve_supply: 800_000_000 * SCALE,
        }
    }

    #[test]
    fn test_initial_and_final_price_and_total_raised() {
        let params = default_params();
        validate_params(&params);

        // Initial price at 0 sold: 2,000 / 1,000,000,000 = 0.000002 XLM = 20 stroops/token.
        assert_eq!(calculate_price(&params, 0, 0), 20);

        // Buying the entire 800M curve supply in one shot raises exactly 8,000 XLM.
        let total_cost = calculate_buy_cost(&params, 0, 0, params.curve_supply);
        assert_eq!(total_cost, 8_000 * SCALE);

        // Final price at 800M sold: (2,000 + 8,000) / 200,000,000 = 0.00005 XLM = 500 stroops/token (25x).
        assert_eq!(
            calculate_price(&params, total_cost, params.curve_supply),
            500
        );
    }

    #[test]
    fn test_buy_rounds_up_and_sell_rounds_down_no_profit() {
        let params = default_params();

        // Buying 1 base unit costs at least 1 stroop (never 0).
        let tiny_cost = calculate_buy_cost(&params, 0, 0, 1);
        assert_eq!(tiny_cost, 1);

        // Selling that 1 base unit back rounds down to 0 (no profit possible).
        let tiny_payout = calculate_sell_payout(&params, tiny_cost, 1, 1);
        assert_eq!(tiny_payout, 0);
        assert!(tiny_payout <= tiny_cost);

        // Larger trade: buy 100M tokens, immediately sell 100M tokens -> payout <= cost.
        let amount = 100_000_000 * SCALE;
        let cost = calculate_buy_cost(&params, 0, 0, amount);
        let payout = calculate_sell_payout(&params, cost, amount, amount);
        assert!(payout <= cost);
        assert!(cost - payout <= 1);
    }

    #[test]
    fn test_curve_schedule_milestones() {
        let params = default_params();
        let milestones_whole: [i128; 6] = [
            100_000_000,
            200_000_000,
            400_000_000,
            600_000_000,
            700_000_000,
            800_000_000,
        ];
        let mut reserve = 0i128;
        let mut sold = 0i128;
        for target_whole in milestones_whole {
            let target = target_whole * SCALE;
            let delta = target - sold;
            let cost = calculate_buy_cost(&params, reserve, sold, delta);
            reserve += cost;
            sold += delta;
            let price = calculate_price(&params, reserve, sold);
            assert!(price > 0);
        }
        // Incremental buys across milestones match total raised within a few dozen
        // stroops of upward rounding drift (each 1-stroop ceil step scales by Y_i/Y_final <= 5x).
        assert!(reserve >= 8_000 * SCALE);
        assert!(reserve <= 8_000 * SCALE + 50);
    }
}
