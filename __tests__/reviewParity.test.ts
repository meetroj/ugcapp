import { creatorNetPayable, dealAmount, activeMeta } from '../src/dealRoom';
import { shipmentLabelState, shipmentStatus } from '../src/shipmentStatus';

test('counter proposal drives displayed price and payout until accepted', () => {
  const deal = { campaign: { budget_max: 1500, booking_status: 'price_revision' },
    private_offer: { pending: true, is_counter: true, proposed_amount: 3000 }, escrow: { held_amount: 0 } };
  expect(dealAmount(deal)).toBe(3000);
  expect(activeMeta(deal).label).toBe('Counteroffer pending');
  expect(creatorNetPayable({}, dealAmount(deal))).toBe(2400);
  expect(creatorNetPayable({ net_payable: 2200 }, 3000)).toBe(2200);
  expect(creatorNetPayable({ deductions: [{ label: 'Platform fee', amount: 600 }] }, 3000)).toBe(2400);
});

test.each(['awaiting_pickup_address', 'awaiting_creator_address', 'awaiting_delivery_address'])(
  'stale labels stay unavailable while %s', status => {
    const shipment = { status, label_url: '/old-label.pdf', tracking_number: 'AWB1' };
    expect(shipmentLabelState(shipment).canDownload).toBe(false);
    expect(shipmentLabelState(shipment).guidance).toContain('address');
    expect(shipmentStatus(shipment).key).toBe('awaiting');
  },
);

test('real labels are printable before pickup; simulated shipments need no printing', () => {
  expect(shipmentLabelState({ status: 'awaiting_pickup', label_url: '/label.pdf' }).canDownload).toBe(true);
  expect(shipmentLabelState({ status: 'awaiting_pickup', label_url: '/label.pdf', is_test: true }).canDownload).toBe(false);
  expect(shipmentLabelState({ status: 'cancelled', label_url: '/label.pdf' }).canDownload).toBe(false);
});
