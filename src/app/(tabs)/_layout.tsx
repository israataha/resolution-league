import { Tabs } from 'expo-router';

import { Icon } from '@/components/icons/Icon';
import { brand, fonts } from '@/theme/brand';
import { useClientOnlyValue } from '@/components/useClientOnlyValue';

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: brand.deepCoral,
        tabBarInactiveTintColor: brand.ink,
        tabBarLabelStyle: { fontFamily: fonts.bodyMedium },
        tabBarStyle: { backgroundColor: brand.cream, borderTopColor: brand.stone },
        // Disable the static render of the header on web
        // to prevent a hydration error in React Navigation v6.
        headerShown: useClientOnlyValue(false, true),
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ focused }) => <Icon name={focused ? 'home-active' : 'home-inactive'} size={28} />,
        }}
      />
      <Tabs.Screen
        name="goals"
        options={{
          title: 'Goals',
          tabBarIcon: ({ focused }) => <Icon name={focused ? 'goals-active' : 'goals-inactive'} size={28} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ focused }) => <Icon name={focused ? 'profile-active' : 'profile-inactive'} size={28} />,
        }}
      />
    </Tabs>
  );
}
