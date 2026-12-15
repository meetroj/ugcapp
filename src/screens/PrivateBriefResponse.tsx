import React, { useRef, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import { respondToActionCard, sendActionCard } from '../api';
import { bodyFont, fontScale, scale } from '../theme';

const reasons = ['not_my_niche', 'budget', 'timeline', 'unavailable', 'other'];

export default function PrivateBriefResponse({ deal, token, onDone }: {
  deal: Record<string, any>; token: string; onDone: () => void;
}) {
  const offer = deal.private_offer;
  const card = offer?.card;
  const [mode, setMode] = useState<'counter' | 'decline' | null>(null);
  const [terms, setTerms] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const counterSent = useRef(false);
  if (!offer?.pending) return null;
  const canRespond = card && card.recipient_id === deal.creator?.id && ['open', 'pending'].includes(card.status);
  const submit = async (action: 'accept' | 'reject' | 'counter') => {
    if (!canRespond || lock.current) return;
    if (action === 'reject' && !reason) { setError('Choose a reason.'); return; }
    if (action === 'counter' && (!(Number(terms.modified_price) > 0)
      || !/^\d{4}-\d{2}-\d{2}$/.test(terms.timeline || '')
      || !/^\d+$/.test(terms.revisions || '') || !terms.usage_rights?.trim() || !terms.diff_vs_original?.trim())) {
      setError('Enter a positive price, revisions, delivery date (YYYY-MM-DD), usage rights and reason.'); return;
    }
    lock.current = true; setBusy(true); setError('');
    try {
      if (action === 'counter' && !counterSent.current) {
        await sendActionCard(token, card.sender_id, 'counter_offer',
          { ...terms, modified_price: Number(terms.modified_price) }, deal.campaign.id);
        counterSent.current = true;
      }
      await respondToActionCard(token, card.id, action, action === 'reject' ? { decline_reason: reason } : {});
      setMode(null); onDone();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not respond. Try again.'); onDone(); }
    finally { lock.current = false; setBusy(false); }
  };
  const openCounter = () => {
    const f = card.fields || {};
    setTerms({ modified_price: String(f.modified_price ?? f.budget ?? deal.campaign?.budget_max ?? ''),
      revisions: String(f.revisions ?? 1), timeline: f.timeline || '', usage_rights: f.usage_rights || 'Organic social', diff_vs_original: '' });
    setMode('counter');
  };
  const button = (label: string, action: () => void) => <TouchableOpacity key={label} accessibilityRole="button"
    disabled={busy} onPress={action} style={styles.button}><Text style={styles.buttonText}>{label}</Text></TouchableOpacity>;
  return <View style={styles.card} testID="private-brief-response">
    <Text style={styles.title}>{canRespond ? 'Respond to this brief' : 'Counteroffer pending'}</Text>
    <Text style={styles.text}>{canRespond ? 'Accept, counter or decline the terms.' : 'Waiting for the brand to respond. Uploads and shipping unlock after acceptance.'}</Text>
    {canRespond && card.type === 'counter_offer' && <Text style={styles.text}>
      {`Proposed total: INR ${card.fields?.modified_price || 0} ? Delivery: ${card.fields?.timeline || '-'} ? Revisions: ${card.fields?.revisions ?? '-'} ? Usage: ${card.fields?.usage_rights || '-'}`}
    </Text>}
    {canRespond && !mode && <View style={styles.actions}>
      {button('Accept', () => submit('accept'))}{button('Counter', openCounter)}{button('Decline', () => setMode('decline'))}
    </View>}
    {canRespond && mode === 'counter' && <View>
      {Object.entries({ modified_price: 'Your total price (INR)', revisions: 'Revisions', timeline: 'Delivery date (YYYY-MM-DD)', usage_rights: 'Usage rights', diff_vs_original: 'Reason for counteroffer' }).map(([key, label]) => <View key={key}>
        <Text style={styles.text}>{label}</Text><TextInput accessibilityLabel={label} style={styles.input}
          value={terms[key] || ''} onChangeText={value => setTerms({ ...terms, [key]: value })} editable={!busy && !counterSent.current} />
      </View>)}
      {button(busy ? 'Sending...' : 'Send counteroffer', () => submit('counter'))}
    </View>}
    {canRespond && mode === 'decline' && <View>
      {reasons.map(value => button(`${reason === value ? '✓ ' : ''}${value.replace(/_/g, ' ')}`, () => setReason(value)))}
      {button('Confirm decline', () => submit('reject'))}
    </View>}
    {!!mode && button('Back', () => setMode(null))}
    {!!error && <Text accessibilityRole="alert" style={styles.text}>{error}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  card: { margin: scale(16), padding: scale(16), borderRadius: scale(16), backgroundColor: '#FFFFFF' },
  title: { ...bodyFont(700), fontSize: fontScale(18), color: '#11104E' },
  text: { ...bodyFont(400), fontSize: fontScale(14), color: '#535779', marginVertical: scale(8) },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: scale(8) },
  button: { padding: scale(12), backgroundColor: '#11104E', borderRadius: scale(12), marginVertical: scale(4) },
  buttonText: { ...bodyFont(600), color: '#FFFFFF', fontSize: fontScale(14) },
  input: { ...bodyFont(400), fontSize: fontScale(14), color: '#11104E', borderWidth: 1, borderColor: '#DDDDEA', borderRadius: scale(8), padding: scale(10) },
});
