import { Platform } from 'react-native';

/**
 * Premium via Google Play Billing / App Store (expo-iap). Two products, created in Play Console:
 * - familyfin_premium_lifetime: one-time product (₹1,999 in India; Play sets local prices elsewhere)
 * - familyfin_premium_lifetime_offer: the same Lifetime plan at 30% off (₹1,399), sold only during the 24-hour welcome offer
 * - familyfin_premium_yearly: subscription, base plan "yearly" (₹499/year), optional 7-day free-trial offer
 * - familyfin_premium_monthly: subscription, base plan "monthly" (₹79/month)
 * shortcut: purchases are trusted on the device; add server-side receipt checks if piracy matters.
 */
export const LIFETIME_SKU = 'familyfin_premium_lifetime';
export const LIFETIME_OFFER_SKU = 'familyfin_premium_lifetime_offer';
export const YEARLY_SKU = 'familyfin_premium_yearly';
export const MONTHLY_SKU = 'familyfin_premium_monthly';
export type Plan = 'lifetime' | 'yearly' | 'monthly';
const SKU: Record<Plan, string> = { lifetime: LIFETIME_SKU, yearly: YEARLY_SKU, monthly: MONTHLY_SKU };

type Iap = typeof import('expo-iap');
type Offer = { offerTokenAndroid?: string | null; paymentMode?: string | null };
let iapPromise: Promise<Iap | null> | null = null;

/** Loads the store module (absent on web and in Expo Go) and opens the store connection once. */
function iap(): Promise<Iap | null> {
  iapPromise ??= (async () => {
    if (Platform.OS === 'web') return null;
    try {
      const mod = await import('expo-iap');
      await mod.initConnection();
      return mod;
    } catch {
      return null;
    }
  })();
  return iapPromise;
}

/** Each subscription's free-trial offer if this user is eligible, else its regular offer. */
const subOffers: Partial<Record<Plan, Offer>> = {};

export interface StorePrices {
  /** Local prices as Google Play shows them, e.g. "₹1,999.00", "AED 89.99". */
  lifetime?: string;
  /** Welcome-offer Lifetime price; missing until the product exists in Play Console. */
  lifetimeOffer?: string;
  yearly?: string;
  monthly?: string;
  /** True when Play offers this user a free trial on the yearly plan. */
  trial: boolean;
}

/** Prices in the buyer's own Google Play currency, or null if the store isn't available. */
export async function storePrices(): Promise<StorePrices | null> {
  const m = await iap();
  if (!m) return null;
  try {
    const [inapp, subs] = await Promise.all([
      m.fetchProducts({ skus: [LIFETIME_SKU, LIFETIME_OFFER_SKU], type: 'in-app' }).catch(() => null),
      m.fetchProducts({ skus: [YEARLY_SKU, MONTHLY_SKU], type: 'subs' }).catch(() => null),
    ]);
    const one = (inapp as { id?: string; productId?: string; displayPrice: string }[] | null) ?? [];
    const inApp = (sku: string) => one.find((x) => (x.id ?? x.productId) === sku)?.displayPrice || undefined;
    const list = (subs as { id?: string; productId?: string; displayPrice: string; subscriptionOffers?: Offer[] }[] | null) ?? [];
    // A subscription with no active base plan for this country comes back with no offers and a blank price.
    const sub = (plan: 'yearly' | 'monthly') => {
      const p = list.find((x) => (x.id ?? x.productId) === SKU[plan]);
      // App Store products carry no Android offer tokens: on iPhone a price alone means the plan is on sale.
      const offers = (p?.subscriptionOffers ?? []).filter((o) => Platform.OS === 'ios' || o.offerTokenAndroid);
      subOffers[plan] = offers.find((o) => o.paymentMode === 'free-trial') ?? offers[0];
      return offers.length || Platform.OS === 'ios' ? p?.displayPrice || undefined : undefined;
    };
    return { lifetime: inApp(LIFETIME_SKU), lifetimeOffer: inApp(LIFETIME_OFFER_SKU), yearly: sub('yearly'), monthly: sub('monthly'), trial: subOffers.yearly?.paymentMode === 'free-trial' };
  } catch {
    return null;
  }
}

/** Starts the purchase; resolves 'purchased', 'cancelled', 'unavailable' or an error message. `offer` buys Lifetime at the welcome price. */
export async function buyPremium(plan: Plan, offer = false): Promise<'purchased' | 'cancelled' | 'unavailable' | string> {
  const m = await iap();
  const sku = plan === 'lifetime' && offer ? LIFETIME_OFFER_SKU : SKU[plan];
  if (!m) return 'unavailable';
  if (plan !== 'lifetime' && Platform.OS === 'android' && !subOffers[plan]) await storePrices();
  const subOffer = subOffers[plan];
  return new Promise((resolve) => {
    const done = (r: string) => {
      ok.remove();
      fail.remove();
      resolve(r);
    };
    const ok = m.purchaseUpdatedListener(async (purchase) => {
      if (purchase.productId !== sku || purchase.purchaseState !== 'purchased') return;
      await m.finishTransaction({ purchase, isConsumable: false }).catch(() => undefined);
      done('purchased');
    });
    const fail = m.purchaseErrorListener((error) => done(/cancel/i.test(String(error.code ?? error.message)) ? 'cancelled' : error.message || 'Purchase failed'));
    const request =
      plan === 'lifetime'
        ? m.requestPurchase({ request: { apple: { sku }, google: { skus: [sku] } }, type: 'in-app' })
        : m.requestPurchase({
            request: {
              apple: { sku: SKU[plan] },
              google: { skus: [SKU[plan]], subscriptionOffers: subOffer?.offerTokenAndroid ? [{ sku: SKU[plan], offerToken: subOffer.offerTokenAndroid }] : [] },
            },
            type: 'subs',
          });
    request.catch((e: Error) => done(e.message || 'Purchase failed'));
  });
}

/** Which plan this store account owns now (an expired yearly plan is not listed), or null if the store isn't available. */
export async function ownedPlan(): Promise<Plan | 'none' | null> {
  const m = await iap();
  if (!m) return null;
  try {
    const owned = ((await m.getAvailablePurchases()) as { productId: string }[] | null) ?? [];
    if (owned.some((p) => p.productId === LIFETIME_SKU || p.productId === LIFETIME_OFFER_SKU)) return 'lifetime';
    if (owned.some((p) => p.productId === YEARLY_SKU)) return 'yearly';
    if (owned.some((p) => p.productId === MONTHLY_SKU)) return 'monthly';
    return 'none';
  } catch {
    return null;
  }
}
