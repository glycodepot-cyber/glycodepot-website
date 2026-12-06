import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVendorDrafts, quoteReference } from '../lib/vendors/drafts.ts';
import { crmWebhookEvent } from '../lib/crm/webhook-event.ts';

const glyconovo = { id: 'vnd_glyconovo', name: 'GlycoNovo', legalName: 'GlycoNovo Technologies Co., Ltd.', contactName: 'Dr. Li', email: 'sales@glyconovo.example', ccEmails: 'ops@glyconovo.example' };
const other = { id: 'vnd_other', name: 'Other Bio', email: null };

const lines = [
  { vendor: glyconovo, name: 'K5 Polysaccharide — 25 mg', sku: 'GDA-30-SUP-010', vendorSku: 'C-K5PS', quantity: 2, priceNote: '$56.00 (2 g); $210.00 (10 g)' },
  { vendor: other, name: 'Enzyme X — 1 IU', sku: 'GDA-30-SUP-020', quantity: 1, requiresDryIce: true },
  { vendor: glyconovo, name: 'Heparinase II — 0.25 IU', sku: 'GDA-30-SUP-011', vendorSku: 'E-REHEPII', quantity: 1, requiresDryIce: true },
];

test('one draft per vendor, quote wording, no customer identity', () => {
  const ref = quoteReference('1a2b3c4d-0000-0000-0000-000000000000');
  assert.equal(ref, 'GD-RFQ-1A2B3C4D');
  const drafts = buildVendorDrafts(lines, { kind: 'quote', reference: ref, destinationCountry: 'United States' });
  assert.equal(drafts.length, 2);
  const [gn, ob] = drafts;
  assert.equal(gn.to, 'sales@glyconovo.example');
  assert.deepEqual(gn.cc, ['ops@glyconovo.example']);
  assert.equal(gn.items.length, 2);
  assert.match(gn.subject, /Quotation request GD-RFQ-1A2B3C4D — 2 items/);
  assert.match(gn.body, /^Dear Dr\. Li,/);
  assert.match(gn.body, /Your cat\. no\. C-K5PS, our ref\. GDA-30-SUP-010/);
  assert.match(gn.body, /Quantity: 2/);
  assert.match(gn.body, /Catalogue price on file: \$56\.00 \(2 g\); \$210\.00 \(10 g\) — please confirm/);
  assert.match(gn.body, /all-in price including shipping/);
  assert.match(gn.body, /Destination country: United States/);
  assert.match(gn.body, /dry ice/i);
  assert.equal(gn.items[0].priceNote, '$56.00 (2 g); $210.00 (10 g)');
  assert.equal(gn.items[1].priceNote, null);
  const noPriceLine = gn.body.split('\n').findIndex((l) => l.includes('Heparinase II'));
  assert.doesNotMatch(gn.body.split('\n').slice(noPriceLine, noPriceLine + 3).join('\n'), /Catalogue price/);
  assert.ok(gn.ready);
  assert.equal(ob.ready, false);
  assert.equal(ob.to, null);
  assert.match(ob.body, /^Dear Other Bio team,/);
});

test('order wording asks for proforma', () => {
  const [gn] = buildVendorDrafts(lines.slice(0, 1), { kind: 'order', reference: '#1042' });
  assert.match(gn.subject, /Purchase request for GlycoDepot order #1042 — 1 item$/);
  assert.match(gn.body, /proforma invoice/);
  assert.doesNotMatch(gn.body, /Destination country/);
});

test('webhook event flattens first ready vendor draft and carries customer for the CRM', () => {
  const drafts = buildVendorDrafts(lines, { kind: 'quote', reference: 'GD-RFQ-X' });
  const payload = { reference: 'abc', kind: 'quote', paid: false, name: 'Jane Buyer', email: 'jane@lab.example', productDetails: '2 × K5', vendorRequests: [drafts[1], drafts[0]] };
  const event = crmWebhookEvent({ id: 'abc', version: 1, created_at: '2026-12-03T00:00:00Z' }, payload, 'https://www.glycodepot.com/');
  assert.equal(event.event, 'quote.received');
  assert.equal(event.vendor_request_count, 2);
  assert.equal(event.vendor_email, 'sales@glyconovo.example');
  assert.equal(event.vendor_company, 'GlycoNovo Technologies Co., Ltd.');
  assert.equal(event.admin_url, 'https://www.glycodepot.com/admin/quotes/abc');
  assert.equal(event.customer.email, 'jane@lab.example');
  for (const d of event.vendor_requests) assert.doesNotMatch(d.body, /Jane|jane@lab/);
});

test('paid order event name', () => {
  const event = crmWebhookEvent({ id: 'r1', version: 2, created_at: new Date() }, { reference: 'ord-1', kind: 'order', paid: true, name: 'A', email: 'a@b.co', productDetails: '' });
  assert.equal(event.event, 'order.paid');
  assert.equal(event.has_vendor_requests, false);
  assert.equal(event.vendor_email, null);
});
