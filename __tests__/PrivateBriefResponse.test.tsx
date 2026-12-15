import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { TouchableOpacity } from 'react-native';
import PrivateBriefResponse from '../src/screens/PrivateBriefResponse';
import { respondToActionCard, sendActionCard } from '../src/api';
jest.mock('../src/api', () => ({ respondToActionCard: jest.fn(), sendActionCard: jest.fn() }));
const text = (n: any): string => typeof n === 'string' ? n : (n.children || []).map(text).join('');
const deal = { creator: { id: 'creator' }, campaign: { id: 'brief' }, private_offer: {
  pending: true, card: { id: 'invite', status: 'open', recipient_id: 'creator', sender_id: 'brand', fields: {} },
} };

test('creator sees Accept, Counter and Decline and can accept the invitation', async () => {
  (respondToActionCard as jest.Mock).mockResolvedValue({});
  const onDone = jest.fn(); let tree: any;
  await act(async () => { tree = Renderer.create(<PrivateBriefResponse deal={deal} token="token" onDone={onDone} />); });
  const buttons = tree.root.findAllByType(TouchableOpacity);
  expect(buttons.map(text)).toEqual(['Accept', 'Counter', 'Decline']);
  await act(async () => buttons[0].props.onPress());
  expect(respondToActionCard).toHaveBeenCalledWith('token', 'invite', 'accept', {});
  expect(onDone).toHaveBeenCalled();
  expect(sendActionCard).not.toHaveBeenCalled();
  await act(async () => tree.unmount());
});

test('a sent counter shows waiting without acceptance or upload actions', async () => {
  let tree: any;
  await act(async () => { tree = Renderer.create(<PrivateBriefResponse deal={{ ...deal, private_offer: { pending: true, party: 'brand', is_counter: true } }} token="token" onDone={() => {}} />); });
  expect(text(tree.toJSON())).toContain('Counteroffer pending');
  expect(tree.root.findAllByType(TouchableOpacity)).toHaveLength(0);
  await act(async () => tree.unmount());
});


test('counter sends new terms and marks the original invitation countered', async () => {
  jest.clearAllMocks();
  (sendActionCard as jest.Mock).mockResolvedValue({});
  (respondToActionCard as jest.Mock).mockResolvedValue({});
  let tree: any;
  await act(async () => { tree = Renderer.create(<PrivateBriefResponse deal={deal} token="token" onDone={() => {}} />); });
  const press = async (label: string) => act(async () => tree.root.findAllByType(TouchableOpacity).find((n: any) => text(n) === label).props.onPress());
  await press('Counter');
  for (const [label, value] of Object.entries({ 'Your total price (INR)': '3000', Revisions: '2', 'Delivery date (YYYY-MM-DD)': '2026-12-22', 'Reason for counteroffer': 'More work' })) {
    await act(async () => tree.root.findAll((n: any) => n.props.accessibilityLabel === label && n.props.onChangeText)[0].props.onChangeText(value));
  }
  await press('Send counteroffer');
  expect(sendActionCard).toHaveBeenCalledWith('token', 'brand', 'counter_offer', expect.objectContaining({ modified_price: 3000, revisions: '2', timeline: '2026-12-22', diff_vs_original: 'More work' }), 'brief');
  expect(respondToActionCard).toHaveBeenCalledWith('token', 'invite', 'counter', {});
  await act(async () => tree.unmount());
});
