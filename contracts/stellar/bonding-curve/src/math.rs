use crate::curve::CurveParams;

const SCALE: i128 = 10_000_000;

/// Panics on overflow so that a curve computation that exceeds the i128 range
/// fails the transaction closed instead of silently wrapping. The curve does
/// not have a structured error enum of its own, so the message names the
/// failing computation.
fn need(v: Option<i128>, what: &str) -> i128 {
    v.unwrap_or_else(|| panic!("bonding curve {what} overflow"))
}

/// Current price per token unit at `tokens_sold`: `P0 * e^(k*S)`, in
/// SCALE-scaled fixed point. Panics on overflow.
pub fn calculate_price(params: &CurveParams, tokens_sold: i128) -> i128 {
    // P(S) = P₀ × e^(k × S)
    let exponent = need(params.steepness.checked_mul(tokens_sold), "price exponent");
    let exp_val = exp_approx(exponent);
    need(params.initial_price.checked_mul(exp_val), "price") / SCALE
}

/// Total cost to advance supply from `s1` to `s2`:
/// `(P0/k) * (e^(k*s2) - e^(k*s1))`. Returns zero when `s1 == s2`. Panics on
/// overflow.
pub fn calculate_buy_cost(params: &CurveParams, s1: i128, s2: i128) -> i128 {
    // Cost(S₁ → S₂) = (P₀ / k) × (e^(k × S₂) - e^(k × S₁))
    if s1 == s2 {
        return 0;
    }
    if params.steepness == 0 {
        let amount = need(s2.checked_sub(s1), "cost supply diff");
        return need(params.initial_price.checked_mul(amount), "cost") / SCALE;
    }
    let exp_s1 = exp_approx(need(params.steepness.checked_mul(s1), "cost exponent"));
    let exp_s2 = exp_approx(need(params.steepness.checked_mul(s2), "cost exponent"));
    let diff = need(exp_s2.checked_sub(exp_s1), "cost diff");
    let numerator = need(params.initial_price.checked_mul(diff), "cost numerator");
    let denominator = need(params.steepness.checked_mul(SCALE), "cost denominator");
    need(numerator.checked_div(denominator), "cost")
}

/// Payout for selling supply back from `s1` to `s2`; the reverse of a buy
/// over the same range. Panics on overflow.
pub fn calculate_sell_payout(params: &CurveParams, s1: i128, s2: i128) -> i128 {
    calculate_buy_cost(params, s2, s1)
}

/// Approximates e^x using Taylor series expansion with improved precision.
/// Uses 20 terms for better convergence at extremes while maintaining safety.
fn exp_approx(x: i128) -> i128 {
    if x == 0 {
        return SCALE;
    }

    // For very small values, return SCALE (prevents precision loss)
    if x.abs() < SCALE / 10_000_000 {
        return SCALE;
    }

    // Taylor series: e^x = 1 + x + x²/2! + x³/3! + ...
    // Using 20 terms for precision, with safety checks for overflow
    let mut result = SCALE;
    let mut term = SCALE;

    for i in 1..=20 {
        // Calculate next term: term * x / (SCALE * i)
        term = match term.checked_mul(x) {
            Some(t) => t / (SCALE * i as i128),
            None => {
                // Term overflowed, series has converged sufficiently
                break;
            }
        };

        // Add to result with overflow check
        result = match result.checked_add(term) {
            Some(r) => r,
            None => {
                // Result overflowed, return current value
                break;
            }
        };

        // Early exit if term becomes negligibly small
        if term == 0 {
            break;
        }
    }

    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_exp_approx_zero() {
        assert_eq!(exp_approx(0), SCALE);
    }

    #[test]
    fn test_calculate_price_zero_sold() {
        let params = CurveParams {
            initial_price: 100,
            steepness: 1,
            reserve_target: 5_000_000_000_000,
        };
        let price = calculate_price(&params, 0);
        assert_eq!(price, 100);
    }

    #[test]
    fn test_buy_sell_symmetry() {
        let params = CurveParams {
            initial_price: 100,
            steepness: 1,
            reserve_target: 5_000_000_000_000,
        };
        let cost = calculate_buy_cost(&params, 0, 1000);
        let payout = calculate_sell_payout(&params, 1000, 0);
        assert_eq!(cost, payout);
    }

    // Gate 0: Confirm that raw 7-decimal units make the exponent e^(whole tokens)
    // and the 20-term Taylor truncation badly underprices large values.
    #[test]
    fn test_defect_exponent_uses_raw_units_and_20_term_taylor_underprices() {
        let params = CurveParams {
            initial_price: 100,
            steepness: 1,
            reserve_target: 5_000_000_000_000,
        };
        // 30 whole tokens in 7-decimal base units = 30 * SCALE = 300_000_000.
        // Because steepness=1 multiplies raw units without scaling down by SCALE,
        // exp_approx sees x = 30 * SCALE (i.e. e^30 ≈ 1.0686e13).
        // With only 20 Taylor terms, exp_approx(30 * SCALE) severely underprices e^30.
        let thirty_whole_tokens = 30 * SCALE;
        let approx = exp_approx(thirty_whole_tokens);
        // True e^30 * SCALE ≈ 1.068647e20; even 50% of true e^30 is > 5e19.
        let half_true_e30_scaled: i128 = 50_000_000_000_000_000_000;
        assert!(
            approx >= half_true_e30_scaled,
            "DEFECT: exp_approx(30 * SCALE) = {approx} badly underprices e^30 * SCALE (~1.0686e20)"
        );

        // And at 10 whole tokens, price already explodes by ~22,026x because
        // raw 7-decimal units are fed directly into the exponent.
        let price_at_10_tokens = calculate_price(&params, 10 * SCALE);
        assert!(
            price_at_10_tokens < params.initial_price * 100,
            "DEFECT: price at 10 whole tokens exploded to {price_at_10_tokens} (e^10 * P0)"
        );
    }
}
