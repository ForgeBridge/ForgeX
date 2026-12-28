use forgex_token::{TokenContract, TokenContractClient};
use soroban_sdk::testutils::{self, Ledger, MockAuth, MockAuthInvoke};
use soroban_sdk::token::{Client as AssetClient, StellarAssetClient};
use soroban_sdk::{Address, BytesN, Env, IntoVal, String};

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

fn deploy_curve_with_fee<'a>(env: &'a Env, fee_rate: i128) -> TestHarness<'a> {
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
    // Curve is the permanent token admin so it can mint on buy and burn on sell,
    // while exposing no path to admin_transfer, pause, revoke, hooks, or upgrade.
    token.initialize(
        &curve_id,
        &String::from_str(env, "Test Token"),
        &String::from_str(env, "TEST"),
        &7u32,
        &(1_000_000_000 * SCALE),
    );

    curve.initialize(&token_id, &xlm_id, &default_params(), &admin, &fee_rate);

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

fn deploy_curve<'a>(env: &'a Env) -> TestHarness<'a> {
    deploy_curve_with_fee(env, 0)
}

fn fund_trader(h: &TestHarness, trader: &Address, xlm_stroops: i128) {
    h.xlm_admin_client.mint(trader, &xlm_stroops);
}

#[test]
fn test_initialize() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve_with_fee(&env, 100);
    assert_eq!(h.curve.get_price(), 20);
    assert_eq!(h.curve.get_reserve_asset(), h.xlm_id);
    assert_eq!(h.curve.get_fee_rate(), 100);
    assert_eq!(h.curve.get_reserve(), 0);
    assert_eq!(h.curve.get_tokens_sold(), 0);
}

#[test]
fn test_initialize_rejects_fee_above_1_percent_or_negative() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = generate_address(&env);
    let token_id = generate_address(&env);
    let xlm_id = generate_address(&env);

    // 101 bps (> 1%) is rejected.
    let curve_id = env.register(BondingCurveContract, ());
    let curve = BondingCurveContractClient::new(&env, &curve_id);
    assert!(curve
        .try_initialize(&token_id, &xlm_id, &default_params(), &admin, &101i128)
        .is_err());

    // 10_000 bps (100%) is rejected.
    assert!(curve
        .try_initialize(&token_id, &xlm_id, &default_params(), &admin, &10_000i128)
        .is_err());

    // Negative fee is rejected.
    assert!(curve
        .try_initialize(&token_id, &xlm_id, &default_params(), &admin, &(-1i128))
        .is_err());

    // 100 bps (exact 1% cap) succeeds.
    curve.initialize(&token_id, &xlm_id, &default_params(), &admin, &100i128);
    assert_eq!(curve.get_fee_rate(), 100);
}

#[test]
fn test_get_curve_info() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve_with_fee(&env, 50);
    let info = h.curve.get_curve_info();
    assert_eq!(info.token_id, h.token_id);
    assert_eq!(info.reserve_asset, h.xlm_id);
    assert_eq!(info.admin, h.admin);
    assert_eq!(info.fee_rate, 50);
    assert_eq!(info.price, 20);
    assert_eq!(info.reserve, 0);
    assert_eq!(info.tokens_sold, 0);
    assert_eq!(info.cap, 800_000_000 * SCALE);
}

#[test]
fn test_buy_and_sell_move_real_xlm_and_tokens() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve_with_fee(&env, 100);
    let trader = generate_address(&env);
    let initial_xlm = 1_000 * SCALE;
    fund_trader(&h, &trader, initial_xlm);

    let amount = 100_000_000 * SCALE;
    let owed = h.curve.buy(&trader, &amount, &i128::MAX, &u64::MAX);
    assert!(owed > 0);
    assert_eq!(h.token.balance_of(&trader), amount);
    assert_eq!(h.token.total_supply(), amount);
    assert_eq!(
        h.xlm.balance(&h.curve_id),
        h.curve.get_reserve() + h.curve.get_admin_fees()
    );
    assert_eq!(h.xlm.balance(&trader), initial_xlm - owed);

    let net = h.curve.sell(&trader, &amount, &0i128, &u64::MAX);
    assert!(net > 0);
    assert!(net < owed, "buy then sell must never profit");
    assert_eq!(h.token.balance_of(&trader), 0);
    assert_eq!(h.token.total_supply(), 0);
    assert_eq!(h.curve.get_tokens_sold(), 0);
    assert_eq!(
        h.xlm.balance(&h.curve_id),
        h.curve.get_reserve() + h.curve.get_admin_fees()
    );
    assert_eq!(h.xlm.balance(&trader), initial_xlm - owed + net);
}

#[test]
fn test_buy_then_sell_never_makes_a_profit_even_at_zero_fee() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve_with_fee(&env, 0);
    let trader = generate_address(&env);
    fund_trader(&h, &trader, 5_000 * SCALE);

    for amount in [
        1_000 * SCALE,
        10_000_000 * SCALE,
        50_000_000 * SCALE,
        250_000_000 * SCALE,
    ] {
        let xlm_before = h.xlm.balance(&trader);
        let paid = h.curve.buy(&trader, &amount, &i128::MAX, &u64::MAX);
        let received = h.curve.sell(&trader, &amount, &0i128, &u64::MAX);
        let xlm_after = h.xlm.balance(&trader);

        assert!(received <= paid, "sell payout must never exceed buy cost");
        assert!(xlm_after <= xlm_before, "trader XLM must never increase");
        assert_eq!(
            h.xlm.balance(&h.curve_id),
            h.curve.get_reserve() + h.curve.get_admin_fees()
        );
    }
}

#[test]
fn test_random_multi_user_trades_keep_invariants_and_everyone_can_exit() {
    // Test both 0% fee (pure rounding edge case) and 1% max fee.
    for fee_rate in [0i128, 100i128] {
        let env = Env::default();
        env.mock_all_auths();
        let h = deploy_curve_with_fee(&env, fee_rate);

        let mut users = [
            generate_address(&env),
            generate_address(&env),
            generate_address(&env),
            generate_address(&env),
            generate_address(&env),
        ];
        for u in &users {
            fund_trader(&h, u, 10_000 * SCALE);
        }

        // Deterministic xorshift64 PRNG for repeatable randomized testing.
        let mut seed: u64 = 0x5EED_F026_E001_CAFEu64 ^ (fee_rate as u64);
        let mut next_u64 = || {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed
        };

        let mut total_user_xlm_spent = 0i128;
        let mut total_user_xlm_received = 0i128;

        for step in 0..80 {
            let idx = (next_u64() as usize) % users.len();
            let user = &users[idx];
            let bal = h.token.balance_of(user);
            let remaining_cap = h.curve.get_cap() - h.curve.get_tokens_sold();

            let do_sell =
                bal > 10_000 * SCALE && (next_u64() % 2 == 0 || remaining_cap < 5_000_000 * SCALE);
            if do_sell {
                let frac = ((next_u64() % 90) + 10) as i128; // 10%..99% of user balance
                let sell_amt = (bal * frac) / 100;
                if sell_amt > 0 {
                    let net = h.curve.sell(user, &sell_amt, &0i128, &u64::MAX);
                    assert!(net > 0);
                    total_user_xlm_received += net;
                }
            } else if remaining_cap > 100_000 * SCALE {
                let max_chunk = remaining_cap.min(40_000_000 * SCALE);
                let buy_amt = (((next_u64() % 39) + 1) as i128 * 1_000_000 * SCALE).min(max_chunk);
                let (quote_cost, quote_fee) = h.curve.quote_buy(&buy_amt);
                let needed = quote_cost + quote_fee;
                if h.xlm.balance(user) >= needed {
                    let paid = h.curve.buy(user, &buy_amt, &needed, &u64::MAX);
                    assert_eq!(paid, needed);
                    total_user_xlm_spent += paid;
                }
            }

            // Periodically withdraw fees mid-session to confirm withdrawals never break solvency.
            if step % 20 == 19 && h.curve.get_admin_fees() > 0 {
                let fee_dest = generate_address(&env);
                let withdrawn = h.curve.withdraw_fees(&fee_dest);
                assert_eq!(h.xlm.balance(&fee_dest), withdrawn);
            }

            // Invariant 1: curve XLM balance ALWAYS equals reserve + unclaimed fees.
            assert_eq!(
                h.xlm.balance(&h.curve_id),
                h.curve.get_reserve() + h.curve.get_admin_fees(),
                "XLM balance diverged from reserve + fees at step {step}"
            );
            // Invariant 2: curve tokens_sold ALWAYS equals token total_supply.
            assert_eq!(h.curve.get_tokens_sold(), h.token.total_supply());
        }

        // Every single holder MUST be able to exit 100% of their remaining balance.
        for user in users.iter_mut() {
            let bal = h.token.balance_of(user);
            if bal > 0 {
                let net = h.curve.sell(user, &bal, &0i128, &u64::MAX);
                assert!(net > 0);
                total_user_xlm_received += net;
                assert_eq!(h.token.balance_of(user), 0);
            }
            assert_eq!(
                h.xlm.balance(&h.curve_id),
                h.curve.get_reserve() + h.curve.get_admin_fees()
            );
        }

        // All tokens exited cleanly.
        assert_eq!(h.curve.get_tokens_sold(), 0);
        assert_eq!(h.token.total_supply(), 0);
        // Aggregate users never extracted more XLM than they put in.
        assert!(total_user_xlm_received <= total_user_xlm_spent);
        assert!(h.curve.get_reserve() >= 0);
    }
}

#[test]
fn test_creator_cannot_mint_seize_freeze_hook_or_upgrade_token() {
    let env = Env::default();
    let h = deploy_curve_with_fee(&env, 100);
    let creator = h.admin.clone();
    let holder = generate_address(&env);

    // Fund holder and buy tokens (using mock_all_auths only for setup).
    env.mock_all_auths();
    fund_trader(&h, &holder, 1_000 * SCALE);
    h.curve
        .buy(&holder, &(10_000_000 * SCALE), &i128::MAX, &u64::MAX);

    // Now clear mock_all_auths and ONLY authorize as `creator` (never as `curve_id`).
    // Every single privileged token action by `creator` MUST fail!
    env.mock_auths(&[MockAuth {
        address: &creator,
        invoke: &MockAuthInvoke {
            contract: &h.token_id,
            fn_name: "mint",
            args: (creator.clone(), 1_000i128).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    assert!(
        h.token.try_mint(&creator, &1_000i128).is_err(),
        "creator must NOT be able to mint tokens"
    );

    env.mock_auths(&[MockAuth {
        address: &creator,
        invoke: &MockAuthInvoke {
            contract: &h.token_id,
            fn_name: "admin_transfer",
            args: (holder.clone(), creator.clone(), 1_000i128).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    assert!(
        h.token
            .try_admin_transfer(&holder, &creator, &1_000i128)
            .is_err(),
        "creator must NOT be able to seize holder tokens via admin_transfer"
    );

    env.mock_auths(&[MockAuth {
        address: &creator,
        invoke: &MockAuthInvoke {
            contract: &h.token_id,
            fn_name: "set_paused",
            args: (true,).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    assert!(
        h.token.try_set_paused(&true).is_err(),
        "creator must NOT be able to pause the token"
    );

    env.mock_auths(&[MockAuth {
        address: &creator,
        invoke: &MockAuthInvoke {
            contract: &h.token_id,
            fn_name: "set_authorized",
            args: (holder.clone(), false).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    assert!(
        h.token.try_set_authorized(&holder, &false).is_err(),
        "creator must NOT be able to freeze/revoke a holder"
    );

    let fake_hook = generate_address(&env);
    env.mock_auths(&[MockAuth {
        address: &creator,
        invoke: &MockAuthInvoke {
            contract: &h.token_id,
            fn_name: "set_transfer_hook",
            args: (Some(fake_hook.clone()),).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    assert!(
        h.token.try_set_transfer_hook(&Some(fake_hook)).is_err(),
        "creator must NOT be able to attach a transfer hook"
    );

    let fake_wasm = BytesN::from_array(&env, &[9u8; 32]);
    env.mock_auths(&[MockAuth {
        address: &creator,
        invoke: &MockAuthInvoke {
            contract: &h.token_id,
            fn_name: "upgrade",
            args: (fake_wasm.clone(),).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    assert!(
        h.token.try_upgrade(&fake_wasm).is_err(),
        "creator must NOT be able to upgrade the token"
    );

    // Holder's balance is untouched and token is not paused or revoked.
    assert_eq!(h.token.balance_of(&holder), 10_000_000 * SCALE);
    assert!(!h.token.paused());
    assert!(h.token.authorized(&holder));
}

#[test]
fn test_buy_rejects_non_positive_amounts() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let buyer = generate_address(&env);
    fund_trader(&h, &buyer, 1_000 * SCALE);

    assert!(h
        .curve
        .try_buy(&buyer, &0i128, &i128::MAX, &u64::MAX)
        .is_err());
    assert!(h
        .curve
        .try_buy(&buyer, &(-10i128), &i128::MAX, &u64::MAX)
        .is_err());
    assert_eq!(h.curve.get_tokens_sold(), 0);
    assert_eq!(h.curve.get_reserve(), 0);
}

#[test]
fn test_expired_deadline_and_slippage_fail_with_no_state_change() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve_with_fee(&env, 100);
    let trader = generate_address(&env);
    fund_trader(&h, &trader, 2_000 * SCALE);

    env.ledger().set_timestamp(1_000_000);
    let amount = 10_000_000 * SCALE;
    h.curve.buy(&trader, &amount, &i128::MAX, &1_000_000);

    let snap_reserve = h.curve.get_reserve();
    let snap_sold = h.curve.get_tokens_sold();
    let snap_fees = h.curve.get_admin_fees();
    let snap_curve_xlm = h.xlm.balance(&h.curve_id);
    let snap_trader_xlm = h.xlm.balance(&trader);
    let snap_trader_tok = h.token.balance_of(&trader);

    // 1. Expired deadline on buy and sell -> zero state change.
    env.ledger().set_timestamp(1_000_001);
    assert!(h
        .curve
        .try_buy(&trader, &amount, &i128::MAX, &1_000_000)
        .is_err());
    assert!(h
        .curve
        .try_sell(&trader, &(amount / 2), &0i128, &1_000_000)
        .is_err());

    // 2. Slippage exceeded on buy -> zero state change.
    let (q_cost, q_fee) = h.curve.quote_buy(&amount);
    assert!(h
        .curve
        .try_buy(&trader, &amount, &(q_cost + q_fee - 1), &2_000_000)
        .is_err());

    // 3. Slippage below min_payout on sell -> zero state change.
    let (q_pay, q_sell_fee) = h.curve.quote_sell(&(amount / 2));
    assert!(h
        .curve
        .try_sell(
            &trader,
            &(amount / 2),
            &(q_pay - q_sell_fee + 1),
            &2_000_000
        )
        .is_err());

    // Verify EVERY state field is completely unchanged.
    assert_eq!(h.curve.get_reserve(), snap_reserve);
    assert_eq!(h.curve.get_tokens_sold(), snap_sold);
    assert_eq!(h.curve.get_admin_fees(), snap_fees);
    assert_eq!(h.xlm.balance(&h.curve_id), snap_curve_xlm);
    assert_eq!(h.xlm.balance(&trader), snap_trader_xlm);
    assert_eq!(h.token.balance_of(&trader), snap_trader_tok);
}

#[test]
fn test_sell_rejects_invalid_and_zero_payout_amounts() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve(&env);
    let seller = generate_address(&env);
    fund_trader(&h, &seller, 1_000 * SCALE);

    assert!(h
        .curve
        .try_sell(&seller, &0i128, &0i128, &u64::MAX)
        .is_err());
    assert!(h
        .curve
        .try_sell(&seller, &(-10i128), &0i128, &u64::MAX)
        .is_err());
    assert!(h
        .curve
        .try_sell(&seller, &100i128, &0i128, &u64::MAX)
        .is_err());

    let paid = h.curve.buy(&seller, &1i128, &i128::MAX, &u64::MAX);
    assert_eq!(paid, 1);
    assert!(h
        .curve
        .try_sell(&seller, &1i128, &0i128, &u64::MAX)
        .is_err());
    assert_eq!(h.token.balance_of(&seller), 1);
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
fn test_withdraw_fees_transfers_real_xlm_and_never_touches_reserve() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve_with_fee(&env, 100);
    let trader = generate_address(&env);
    let recipient = generate_address(&env);
    fund_trader(&h, &trader, 2_000 * SCALE);

    let buy_amount = 100_000_000 * SCALE;
    let owed = h.curve.buy(&trader, &buy_amount, &i128::MAX, &u64::MAX);
    let reserve_after_buy = h.curve.get_reserve();
    let fees_after_buy = h.curve.get_admin_fees();
    assert_eq!(reserve_after_buy + fees_after_buy, owed);
    assert_eq!(
        h.xlm.balance(&h.curve_id),
        reserve_after_buy + fees_after_buy
    );

    h.curve
        .sell(&trader, &(50_000_000 * SCALE), &0i128, &u64::MAX);
    let reserve_before_withdraw = h.curve.get_reserve();
    let fees_before_withdraw = h.curve.get_admin_fees();
    assert!(fees_before_withdraw > fees_after_buy);

    let withdrawn = h.curve.withdraw_fees(&recipient);
    assert_eq!(withdrawn, fees_before_withdraw);
    assert_eq!(h.xlm.balance(&recipient), withdrawn);
    assert_eq!(h.curve.get_admin_fees(), 0);
    assert_eq!(h.curve.get_reserve(), reserve_before_withdraw);
    assert_eq!(h.xlm.balance(&h.curve_id), reserve_before_withdraw);

    // Second withdraw fails since no fees remain (cannot touch reserve).
    assert!(h.curve.try_withdraw_fees(&recipient).is_err());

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
    assert_eq!(h.curve.get_price(), 500);
    assert_eq!(h.token.balance_of(&whale), 800_000_000 * SCALE);
    assert_eq!(h.xlm.balance(&h.curve_id), 8_000 * SCALE);

    assert!(h
        .curve
        .try_buy(&whale, &1i128, &i128::MAX, &u64::MAX)
        .is_err());
}

#[test]
fn test_defect_initialize_cannot_be_reinitialized() {
    let env = Env::default();
    env.mock_all_auths();
    let h = deploy_curve_with_fee(&env, 100);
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
    let result = h.curve.try_initialize(
        &fake_token,
        &fake_asset,
        &default_params(),
        &attacker,
        &0i128,
    );
    assert!(result.is_err());

    let after = h.curve.get_curve_info();
    assert_eq!(after.admin, before.admin);
    assert_eq!(after.token_id, before.token_id);
    assert_eq!(after.reserve_asset, before.reserve_asset);
    assert_eq!(after.fee_rate, before.fee_rate);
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
    assert!(cost > 0);
    assert_eq!(h.xlm.balance(&h.curve_id), cost);
    assert_eq!(h.token.balance_of(&buyer), 1);
}
