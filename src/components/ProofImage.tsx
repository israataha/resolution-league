import { useQuery } from '@tanstack/react-query';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { isMockUrl, MOCK_ORIGIN, send } from '@/api/transport';
import { brand } from '@/theme/brand';

/** A check-in's proof photo. Sample photos from the in-app mock are SVGs served by the mock itself. */
export function ProofImage({ uri, size, style }: { uri: string; size: number; style?: StyleProp<ViewStyle> }) {
  const frame = [{ width: size, height: size, borderRadius: 12, overflow: 'hidden' as const, backgroundColor: brand.stone }, style];
  const mock = isMockUrl(uri);
  const svg = useQuery({
    queryKey: ['mock-image', uri],
    queryFn: () => send(uri.slice(MOCK_ORIGIN.length), { method: 'GET' }).then((r) => r.text()),
    enabled: mock,
    staleTime: Infinity,
  });
  if (mock) {
    return (
      <View style={frame} accessibilityRole="image" accessibilityLabel="Proof photo">
        {svg.data ? <SvgXml xml={svg.data} width={size} height={size} preserveAspectRatio="xMidYMid slice" /> : null}
      </View>
    );
  }
  return (
    <View style={frame}>
      <Image source={{ uri }} style={{ width: size, height: size }} accessibilityLabel="Proof photo" />
    </View>
  );
}
