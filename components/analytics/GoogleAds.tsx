import Script from "next/script";

/**
 * Strips Stripe's return parameters (payment_intent, its client secret,
 * redirect_status) from the address bar before any analytics tag loads, so
 * they are never sent to Google as part of a page URL.
 *
 * Google Ads and GA4 themselves are loaded by Google Tag Manager
 * (GTM-PZ87BD3K); see lib/analytics/googleAds.ts for the event mapping.
 */
export function CheckoutUrlCleanup() {
  return (
    // RootLayout renders this component; beforeInteractive is supported there.
    // eslint-disable-next-line @next/next/no-before-interactive-script-outside-document
    <Script id="checkout-url-cleanup" strategy="beforeInteractive">
      {`(function(){
var u=new URL(location.href);
['payment_intent_client_secret','payment_intent','redirect_status'].forEach(function(k){u.searchParams.delete(k)});
if(u.href!==location.href)history.replaceState(history.state,'',u.href);
})();`}
    </Script>
  );
}
