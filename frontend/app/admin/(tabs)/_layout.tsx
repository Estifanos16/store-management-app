import { SymbolView } from 'expo-symbols';
import { Tabs, useRouter } from 'expo-router';
import { Pressable } from 'react-native';

import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { useClientOnlyValue } from '@/components/useClientOnlyValue';

export default function AdminTabsLayout() {
  const colorScheme = useColorScheme();
  const router = useRouter();

  // Matches the owner/seller dashboards: a gear icon in the top-right header
  // opens the account screen, which lives outside the tab navigator.
  const HeaderGearButton = () => (
    <Pressable
      onPress={() => router.push('/admin/account')}
      style={({ pressed }) => ({
        opacity: pressed ? 0.5 : 1,
        marginRight: 15,
      })}
    >
      <SymbolView
        name={{ ios: 'gearshape', android: 'settings', web: 'settings' }}
        tintColor={Colors[colorScheme].text}
        size={24}
      />
    </Pressable>
  );

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: Colors[colorScheme].primary,
        headerShown: useClientOnlyValue(false, true),
      }}>
      <Tabs.Screen
        name="overview"
        options={{
          title: 'Overview',
          headerRight: () => <HeaderGearButton />,
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{ ios: 'chart.bar', android: 'bar_chart', web: 'bar_chart' }}
              tintColor={color}
              size={28}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="shops"
        options={{
          title: 'Shops',
          headerRight: () => <HeaderGearButton />,
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{ ios: 'building.2', android: 'business', web: 'business' }}
              tintColor={color}
              size={28}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="users"
        options={{
          title: 'Users',
          headerRight: () => <HeaderGearButton />,
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{ ios: 'person.2', android: 'group', web: 'group' }}
              tintColor={color}
              size={28}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="audit"
        options={{
          title: 'Audit',
          headerRight: () => <HeaderGearButton />,
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{ ios: 'list.bullet.clipboard', android: 'assignment', web: 'assignment' }}
              tintColor={color}
              size={28}
            />
          ),
        }}
      />
    </Tabs>
  );
}
