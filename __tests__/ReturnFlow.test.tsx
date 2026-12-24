import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import BrandReturnCard from '../src/screens/BrandReturnCard';
import { ReturnShipSheet } from '../src/screens/DealSheets';
import { returnCard } from '../src/dealRoom';
import { Alert } from '../src/components/AppAlert';
import { receiveDealReturn, requestDealReturn, resolveDealReturn, shipDealReturn } from '../src/api';

jest.mock('../src/api', () => ({
  BACKEND_URL: 'https://api.example.com',
  postReview: jest.fn(),
  requestDealReturn: jest.fn(),
  shipDealReturn: jest.fn(),
  receiveDealReturn: jest.fn(),
  resolveDealReturn: jest.fn(),
}));

let tree: any;
beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(async () => {
  if (tree) await act(async () => { tree.unmount(); });
  tree = null;
  jest.restoreAllMocks();
});

const content = (node: any): string =>
  typeof node === 'string' ? node : (node?.children || []).map(content).join('');
const texts = () => content(tree.toJSON());
const button = (label: string) =>
  tree.root.findAll((n: any) => typeof n.props?.onPress === 'function')
    .find((n: any) => n.props.accessibilityLabel === label || content(n) === label);
const press = async (label: string) => {
  const target = button(label);
  if (!target) throw new Error(`no button "${label}" in: ${texts().slice(0, 300)}`);
  await act(async () => { await target.props.onPress(); });
};
const render = async (el: React.ReactElement) => { await act(async () => { tree = Renderer.create(el); }); };
const typeInto = async (label: string, value: string) => {
  const input = tree.root.findAll((n: any) => n.props?.accessibilityLabel === label && typeof n.props.onChangeText === 'function')[0];
  await act(async () => { input.props.onChangeText(value); });
};

const damage = { type: 'damage_report', status: 'open', message: 'Broken', attachment_urls: ['/uploads/d.mp4'] };

test('returnCard ignores a return whose outcome was already chosen', () => {
  expect(returnCard({ action_cards: [{ type: 'return_request', status: 'received', resolution: 'replace' }] })).toBeNull();
  expect(returnCard({ action_cards: [{ type: 'return_request', status: 'shipped' }] })?.status).toBe('shipped');
  expect(returnCard({ action_cards: [] })).toBeNull();
});

test('brand: nothing shows without a damage report or return', async () => {
  await render(<BrandReturnCard token="t" deal={{ deal_id: 'D', action_cards: [] }} onChanged={jest.fn()} />);
  expect(tree.toJSON()).toBeNull();
});

test('brand: request return after a damage report', async () => {
  const onChanged = jest.fn();
  (requestDealReturn as jest.Mock).mockResolvedValue({});
  await render(<BrandReturnCard token="t" deal={{ deal_id: 'D', action_cards: [damage] }} onChanged={onChanged} />);
  expect(texts()).toContain('Broken');
  await press('Request return');
  expect(requestDealReturn).toHaveBeenCalledWith('t', 'D');
  expect(onChanged).toHaveBeenCalled();
});

test('brand: confirm the return once the creator shipped it back', async () => {
  (receiveDealReturn as jest.Mock).mockResolvedValue({});
  const ret = { type: 'return_request', status: 'shipped', courier_name: 'Delhivery', tracking_id: 'T1' };
  await render(<BrandReturnCard token="t" deal={{ deal_id: 'D', action_cards: [damage, ret] }} onChanged={jest.fn()} />);
  expect(button('Request return')).toBeUndefined();
  expect(texts()).toContain('T1');
  await press('Mark return received');
  expect(receiveDealReturn).toHaveBeenCalledWith('t', 'D');
});

test('brand: after the return arrived, choose a replacement or a refund', async () => {
  (resolveDealReturn as jest.Mock).mockResolvedValue({});
  const deal = { deal_id: 'D', action_cards: [damage, { type: 'return_request', status: 'received' }] };
  await render(<BrandReturnCard token="t" deal={deal} onChanged={jest.fn()} />);
  await press('Send a replacement');
  expect(resolveDealReturn).toHaveBeenCalledWith('t', 'D', 'replace');
  await press('Cancel and ask for a refund');
  expect(resolveDealReturn).toHaveBeenCalledWith('t', 'D', 'refund');
});

test('brand: an error from the server is shown, not swallowed', async () => {
  (requestDealReturn as jest.Mock).mockRejectedValue(new Error('A return is already in progress for this deal.'));
  await render(<BrandReturnCard token="t" deal={{ deal_id: 'D', action_cards: [damage] }} onChanged={jest.fn()} />);
  await press('Request return');
  expect(Alert.alert).toHaveBeenCalledWith('Could not save', 'A return is already in progress for this deal.');
});

test('creator: courier and tracking are both needed before shipping the return', async () => {
  (shipDealReturn as jest.Mock).mockResolvedValue({});
  const onDone = jest.fn();
  await render(<ReturnShipSheet visible token="t" dealId="D" note="Pack it well" onClose={jest.fn()} onDone={onDone} />);
  expect(texts()).toContain('Pack it well');
  await press('Mark as shipped back');
  expect(shipDealReturn).not.toHaveBeenCalled();
  expect(texts()).toContain('Enter the courier name and the tracking ID.');
  await typeInto('Return courier name', ' Delhivery ');
  await typeInto('Return tracking ID', 'T123');
  await press('Mark as shipped back');
  expect(shipDealReturn).toHaveBeenCalledWith('t', 'D', 'Delhivery', 'T123');
  expect(onDone).toHaveBeenCalled();
});
