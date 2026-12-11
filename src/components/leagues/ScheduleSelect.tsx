import { useState, type CSSProperties } from 'react';
import { FlatList, Modal, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Button, inputStyle } from '@/components/ui/primitives';
import { Body, Heading } from '@/components/ui/Text';
import { brand, radius } from '@/theme/brand';

type Props = {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
  searchable?: boolean;
};

const { paddingHorizontal, ...appearance } = inputStyle;
const webStyle: CSSProperties = {
  ...appearance,
  boxSizing: 'border-box',
  paddingInline: paddingHorizontal,
  borderStyle: 'solid',
  width: '100%',
};

export function ScheduleSelect({ label, value, options, onChange, searchable }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  if (Platform.OS === 'web') {
    return <select aria-label={label} value={value} onChange={event => onChange(event.currentTarget.value)} style={webStyle}>
      {options.map(option => <option key={option} value={option}>{option}</option>)}
    </select>;
  }
  const items = query ? options.filter(option => option.toLowerCase().includes(query.trim().toLowerCase())) : options;
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: value }}
      onPress={() => { setQuery(''); setOpen(true); }} style={styles.control}>
      <Body numberOfLines={1} style={styles.value}>{value}</Body>
      <Body muted>⌄</Body>
    </Pressable>
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
      <View style={styles.overlay}>
        <View style={styles.panel} accessibilityViewIsModal>
          <Heading size={20}>{label}</Heading>
          {searchable && <TextInput accessibilityLabel={`Search ${label.toLowerCase()}`} value={query} onChangeText={setQuery}
            placeholder="Search by city or region" autoCorrect={false} style={inputStyle} />}
          <FlatList data={items} keyExtractor={item => item} keyboardShouldPersistTaps="handled" style={styles.list}
            ListEmptyComponent={<Body muted>No matching time zones.</Body>}
            renderItem={({ item }) => <Pressable accessibilityRole="radio" accessibilityState={{ checked: item === value }}
              onPress={() => { onChange(item); setOpen(false); }} style={styles.option}>
              <Body weight={item === value ? 'bold' : 'regular'}>{item}</Body>
            </Pressable>} />
          <Button title="Cancel" variant="secondary" onPress={() => setOpen(false)} />
        </View>
      </View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  control: { ...inputStyle, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10 },
  value: { flex: 1 },
  overlay: { flex: 1, justifyContent: 'center', padding: 20, backgroundColor: '#0006' },
  panel: { alignSelf: 'center', width: '100%', maxWidth: 400, maxHeight: '85%', minHeight: 220, padding: 16, gap: 10, borderRadius: radius.card, backgroundColor: brand.white },
  list: { flexGrow: 0, flexShrink: 1 },
  option: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
});
