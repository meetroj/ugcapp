/**
 * Brand side of a damaged / wrong product (shown on the shipment screen): the
 * creator's report + video, "Request return", "Mark return received", and the
 * outcome once the product is back (a replacement, or a refund UGCad reviews).
 * Mirrors the website's BrandReturnPanel.
 */
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text } from '../components/Text';
import { Alert } from '../components/AppAlert';
import { receiveDealReturn, requestDealReturn, resolveDealReturn } from '../api';
import { returnCard } from '../dealRoom';
import { resolveMediaUrl } from '../shipmentStatus';
import { fontScale, scale } from '../theme';

type Props = { token: string; deal: any; onChanged: () => void | Promise<void> };

const damageCard = (deal: any) =>
  [...(Array.isArray(deal?.action_cards) ? deal.action_cards : [])]
    .reverse()
    .find((c: any) => c?.type === 'damage_report' && c?.status === 'open');

export default function BrandReturnCard({ token, deal, onChanged }: Props) {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const damage = damageCard(deal);
  const ret = returnCard(deal);
  if (!deal?.deal_id || (!damage && !ret)) return null;
  const dealId = String(deal.deal_id);

  const run = async (call: () => Promise<unknown>, ok: string) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await call();
      Alert.alert('Done', ok);
      await onChanged();
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error && e.message ? e.message : 'Please try again.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const button = (label: string, onPress: () => void, primary = true) => (
    <TouchableOpacity style={[styles.btn, primary ? styles.primary : styles.ghost]} onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel={label}>
      {busy ? <ActivityIndicator color={primary ? '#FFFFFF' : '#4452F0'} size="small" /> : <Text style={primary ? styles.primaryText : styles.ghostText}>{label}</Text>}
    </TouchableOpacity>
  );

  return (
    <View style={styles.card} testID="brand-return-card">
      <Text style={styles.title}>Product issue reported</Text>
      {!!damage && (
        <>
          <Text style={styles.body}>
            {`The creator reported a damaged or wrong product${damage.message ? `: "${damage.message}"` : '.'}`}
          </Text>
          {(damage.attachment_urls || []).map((u: string, i: number) => (
            <TouchableOpacity key={u} onPress={() => Linking.openURL(resolveMediaUrl(u))} accessibilityRole="link">
              <Text style={styles.link}>{`Evidence ${i + 1}`}</Text>
            </TouchableOpacity>
          ))}
        </>
      )}
      {!ret && !!damage && (
        <>
          {button('Request return', () => run(() => requestDealReturn(token, dealId), 'Return requested. The creator will ship it back.'))}
          <Text style={styles.body}>Ask for the product back. Or work it out in chat, or leave it with UGCad.</Text>
        </>
      )}
      {ret?.status === 'requested' && <Text style={styles.body}>Return requested. Waiting for the creator to ship the product back.</Text>}
      {ret?.status === 'shipped' && (
        <>
          <Text style={styles.body}>{`Shipped back via ${ret.courier_name}, tracking ${ret.tracking_id}.`}</Text>
          {button('Mark return received', () => run(() => receiveDealReturn(token, dealId), 'Return confirmed.'))}
        </>
      )}
      {ret?.status === 'received' && (
        <>
          <Text style={styles.body}>The returned product arrived. What should happen next?</Text>
          {button('Send a replacement', () => run(() => resolveDealReturn(token, dealId, 'replace'), 'Replacement agreed. Ship the new product.'))}
          {button('Cancel and ask for a refund', () => run(() => resolveDealReturn(token, dealId, 'refund'), 'Refund requested. UGCad will review.'), false)}
          <Text style={styles.body}>Replacement: you ship a new product. Refund: UGCad reviews and refunds the held money.</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: scale(12), padding: scale(14), borderRadius: scale(14), backgroundColor: '#FFF7EA', gap: scale(8) },
  title: { fontSize: fontScale(15), fontWeight: '800', color: '#8A4B00' },
  body: { fontSize: fontScale(13), color: '#6B4A1A', lineHeight: fontScale(19) },
  link: { fontSize: fontScale(13), fontWeight: '700', color: '#4452F0' },
  btn: { minHeight: scale(46), borderRadius: scale(12), alignItems: 'center', justifyContent: 'center', paddingHorizontal: scale(12) },
  primary: { backgroundColor: '#4452F0' },
  ghost: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#4452F0' },
  primaryText: { color: '#FFFFFF', fontWeight: '700', fontSize: fontScale(14) },
  ghostText: { color: '#4452F0', fontWeight: '700', fontSize: fontScale(14) },
});
