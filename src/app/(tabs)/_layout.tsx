import { Tabs } from 'expo-router';

import { Icon } from '@/components/icons/Icon';
import { brand, fonts, ink } from '@/theme/brand';

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: brand.deepCoral,
        tabBarInactiveTintColor: ink.muted,
        tabBarLabelStyle: { fontFamily: fonts.bodyBold, fontSize: 12 },
        tabBarStyle: { backgroundColor: brand.white, borderTopColor: brand.stone, borderTopWidth: 1.5 },
        sceneStyle: { backgroundColor: brand.cream },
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
