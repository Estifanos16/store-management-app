import { useEffect } from 'react';
import { SymbolView } from 'expo-symbols';
import { Tabs, useRouter } from 'expo-router';

import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { useClientOnlyValue } from '@/components/useClientOnlyValue';
import { useAuth } from '@/src/contexts/AuthContext';
import { ShopSelector, TopBarActions } from '@/src/components/navigation/TopNavBar';

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const { isOwner, isSuperAdmin } = useAuth();
  const router = useRouter();

  // SUPERADMIN has no shop memberships; shop screens are unreachable for
  // them even via direct navigation.
  useEffect(() => {
    if (isSuperAdmin) {
      router.replace('/shop-selection');
    }
  }, [isSuperAdmin, router]);

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: Colors[colorScheme].primary,
        // Disable the static render of the header on web
        // to prevent a hydration error in React Navigation v6.
        headerShown: useClientOnlyValue(false, true),
        // Shared top navigation bar for every role: shop selector on the
        // left, Team shortcut (owner) + settings gear on the right. Screen
        // titles are hidden — each screen renders its own content header.
        headerLeft: () => <ShopSelector />,
        headerRight: () => <TopBarActions />,
        headerTitle: () => null,
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{
                ios: 'house',
                android: 'home',
                web: 'home',
              }}
              tintColor={color}
              size={26}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="products"
        options={{
          title: 'Inventory',
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{
                ios: 'cube',
                android: 'inventory',
                web: 'inventory',
              }}
              tintColor={color}
              size={28}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="two"
        options={{
          title: 'Sales',
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{
                ios: 'dollarsign.circle',
                android: 'attach_money',
                web: 'attach_money',
              }}
              tintColor={color}
              size={28}
            />
          ),
        }}
      />
      {/* Owner-only tabs stay registered but are hidden from the tab bar for
          sellers via href: null (conditional Tabs.Screen children trigger
          "Layout children must be of type Screen" warnings). The screens
          themselves still enforce owner checks. */}
      <Tabs.Screen
        name="reports"
        options={{
          title: 'Reports',
          href: isOwner ? undefined : null,
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{
                ios: 'chart.line.uptrend.xyaxis',
                android: 'assessment',
                web: 'assessment',
              }}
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
              name={{
                ios: 'ellipsis.circle',
                android: 'more_horiz',
                web: 'more_horiz',
              }}
              tintColor={color}
              size={28}
            />
          ),
        }}
      />
      {/* Secondary tab screens stay registered but hidden from the tab bar
          (href: null) and are reached through the More menu — e.g.
          /print-test and /settings. Root-level screens like /sales, /items,
          /expenses, /returns live outside the tab group. */}
      <Tabs.Screen
        name="print-test"
        options={{
          title: 'Print Labels',
          href: null,
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{
                ios: 'printer',
                android: 'print',
                web: 'print',
              }}
              tintColor={color}
              size={28}
            />
          ),
        }}
      />
      {/* Settings lives behind the header gear button (/modal); the tab
          screen is a placeholder kept reachable but hidden from the tab bar. */}
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          href: null,
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{
                ios: 'gearshape',
                android: 'settings',
                web: 'settings',
              }}
              tintColor={color}
              size={28}
            />
          ),
        }}
      />
    </Tabs>
  );
}
