import { canUseShipping } from '../dealRoom';
import { useLiveEffect } from "../liveUpdates";
/**
 * Manage Shipment — the native replacement for the web
 * /dashboard/business/shipments page. There is no brand-wide shipments
 * endpoint, so this derives the list from the brand's campaigns that have a
 * selected creator and reads each one's shipment from
 * GET /api/shipment/{campaign_id}. Like the website, it lists the campaigns
 * that need a shipment (requires_shipment); starting one happens on the
 * detail screen.
 */
import React, { useCallback, useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, TextInput } from '../components/Text';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import AppHeader from '../components/AppHeader';
import { SkeletonList } from '../components/Skeleton';
import { ApiError, NetworkError, getCampaigns, getBusinessDeals, getShipment } from '../api';
import { isMockShipment, needsShipment, shipmentStatus } from '../shipmentStatus';
import { CONTENT_MAX_WIDTH, NAV_CLEARANCE, scale, fontScale } from '../theme';

type Props = {
  token: string;
  onBack: () => void;
  onNavigate: (path: string) => void;
  onNotifications?: () => void;
  onMessages?: () => void;
  /** Unread chat count for the header badge. */
  unread?: number;
};

type Row = {
  campaignId: string;
  /** One row per hired creator: each gets their own shipment. */
  creatorId?: string;
  creatorName?: string;
  title: string;
  budget: number;
  creators: number;
  /** False until a creator is selected: nothing to ship yet. */
  hasCreator: boolean;
  /** null while loading or when the campaign has no shipment yet. */
  shipment: Record<string, any> | null;
  /** ms timestamp used to list the newest first. */
  at?: number;
  startedAt?: string;
};

/** Tabs mirror the shipment lifecycle. */
const TABS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'To be shipped' },
  { key: 'transit', label: 'In Transit' },
  { key: 'delivered', label: 'Delivered' },
];

const text = (value: unknown, fallback = '') =>
  typeof value === 'string' && value.trim() ? value.trim() : fallback;

/** "29 Aug 2026" or ''. */
const shipDate = (value: unknown): string => {
  if (!value) return '';
  const date = new Date(String(value));
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const rupees = (value: unknown) =>
  `Rs. ${(Number(value) || 0).toLocaleString('en-IN', {
    maximumFractionDigits: 0,
  })}`;

/** Chip + action word per row, from the shared status mapping (see shipmentStatus.ts). */
const statusOf = (row: Row) => shipmentStatus(row.shipment, row.hasCreator);
const actionOf = (row: Row) => {
  const key = statusOf(row).key;
  return key === 'nocreator'
    ? 'Select'
    : key === 'delivered'
    ? 'View'
    : key === 'transit' || key === 'pickup'
    ? 'Track'
    : 'Ship';
};

function Icon({
  name,
  color = '#7C819C',
  size = 20,
}: {
  name: string;
  color?: string;
  size?: number;
}) {
  const line = {
    stroke: color,
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  return (
    <Svg width={scale(size)} height={scale(size)} viewBox="0 0 24 24" fill="none">
      {name === 'search' && (
        <>
          <Circle cx="11" cy="11" r="6.5" {...line} />
          <Path d="m16 16 4 4" {...line} />
        </>
      )}
      {name === 'box' && (
        <>
          <Path d="M12 3.5 20 7.5v9L12 20.5 4 16.5v-9Z" {...line} />
          <Path d="M4 7.5 12 11.5l8-4M12 11.5v9" {...line} />
        </>
      )}
      {name === 'chevron' && <Path d="m9.5 5 6 7-6 7" {...line} />}
      {name === 'truck' && (
        <>
          <Rect x={2.5} y={7} width={11} height={9} rx={1.8} {...line} />
          <Path d="M13.5 10.5H17l3 3v2.5h-6.5z" {...line} />
          <Circle cx="7" cy="18" r="1.8" {...line} />
          <Circle cx="16.5" cy="18" r="1.8" {...line} />
        </>
      )}
    </Svg>
  );
}

function BrandShipments({
  token,
  onBack,
  onNavigate,
  onNotifications,
  onMessages,
  unread = 0,
}: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [tab, setTab] = useState('all');
  const [work, setWork] = useState('all');
  const [query, setQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [oldest, setOldest] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // A failed load must not read as "No shipments".
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    try {
      const [list, deals] = await Promise.all([getCampaigns(token), getBusinessDeals(token)]);

      // Same set as the website: briefs that need a physical shipment. Ones
      // with no creator yet stay listed as "Awaiting creator".
      const shippable = list.filter(needsShipment);

      // One shipment per hired creator, each on its own endpoint call. A 404
      // simply means nothing has been requested yet. Single-creator briefs keep
      // the plain (creator-less) call, exactly as before.
      const pairs = shippable.flatMap(campaign => {
        const hired = Array.isArray(campaign.selected_creators)
          ? campaign.selected_creators.map(String)
          : [];
        const hasCreator = hired.length > 0 || !!campaign.selected_creator;
        return hired.length > 1
          ? hired.map((id: string) => ({ campaign, creatorId: id, hasCreator }))
          : [{ campaign, creatorId: undefined as string | undefined, hasCreator }];
      });
      const eligible = pairs.filter(({ campaign, creatorId }) => {
        const deal = deals.find((d: any) => String(d.campaign?.id || d.campaign_id) === String(campaign.id)
          && (!creatorId || String(d.creator?.id || d.creator_id) === creatorId));
        return deal ? canUseShipping(deal) : campaign.visibility !== 'private';
      });
      const built = await Promise.all(
        eligible.map(async ({ campaign, creatorId, hasCreator }) => {
          const campaignId = String(campaign.id ?? '');
          let shipment: Record<string, any> | null = null;
          if (hasCreator) {
            try {
              shipment = await getShipment(token, campaignId, creatorId);
            } catch (error) {
              // 404 = nothing requested yet. Anything else is a real failure
              // (offline, server error): surface it instead of "Ready to ship".
              if (!(error instanceof ApiError && error.status === 404)) throw error;
            }
          }
          const bids: Record<string, any>[] = Array.isArray(campaign.bids)
            ? (campaign.bids as Record<string, any>[])
            : [];
          const recipientId = creatorId || String(campaign.selected_creator || campaign.selected_creators?.[0] || '');
          const bid = bids.find(b => String(b?.creator_id) === recipientId);
          const startedAt = (campaign.creator_started_at as Record<string, string> | undefined)?.[recipientId]
            || ((campaign.selected_creators?.length || 1) === 1 ? campaign.work_started_at : null)
            || shipment?.requested_at || shipment?.created_at || '';
          return {
            campaignId,
            creatorId,
            creatorName: bid
              ? text(bid.creator_name || bid.creator_nickname, 'Creator')
              : undefined,
            hasCreator,
            title: text(campaign.title, 'Untitled campaign'),
            budget: Number(campaign.budget || campaign.budget_max) || 0,
            creators: Array.isArray(campaign.selected_creators)
              ? campaign.selected_creators.length
              : campaign.selected_creator
              ? 1
              : 0,
            shipment,
            startedAt,
            at: new Date(String(startedAt)).getTime() || 0,
          } as Row;
        }),
      );
      setRows(built);
      setLoadError('');
    } catch (error) {
      // Keep whatever is on screen and say the refresh failed.
      setLoadError(
        error instanceof NetworkError
          ? "You're offline. Check your connection and try again."
          : error instanceof Error && error.message
          ? error.message
          : 'Could not load shipments. Please try again.',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useLiveEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return [...rows].sort((a, b) => !a.at ? (!b.at ? 0 : 1) : !b.at ? -1 : oldest ? a.at - b.at : b.at - a.at).filter(row => {
      const state = statusOf(row).key;
      if (work === 'todo' && !['ready', 'awaiting', 'pickup'].includes(state)) return false;
      if (work === 'done' && state !== 'delivered') return false;
      if (tab === 'pending' ? !['ready', 'awaiting', 'pickup'].includes(state) : tab !== 'all' && state !== tab) return false;
      const d = row.startedAt ? new Date(row.startedAt) : null;
      const date = d && !Number.isNaN(d.getTime()) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
      if ((from && (!date || date < from)) || (to && (!date || date > to))) return false;
      if (!needle) return true;
      return (
        row.title.toLowerCase().includes(needle) ||
        (row.creatorName || '').toLowerCase().includes(needle) ||
        String(row.shipment?.tracking_number || '').toLowerCase().includes(needle) ||
        String(row.shipment?.courier_name || '').toLowerCase().includes(needle)
      );
    });
  }, [query, rows, tab, from, to, oldest, work]);

  const countFor = useCallback(
    (key: string) =>
      key === 'all'
        ? rows.length
        : rows.filter(row => key === 'pending' ? ['ready', 'awaiting', 'pickup'].includes(statusOf(row).key) : statusOf(row).key === key).length,
    [rows],
  );

  return (
    <View style={styles.screen}>
      <View style={styles.topBar}>
        <AppHeader
          title="Manage Shipment"
          onBack={onBack}
          onNotifications={onNotifications}
          onMessages={onMessages}
        unreadMessages={unread}
        />
      </View>

      <View style={styles.sheet}>
       <View style={styles.inner}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.tabsBar}
          contentContainerStyle={styles.tabs}
        >
          {TABS.map(item => {
            const active = tab === item.key;
            return (
              <TouchableOpacity
                key={item.key}
                style={[styles.tab, active && styles.tabActive]}
                onPress={() => { setTab(item.key); setWork('all'); }}
                accessibilityRole="button"
                hitSlop={{ top: 5, bottom: 5, left: 2, right: 2 }}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>
                  {item.label} ({countFor(item.key)})
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View style={styles.searchWrap}>
          <Icon name="search" color="#9498B0" size={17} />
          <TextInput
            style={styles.search}
            value={query}
            onChangeText={setQuery}
            placeholder="Search campaigns, creators or tracking"
            placeholderTextColor="#A9ADC2"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        <View style={styles.searchWrap}>
          <TouchableOpacity onPress={() => setFiltersOpen(v => !v)} accessibilityRole="button" accessibilityLabel="Filter shipments"><Text style={styles.tabText}>Filter</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => setOldest(v => !v)} accessibilityRole="button"><Text style={styles.tabText}>{oldest ? 'Oldest first' : 'Newest first'}</Text></TouchableOpacity>
        </View>
        <View style={styles.searchWrap}>
          {[['all', 'All work'], ['todo', 'Need to do'], ['done', 'Done']].map(([key, label]) => (
            <TouchableOpacity key={key} style={[styles.tab, work === key && styles.tabActive]} onPress={() => { setWork(key); setTab('all'); }} accessibilityRole="button" accessibilityState={{ selected: work === key }}>
              <Text style={[styles.tabText, work === key && styles.tabTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {filtersOpen && <View style={styles.searchWrap}>
          <TextInput style={styles.search} accessibilityLabel="Process started from" placeholder="From YYYY-MM-DD" value={from} onChangeText={setFrom} />
          <TextInput style={styles.search} accessibilityLabel="Process started to" placeholder="To YYYY-MM-DD" value={to} onChangeText={setTo} />
          <TouchableOpacity onPress={() => { setFrom(''); setTo(''); setQuery(''); }} accessibilityRole="button"><Text style={styles.tabText}>Clear</Text></TouchableOpacity>
        </View>}

        {loading ? (
          <View style={styles.content}>
            <SkeletonList count={5} lines={2} />
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  load();
                }}
              />
            }
          >
            {!!loadError && (
              <View style={styles.errorBox} testID="shipments-error">
                <Text style={styles.errorText}>
                  {loadError}
                  {rows.length ? ' Showing the last list we loaded.' : ''}
                </Text>
                <TouchableOpacity
                  style={styles.retryBtn}
                  onPress={() => {
                    setLoading(true);
                    load();
                  }}
                  accessibilityRole="button"
                  testID="shipments-retry"
                >
                  <Text style={styles.retryText}>Retry</Text>
                </TouchableOpacity>
              </View>
            )}
            {!visible.length && !loadError ? (
              <View style={styles.empty}>
                <Icon name="box" color="#C3C6D6" size={34} />
                <Text style={styles.emptyTitle}>No shipments</Text>
                <Text style={styles.emptyText}>
                  {query.trim()
                    ? 'No campaign matches your search. Try a different name.'
                    : tab === 'all'
                    ? 'Campaigns that need a physical product shipped appear here.'
                    : 'Nothing in this state right now.'}
                </Text>
              </View>
            ) : (
              visible.map(row => {
                const chip = statusOf(row);
                const tracking = text(row.shipment?.tracking_number);
                const courier = text(row.shipment?.courier_name);
                const eta = shipDate(row.shipment?.expected_delivery);
                const mock = isMockShipment(row.shipment);
                return (
                  <TouchableOpacity
                    key={`${row.campaignId}~${row.creatorId ?? ''}`}
                    style={styles.card}
                    onPress={() =>
                      onNavigate(
                        !row.hasCreator
                          ? `/campaigns/${row.campaignId}`
                          : row.creatorId
                          ? `/shipment/${row.campaignId}?creator=${encodeURIComponent(row.creatorId)}`
                          : `/shipment/${row.campaignId}`,
                      )
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`${row.title}, ${chip.label}, ${actionOf(row)}`}
                  >
                    <View style={styles.cardTop}>
                      <View style={styles.badge}>
                        <Text style={styles.badgeText}>
                          {row.title.charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <View style={styles.cardCopy}>
                        <Text style={styles.cardTitle} numberOfLines={1}>
                          {row.title}
                          {row.creatorName ? ` · ${row.creatorName}` : ''}
                        </Text>
                        <Text style={styles.cardMeta}>
                          Process started: {shipDate(row.startedAt) || 'Not recorded'}
                        </Text>
                        <Text style={styles.cardMeta}>
                          Budget: {rupees(row.budget)} · {row.creators}{' '}
                          {row.creators === 1 ? 'creator' : 'creators'}
                        </Text>
                      </View>
                      <View style={[styles.chip, { backgroundColor: chip.bg }]}>
                        <Text style={[styles.chipText, { color: chip.fg }]}>
                          {chip.label}
                        </Text>
                      </View>
                    </View>

                    {!!tracking && (
                      <View style={styles.trackRow}>
                        <Icon name="truck" color="#5C6180" size={15} />
                        <Text style={styles.trackText} numberOfLines={1}>
                          {courier ? `${courier} · ` : ''}
                          {tracking}
                          {eta ? ` · Est. ${eta}` : ''}
                        </Text>
                        <Text style={styles.actionText}>{actionOf(row)}</Text>
                        <Icon name="chevron" color="#B9BCCC" size={14} />
                      </View>
                    )}
                    {!tracking && (
                      <View style={styles.trackRow}>
                        <Text style={styles.trackText} numberOfLines={1}>
                          {eta
                            ? `Est. delivery ${eta}`
                            : row.hasCreator
                            ? 'No tracking yet'
                            : 'Select a creator to start shipping'}
                        </Text>
                        <Text style={styles.actionText}>{actionOf(row)}</Text>
                        <Icon name="chevron" color="#B9BCCC" size={14} />
                      </View>
                    )}
                    {mock && (
                      <Text style={styles.mockText} testID="mock-shipment">
                        Test label: this tracking number is not from a real courier.
                      </Text>
                    )}
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        )}
       </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Navy backdrop behind the header; the rounded sheet below covers the rest,
  // matching the creator tabs.
  screen: { flex: 1, backgroundColor: '#0E1330' },
  sheet: {
    flex: 1,
    backgroundColor: '#F7F7FD',
    borderTopLeftRadius: scale(24),
    borderTopRightRadius: scale(24),
    overflow: 'hidden',
  },
  // Tablet: tabs, search and list share one centred column.
  inner: { flex: 1, width: '100%', maxWidth: CONTENT_MAX_WIDTH, alignSelf: 'center' },
  // Wrapper for the shared AppHeader; transparent so the navy backdrop shows
  // through, matching the other brand tabs.
  topBar: { backgroundColor: 'transparent' },

  tabsBar: { flexGrow: 0, flexShrink: 0 },
  tabs: { paddingHorizontal: scale(16), gap: scale(8), paddingTop: scale(14), paddingBottom: scale(12) },
  tab: {
    height: scale(34),
    paddingHorizontal: scale(14),
    borderRadius: scale(10),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EDEEF6',
  },
  tabActive: { backgroundColor: '#15163F', borderColor: '#15163F' },
  tabText: {
    fontSize: fontScale(12),
    fontFamily: 'Inter-Bold',
    fontWeight: '700',
    color: '#6E7391',
  },
  tabTextActive: { color: '#FFFFFF' },

  searchWrap: {
    marginHorizontal: scale(16),
    marginBottom: scale(12),
    height: scale(44),
    borderRadius: scale(12),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EDEEF6',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scale(12),
    gap: scale(8),
  },
  search: {
    flex: 1,
    minWidth: 0,
    // 16 so iOS does not zoom on focus.
    fontSize: 16,
    color: '#15163F',
    paddingVertical: 0,
  },

  loading: { marginTop: scale(40) },
  // NAV_CLEARANCE keeps the last card clear of the floating nav pill, which is
  // absolutely positioned and would otherwise cover it.
  content: { paddingHorizontal: scale(16), paddingBottom: scale(30) + NAV_CLEARANCE },

  card: {
    marginBottom: scale(10),
    padding: scale(13),
    borderRadius: scale(14),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EDEEF6',
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: scale(11) },
  badge: {
    width: scale(36),
    height: scale(36),
    borderRadius: scale(10),
    backgroundColor: '#EEEFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: fontScale(15),
    fontFamily: 'Inter-ExtraBold',
    fontWeight: '800',
    color: '#4C5BF3',
  },
  cardCopy: { flex: 1, minWidth: 0 },
  cardTitle: {
    fontSize: fontScale(14),
    fontFamily: 'ReadexPro-SemiBold',
    fontWeight: '800',
    color: '#15163F',
  },
  cardMeta: { marginTop: scale(3), fontSize: fontScale(11), color: '#777B96' },
  chip: { flexShrink: 0, paddingHorizontal: scale(9), paddingVertical: scale(5), borderRadius: scale(8) },
  chipText: { fontSize: fontScale(10), fontFamily: 'Inter-ExtraBold', fontWeight: '800' },

  trackRow: {
    marginTop: scale(11),
    paddingTop: scale(11),
    borderTopWidth: 1,
    borderTopColor: '#F1F2F8',
    flexDirection: 'row',
    alignItems: 'center',
    gap: scale(8),
  },
  trackText: {
    flex: 1,
    minWidth: 0,
    fontSize: fontScale(12),
    fontFamily: 'Inter-SemiBold',
    fontWeight: '600',
    color: '#5C6180',
  },

  actionText: {
    fontSize: fontScale(12),
    fontFamily: 'Inter-ExtraBold',
    fontWeight: '800',
    color: '#4C5BF3',
  },
  mockText: { marginTop: scale(8), fontSize: fontScale(11), color: '#B4741B' },
  errorBox: {
    marginBottom: scale(12),
    padding: scale(12),
    borderRadius: scale(12),
    backgroundColor: '#FEF3C7',
    gap: scale(8),
  },
  errorText: { fontSize: fontScale(12), color: '#92400E' },
  retryBtn: {
    alignSelf: 'flex-start',
    minHeight: scale(44),
    paddingHorizontal: scale(18),
    borderRadius: scale(10),
    backgroundColor: '#15163F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    fontSize: fontScale(13),
    fontFamily: 'Inter-ExtraBold',
    fontWeight: '800',
    color: '#FFFFFF',
  },

  empty: { marginTop: scale(40), padding: scale(22), alignItems: 'center', gap: scale(4) },
  emptyTitle: {
    marginTop: scale(8),
    fontSize: fontScale(14),
    fontFamily: 'ReadexPro-SemiBold',
    fontWeight: '800',
    color: '#25274C',
  },
  emptyText: { fontSize: fontScale(12), color: '#858AA3', textAlign: 'center' },
});

export default BrandShipments;
