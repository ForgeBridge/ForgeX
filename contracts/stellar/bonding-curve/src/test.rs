use forgex_token::{TokenContract, TokenContractClient};
use soroban_sdk::testutils;
use soroban_sdk::token::{Client as AssetClient, StellarAssetClient};
use soroban_sdk::{Address, Env, String};

use crate::curve::{BondingCurveContract, BondingCurveContractClient, CurveParams};
use crate::math::SCALE;

fn generate_address(env: &Env) -> Address {
    <Address as testutils::Address>::generate(env)
}

fn default_params() -> CurveParams {
    CurveParams {
        virtual_xlm_reserve: 2_000 * SCALE,
        virtual_token_reserve: 1_000_000_000 * SCALE,
        curve_supply: 800_000_000 * SCALE,
    }
}

struct TestHarness<'a> {
    curve_id: Address,
    curve: BondingCurveContractClient<'a>,
    token_id: Address,
    token: TokenContractClient<'a>,
    xlm_id: Address,
    xlm: AssetClient<'a>,
    xlm_admin_client: StellarAssetClient<'a>,
    admin: Address,
}

fn deploy_curve<'a>(env: &'a Env) -> TestHarness<'a> {
    let admin = generate_address(env);
    let xlm_admin = generate_address(env);
    let xlm_sac = env.register_stellar_asset_contract_v2(xlm_admin);
    let xlm_id = xlm_sac.address();
    let xlm = AssetClient::new(env, &xlm_id);
    let xlm_admin_client = StellarAssetClient::new(env, &xlm_id);

    let curve_id = env.register(BondingCurveContract, ());
    let curve = BondingCurveContractClient::new(env, &curve_id);

    let token_id = env.register(TokenContract, ());
    let token = TokenContractClient::new(env, &token_id);
    // Curve is token admin so it can mint on buy and burn on sell.
    token.initialize(
        &curve_id,
        &String::from_str(env, "Test Token"),
        &String::from_str(env, "TEST"),
        &7u32,
        &(1_000_000_000 * SCALE),
    );

    curve.initialize(&token_id, &xlm_id, &default_params(), &admin);

    TestHarness {
        curve_id,
        curve,
        token_id,
        token,
        xlm_id,
        xlm,
        xlm_admin_client,
        admin,
    }
}

fn fund_trader(h: &TestHarness, trader: &Address, xlm_stroops: i128) {
    h.xlm_admin_client.mint(trader, &xlm_stroops);
}

#[test]
fn test_initialize() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    // 2,000 XLM / 1,000,000,000 tokens = 0.000002 XLM = 20 stroops per whole token.
    assert_eq!(h.curve.get_price(), 20);
    assert_eq!(h.curve.get_reserve_asset(), h.xlm_id);
    assert_eq!(h.curve.get_reserve(), 0);
    assert_eq!(h.curve.get_tokens_sold(), 0);
}

#[test]
fn test_get_curve_info() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let info = h.curve.get_curve_info();
    assert_eq!(info.token_id, h.token_id);
    assert_eq!(info.reserve_asset, h.xlm_id);
    assert_eq!(info.admin, h.admin);
    assert_eq!(info.price, 20);
    assert_eq!(info.reserve, 0);
    assert_eq!(info.tokens_sold, 0);
    assert_eq!(info.cap, 800_000_000 * SCALE);
}

#[test]
fn test_buy_and_sell_move_real_xlm_and_tokens() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let trader = generate_address(&env);
    let initial_xlm = 1_000 * SCALE;
    fund_trader(&h, &trader, initial_xlm);

    // Buy 100,000,000 tokens (100M * 1e7 base units).
    let amount = 100_000_000 * SCALE;
    let owed = h.curve.buy(&trader, &amount, &i128::MAX, &u64::MAX);
    assert!(owed > 0);
    assert_eq!(h.token.balance_of(&trader), amount);
    assert_eq!(h.token.total_supply(), amount);
    assert_eq!(h.xlm.balance(&h.curve_id), owed);
    assert_eq!(h.xlm.balance(&trader), initial_xlm - owed);
    assert_eq!(h.curve.get_reserve(), owed);
    assert_eq!(h.curve.get_tokens_sold(), amount);

    // Sell all 100,000,000 tokens back.
    let net = h.curve.sell(&trader, &amount, &0i128, &u64::MAX);
    assert!(net > 0);
    assert!(net <= owed, "buy then sell must never profit");
    assert_eq!(h.token.balance_of(&trader), 0);
    assert_eq!(h.token.total_supply(), 0);
    assert_eq!(h.curve.get_tokens_sold(), 0);
    assert_eq!(h.xlm.balance(&h.curve_id), h.curve.get_reserve());
    assert_eq!(h.xlm.balance(&trader), initial_xlm - owed + net);
}

#[test]
fn test_buy_rejects_non_positive_amounts() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let buyer = generate_address(&env);
    fund_trader(&h, &buyer, 1_000 * SCALE);

    assert!(h.curve.try_buy(&buyer, &0i128, &i128::MAX, &u64::MAX).is_err());
    assert!(h.curve.try_buy(&buyer, &(-10i128), &i128::MAX, &u64::MAX).is_err());
    assert_eq!(h.curve.get_tokens_sold(), 0);
    assert_eq!(h.curve.get_reserve(), 0);
}

#[test]
fn test_buy_slippage_protection() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let buyer = generate_address(&env);
    fund_trader(&h, &buyer, 1_000 * SCALE);

    let amount = 10_000_000 * SCALE;
    let (quoted_cost, quoted_fee) = h.curve.quote_buy(&amount);
    let exact_owed = quoted_cost + quoted_fee;

    // Limit 1 stroop below exact cost is refused and leaves state untouched.
    assert!(h
        .curve
        .try_buy(&buyer, &amount, &(exact_owed - 1), &u64::MAX)
        .is_err());
    assert_eq!(h.curve.get_tokens_sold(), 0);
    assert_eq!(h.curve.get_reserve(), 0);
    assert_eq!(h.token.balance_of(&buyer), 0);
    assert_eq!(h.xlm.balance(&h.curve_id), 0);

    // Exact slippage limit succeeds.
    let paid = h.curve.buy(&buyer, &amount, &exact_owed, &u64::MAX);
    assert_eq!(paid, exact_owed);
    assert_eq!(h.curve.get_tokens_sold(), amount);
}

#[test]
fn test_sell_rejects_invalid_and_zero_payout_amounts() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let seller = generate_address(&env);
    fund_trader(&h, &seller, 1_000 * SCALE);

    assert!(h.curve.try_sell(&seller, &0i128, &0i128, &u64::MAX).is_err());
    assert!(h.curve.try_sell(&seller, &(-10i128), &0i128, &u64::MAX).is_err());
    assert!(h.curve.try_sell(&seller, &100i128, &0i128, &u64::MAX).is_err());

    // Buy 1 base unit (costs 1 stroop), then trying to sell 1 base unit yields
    // 0 payout and MUST be rejected.
    let paid = h.curve.buy(&seller, &1i128, &i128::MAX, &u64::MAX);
    assert_eq!(paid, 1);
    assert!(
        h.curve.try_sell(&seller, &1i128, &0i128, &u64::MAX).is_err(),
        "zero-payout sell must be rejected"
    );
    assert_eq!(h.token.balance_of(&seller), 1);
}

#[test]
fn test_sell_slippage_protection() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let seller = generate_address(&env);
    fund_trader(&h, &seller, 1_000 * SCALE);

    let amount = 10_000_000 * SCALE;
    h.curve.buy(&seller, &amount, &i128::MAX, &u64::MAX);

    let half = 5_000_000 * SCALE;
    let (quoted_payout, quoted_fee) = h.curve.quote_sell(&half);
    let exact_net = quoted_payout - quoted_fee;

    // 1 stroop above achievable payout is rejected with no state change.
    assert!(h
        .curve
        .try_sell(&seller, &half, &(exact_net + 1), &u64::MAX)
        .is_err());
    assert_eq!(h.curve.get_tokens_sold(), amount);
    assert_eq!(h.token.balance_of(&seller), amount);

    let got = h.curve.sell(&seller, &half, &exact_net, &u64::MAX);
    assert_eq!(got, exact_net);
    assert_eq!(h.curve.get_tokens_sold(), amount - half);
}

#[test]
fn test_reentrancy_guard_blocks_nested_entry() {
    use soroban_sdk::symbol_short;

    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let trader = generate_address(&env);
    fund_trader(&h, &trader, 1_000 * SCALE);

    let amount = 10_000_000 * SCALE;
    h.curve.buy(&trader, &amount, &i128::MAX, &u64::MAX);

    env.as_contract(&h.curve_id, || {
        env.storage()
            .persistent()
            .set(&symbol_short!("in_flight"), &true);
    });
    assert!(h
        .curve
        .try_buy(&trader, &(1_000_000 * SCALE), &i128::MAX, &u64::MAX)
        .is_err());
    assert!(h
        .curve
        .try_sell(&trader, &(1_000_000 * SCALE), &0i128, &u64::MAX)
        .is_err());
    assert_eq!(h.curve.get_tokens_sold(), amount);

    env.as_contract(&h.curve_id, || {
        env.storage()
            .persistent()
            .set(&symbol_short!("in_flight"), &false);
    });
    h.curve
        .sell(&trader, &(1_000_000 * SCALE), &0i128, &u64::MAX);
    assert_eq!(h.curve.get_tokens_sold(), amount - 1_000_000 * SCALE);
}

#[test]
fn test_trades_respect_deadline() {
    use soroban_sdk::testutils::Ledger;

    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let trader = generate_address(&env);
    fund_trader(&h, &trader, 1_000 * SCALE);

    env.ledger().set_timestamp(1_000_000);
    let amount = 10_000_000 * SCALE;
    h.curve.buy(&trader, &amount, &i128::MAX, &1_000_000);

    env.ledger().set_timestamp(1_000_001);
    assert!(h
        .curve
        .try_buy(&trader, &(1_000_000 * SCALE), &i128::MAX, &1_000_000)
        .is_err());
    assert!(h
        .curve
        .try_sell(&trader, &(1_000_000 * SCALE), &0i128, &1_000_000)
        .is_err());

    assert_eq!(h.curve.get_tokens_sold(), amount);
    h.curve
        .sell(&trader, &(5_000_000 * SCALE), &0i128, &1_000_001);
    assert_eq!(h.curve.get_tokens_sold(), 5_000_000 * SCALE);
}

#[test]
fn test_withdraw_fees_transfers_real_xlm_and_never_touches_reserve() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let trader = generate_address(&env);
    let recipient = generate_address(&env);
    fund_trader(&h, &trader, 2_000 * SCALE);

    // 1% fee (100 bps).
    h.curve.set_fee_rate(&100i128);

    let buy_amount = 100_000_000 * SCALE;
    let owed = h.curve.buy(&trader, &buy_amount, &i128::MAX, &u64::MAX);
    let reserve_after_buy = h.curve.get_reserve();
    let fees_after_buy = h.curve.get_admin_fees();
    assert_eq!(reserve_after_buy + fees_after_buy, owed);
    assert_eq!(h.xlm.balance(&h.curve_id), reserve_after_buy + fees_after_buy);

    // Sell half; more fees accumulate.
    h.curve
        .sell(&trader, &(50_000_000 * SCALE), &0i128, &u64::MAX);
    let reserve_before_withdraw = h.curve.get_reserve();
    let fees_before_withdraw = h.curve.get_admin_fees();
    assert!(fees_before_withdraw > fees_after_buy);
    assert_eq!(
        h.xlm.balance(&h.curve_id),
        reserve_before_withdraw + fees_before_withdraw
    );

    // Withdraw fees transfers real XLM to recipient and leaves reserve intact.
    let withdrawn = h.curve.withdraw_fees(&recipient);
    assert_eq!(withdrawn, fees_before_withdraw);
    assert_eq!(h.xlm.balance(&recipient), withdrawn);
    assert_eq!(h.curve.get_admin_fees(), 0);
    assert_eq!(h.curve.get_reserve(), reserve_before_withdraw);
    assert_eq!(h.xlm.balance(&h.curve_id), reserve_before_withdraw);

    // Second withdraw fails since no fees remain (cannot touch reserve).
    assert!(h.curve.try_withdraw_fees(&recipient).is_err());

    // Trader can still exit their remaining 50M tokens cleanly from the intact reserve.
    let exit_net = h
        .curve
        .sell(&trader, &(50_000_000 * SCALE), &0i128, &u64::MAX);
    assert!(exit_net > 0);
    assert_eq!(h.curve.get_tokens_sold(), 0);
    assert_eq!(
        h.xlm.balance(&h.curve_id),
        h.curve.get_reserve() + h.curve.get_admin_fees()
    );
}

#[test]
fn test_full_curve_supply_can_be_bought_for_8000_xlm() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let whale = generate_address(&env);
    fund_trader(&h, &whale, 10_000 * SCALE);

    let total_cost = h
        .curve
        .buy(&whale, &(800_000_000 * SCALE), &i128::MAX, &u64::MAX);
    assert_eq!(total_cost, 8_000 * SCALE);
    assert!(h.curve.is_graduated());
    assert_eq!(h.curve.get_price(), 500); // 0.00005 XLM (25x initial price)
    assert_eq!(h.token.balance_of(&whale), 800_000_000 * SCALE);
    assert_eq!(h.xlm.balance(&h.curve_id), 8_000 * SCALE);

    // Cannot exceed curve supply.
    assert!(h
        .curve
        .try_buy(&whale, &1i128, &i128::MAX, &u64::MAX)
        .is_err());
}

#[test]
fn test_price_increases_monotonically_on_buys() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let buyer = generate_address(&env);
    fund_trader(&h, &buyer, 5_000 * SCALE);

    let mut prev_price = h.curve.get_price();
    for _ in 0..5 {
        h.curve
            .buy(&buyer, &(50_000_000 * SCALE), &i128::MAX, &u64::MAX);
        let price = h.curve.get_price();
        assert!(price > prev_price);
        prev_price = price;
    }
}

// ---------------------------------------------------------------------------
// Gate 0 defect tests (tracked through Gates 1 & 2)
// ---------------------------------------------------------------------------

#[test]
fn test_defect_initialize_cannot_be_reinitialized() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let buyer = generate_address(&env);
    fund_trader(&h, &buyer, 1_000 * SCALE);

    let cost = h
        .curve
        .buy(&buyer, &(10_000_000 * SCALE), &i128::MAX, &u64::MAX);
    assert!(cost > 0);
    let before = h.curve.get_curve_info();

    let attacker = generate_address(&env);
    let fake_token = generate_address(&env);
    let fake_asset = generate_address(&env);
    let result = h
        .curve
        .try_initialize(&fake_token, &fake_asset, &default_params(), &attacker);
    assert!(
        result.is_err(),
        "DEFECT: initialize succeeded a second time without auth or re-init guard"
    );

    let after = h.curve.get_curve_info();
    assert_eq!(after.admin, before.admin);
    assert_eq!(after.token_id, before.token_id);
    assert_eq!(after.reserve_asset, before.reserve_asset);
    assert_eq!(after.reserve, before.reserve);
    assert_eq!(after.tokens_sold, before.tokens_sold);
}

#[test]
fn test_defect_small_buy_cannot_cost_zero() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let buyer = generate_address(&env);
    fund_trader(&h, &buyer, 100 * SCALE);

    let cost = h.curve.buy(&buyer, &1i128, &i128::MAX, &u64::MAX);
    assert!(
        cost > 0,
        "DEFECT: buying 1 token unit succeeded with cost == 0"
    );
    assert_eq!(h.xlm.balance(&h.curve_id), cost);
    assert_eq!(h.token.balance_of(&buyer), 1);
}

#[test]
fn test_defect_curve_admin_cannot_set_100_percent_fee_or_block_sells() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let trader = generate_address(&env);
    fund_trader(&h, &trader, 1_000 * SCALE);

    h.curve
        .buy(&trader, &(10_000_000 * SCALE), &i128::MAX, &u64::MAX);

    // Gate 2 will remove set_fee_rate / set_sell_limits and hard-cap fee at 1%.
    let fee_result = h.curve.try_set_fee_rate(&10_000i128);
    assert!(
        fee_result.is_err(),
        "DEFECT (Gate 2): curve admin was allowed to set fee_rate to 100% (10000 bps)"
    );
}
