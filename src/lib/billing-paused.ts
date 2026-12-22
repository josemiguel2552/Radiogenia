/**
 * The switch: while true, Radiogen.AI charges nobody.
 *
 * A constant rather than an environment variable, on purpose. A variable can
 * be missing in one deployment, and what goes wrong then is that people are
 * charged. Turning it off takes a commit someone reads — and, separately,
 * lifting the pause on each subscription in Stripe.
 */
export const BILLING_PAUSED: boolean = true;
