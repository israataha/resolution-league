import { useDesktop } from '@/components/web/useDesktop';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiRequestError } from '@/api/client';
import { Icon, type IconName } from '@/components/icons/Icon';
import { brand } from '@/theme/brand';
import { Button, IconButton } from './primitives';
import { Body, Heading } from './Text';

type ScreenProps = {
  children: ReactNode;
  /** Shown above the scrolling content. */
  header?: ReactNode;
  /** Pinned below the scrolling content (e.g. a submit button). */
  footer?: ReactNode;
  /**
   * Pull to refresh. The spinner shows only while a pull's reload runs (return its promise),
   * not for background loads like switching a filter or reloading after a save.
   */
  onRefresh?: () => unknown;
  /** Stack screens hide the native header and start under the status bar. */
  padTop?: boolean;
};

/**
 * Widest a page column gets. On wide screens (an open iPhone Duo, iPad, landscape) the
 * column stays this wide and centred instead of stretching rows across the screen.
 */
export const CONTENT_MAX_WIDTH = 640;

/**
 * Some windows report no top safe area (an iPhone app on an iPhone Duo or iPad), which would put the
 * header against the window's rounded top edge. Keep at least this much room.
 */
const MIN_TOP_GAP = 16;

/** Cream page with a scrolling column, safe-area padding and pull to refresh. */
export function Screen({ children, header, footer, onRefresh, padTop = true }: ScreenProps) {
  const desktop = useDesktop();
  const insets = useSafeAreaInsets();
  const [pulling, setPulling] = useState(false);
  const pull = async () => {
    if (!onRefresh) return;
    setPulling(true);
    try {
      await onRefresh();
    } finally {
      setPulling(false);
    }
  };
  return (
    <View style={[styles.page, desktop ? { width: '100%', maxWidth: 1340, alignSelf: 'center', paddingHorizontal: 40, paddingTop: 32 } : { paddingTop: padTop ? Math.max(insets.top, MIN_TOP_GAP) : 0, paddingLeft: insets.left, paddingRight: insets.right }]}>
      {header}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, desktop && { maxWidth: '100%' }, !footer && { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
        // Keeps the focused field above the keyboard; drag down to dismiss and reach a pinned footer.
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive"
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={pulling} onRefresh={pull} tintColor={brand.deepCoral} />
          ) : undefined
        }>
        {children}
      </ScrollView>
      {footer ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
          <View style={[styles.column, desktop && { maxWidth: '100%' }]}>{footer}</View>
        </View>
      ) : null}
    </View>
  );
}

/** Back button, title and subtitle at the top of a pushed screen. */
export function ScreenHeader({
  title,
  subtitle,
  back = 'back',
  right,
  leading,
}: {
  title: string;
  subtitle?: string;
  back?: 'back' | 'close' | false;
  right?: ReactNode;
  /** Shown between the back button and the title (e.g. a league icon). */
  leading?: ReactNode;
}) {
  const desktop = useDesktop();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));
  return (
    <View style={[styles.header, desktop && { maxWidth: '100%' }]}>
      {back ? (
        <View style={styles.backWrap}>
          <BackButton icon={back} onPress={goBack} />
        </View>
      ) : null}
      {leading}
      <View style={{ flex: 1, gap: 2 }}>
        <Heading size={24} accessibilityRole="header" numberOfLines={2}>
          {title}
        </Heading>
        {subtitle ? (
          <Body size={13} weight="medium" muted numberOfLines={2}>
            {subtitle}
          </Body>
        ) : null}
      </View>
      {right}
    </View>
  );
}

function BackButton({ icon, onPress }: { icon: 'back' | 'close'; onPress: () => void }) {
  return <IconButton icon={icon} label={icon === 'back' ? 'Back' : 'Close'} onPress={onPress} />;
}

// ---------- states ----------

export function LoadingState() {
  return (
    <View style={styles.state}>
      <ActivityIndicator color={brand.deepCoral} size="large" />
    </View>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message =
    error instanceof ApiRequestError
      ? error.body.message
      : error instanceof Error
        ? error.message
        : 'Something went wrong.';
  return (
    <View style={styles.state}>
      <Heading size={20}>Couldn&apos;t load this</Heading>
      <Body muted style={styles.center}>
        {message}
      </Body>
      {onRetry ? <Button title="Try again" variant="secondary" onPress={onRetry} /> : null}
    </View>
  );
}

const illustrations = {
  mountain: require('../../../assets/illustrations/mountain-landscape.png'),
  friends: require('../../../assets/illustrations/cheering-friends.png'),
};

export function EmptyState({
  title,
  message,
  art = 'mountain',
  icon,
  action,
}: {
  title: string;
  message?: string;
  art?: keyof typeof illustrations | 'none';
  icon?: IconName;
  action?: ReactNode;
}) {
  return (
    <View style={styles.state}>
      {icon ? <Icon name={icon} size={56} /> : null}
      {art !== 'none' && !icon ? <Image source={illustrations[art]} style={styles.art} resizeMode="contain" /> : null}
      <Heading size={20} style={styles.center}>
        {title}
      </Heading>
      {message ? (
        <Body muted style={styles.center}>
          {message}
        </Body>
      ) : null}
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: brand.cream },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 8, gap: 12, width: '100%', maxWidth: CONTENT_MAX_WIDTH, alignSelf: 'center' },
  column: { width: '100%', maxWidth: CONTENT_MAX_WIDTH - 40, alignSelf: 'center' },
  footer: { paddingHorizontal: 20, paddingTop: 12, backgroundColor: brand.cream, borderTopWidth: 1.5, borderTopColor: brand.stone },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, width: '100%', maxWidth: CONTENT_MAX_WIDTH, alignSelf: 'center' },
  backWrap: { alignSelf: 'flex-start' },
  state: { alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 48, paddingHorizontal: 24 },
  center: { textAlign: 'center' },
  art: { width: 220, height: 140 },
});
