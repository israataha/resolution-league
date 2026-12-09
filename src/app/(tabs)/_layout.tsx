import { useDesktop } from '@/components/web/useDesktop';
import { Tabs } from 'expo-router';

import { useSession } from '@/auth/session';
import { Icon } from '@/components/icons/Icon';
import { Avatar } from '@/components/ui/Avatar';
import { brand, fonts, ink } from '@/theme/brand';

export default function TabLayout() {
  const { actor } = useSession();
  const desktop = useDesktop();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: brand.deepCoral,
        tabBarInactiveTintColor: ink.muted,
        tabBarLabelStyle: { fontFamily: fonts.bodyBold, fontSize: 12 },
        tabBarStyle: { display: desktop ? 'none' : 'flex', backgroundColor: brand.white, borderTopColor: brand.stone, borderTopWidth: 1.5 },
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
          // The signed-in person's Bluesky picture (or initial), ringed in coral when the tab is selected.
          tabBarIcon: ({ focused }) =>
            actor ? (
              <Avatar actor={actor} size={28} ring={focused ? brand.deepCoral : brand.stone} />
            ) : (
              <Icon name={focused ? 'profile-active' : 'profile-inactive'} size={28} />
            ),
        }}
      />
    </Tabs>
  );
}
