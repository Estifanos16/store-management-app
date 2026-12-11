import { SymbolView } from 'expo-symbols';
import { Tabs, useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';

import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { useClientOnlyValue } from '@/components/useClientOnlyValue';

export default function AdminTabsLayout() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const router = useRouter();

  // Shared top navigation for the SUPERADMIN area: global search,
  // notifications, settings and the admin profile avatar.
  const TopBarActions = () => (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: 8 }}>
      <Pressable
        onPress={() => router.push('/admin/search')}
        style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, padding: 8 })}
        accessibilityLabel="Global search"
      >
        <SymbolView
          name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
          tintColor={colors.text}
          size={22}
        />
      </Pressable>
      <Pressable
        onPress={() => router.push('/admin/notifications')}
        style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, padding: 8 })}
        accessibilityLabel="Notifications"
      >
        <SymbolView
          name={{ ios: 'bell', android: 'notifications', web: 'notifications' }}
          tintColor={colors.text}
          size={22}
        />
      </Pressable>
      <Pressable
        onPress={() => router.push('/admin/settings')}
        style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, padding: 8 })}
        accessibilityLabel="Settings"
      >
        <SymbolView
          name={{ ios: 'gearshape', android: 'settings', web: 'settings' }}
          tintColor={colors.text}
          size={22}
        />
      </Pressable>
      <Pressable
        onPress={() => router.push('/admin/account')}
        style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, padding: 8 })}
        accessibilityLabel="Profile"
      >
        <SymbolView
          name={{ ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' }}
          tintColor={colors.primary}
          size={24}
        />
      </Pressable>
    </View>
  );

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: Colors[colorScheme].primary,
        headerShown: useClientOnlyValue(false, true),
        // Screens render their own content headers; the navigator header
        // only carries the shared top-bar actions.
        headerTitle: () => null,
        headerRight: () => <TopBarActions />,
      }}>
      <Tabs.Screen
        name="overview"
        options={{
          title: 'Overview',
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
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{ ios: 'list.bullet.clipboard', android: 'assignment', web: 'assignment' }}
              tintColor={color}
              size={28}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: 'More',
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{ ios: 'ellipsis.circle', android: 'more_horiz', web: 'more_horiz' }}
              tintColor={color}
              size={28}
            />
          ),
        }}
      />
    </Tabs>
  );
}
