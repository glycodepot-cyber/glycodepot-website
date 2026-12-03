import test from 'node:test';
import assert from 'node:assert/strict';
import { abandonedCheckoutEvent, checkoutRef } from '../lib/payments/abandoned-event.ts';

const checkout = {
  id: '51090ca5-a637-4362-ad13-3e9be1f8cb29',
  customerName: 'Jane Buyer', customerEmail: 'jane@lab.example', customerPhone: '+1 555 0100', company: 'Lab Inc', country: 'US',
  subtotalCents: 100000, shippingCents: 4000, totalCents: 104000, currency: 'USD',
  createdAt: '2026-12-03T11:06:00Z', abandonedAt: '2026-12-03T11:40:00Z', paymentFailed: false,
  items: [{ name: 'Heparinase II — 0.25 IU', sku: 'GDA-1', quantity: 2, unitPriceCents: 50000 }],
};

test('checkout ref is short and stable', () => {
  assert.equal(checkoutRef(checkout.id), 'GD-CO-51090CA5');
});

test('abandoned event carries contact, cart, recovery link and a follow-up draft', () => {
  const e = abandonedCheckoutEvent(checkout, 'https://www.glycodepot.com/checkout/resume/x?t=1.a', 'https://www.glycodepot.com/');
  assert.equal(e.event, 'checkout.abandoned');
  assert.equal(e.checkout_ref, 'GD-CO-51090CA5');
  assert.equal(e.customer.email, 'jane@lab.example');
  assert.equal(e.total, 1040);
  assert.equal(e.items[0].line_total, 1000);
  assert.equal(e.followup_subject, 'Complete your GlycoDepot order');
  assert.match(e.followup_body, /^Hi Jane,/);
  assert.match(e.followup_body, /2 × Heparinase II — 0\.25 IU \(GDA-1\) — \$1,000\.00/);
  assert.match(e.followup_body, /Total: \$1,040\.00 \(including \$40\.00 shipping\)/);
  assert.match(e.followup_body, /checkout\/resume\/x\?t=1\.a/);
  assert.equal(e.admin_url, 'https://www.glycodepot.com/admin/orders?view=abandoned');
});

test('failed card payment gets different wording; missing link falls back to reply', () => {
  const e = abandonedCheckoutEvent({ ...checkout, paymentFailed: true }, null);
  assert.match(e.followup_subject, /didn't go through/);
  assert.match(e.followup_body, /Reply to this email and we'll send you a secure payment link/);
  assert.equal(e.recovery_url, null);
});
