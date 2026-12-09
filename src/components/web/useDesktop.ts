import { Platform, useWindowDimensions } from 'react-native';

export function useDesktop() {
  return useWindowDimensions().width >= 900 && Platform.OS === 'web';
}
