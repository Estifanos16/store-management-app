import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { useAuth } from '@/src/contexts/AuthContext';

// Left side of the shared top bar: current shop name, tappable to open the
// existing shop-selection screen. Blocked shops stay listed there — this
// button never switches shops by itself.
export function ShopSelector() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { currentShop, shops } = useAuth();

  const canSwitch = shops.length > 1;

  return (
    <Pressable
      onPress={() => router.push('/shop-selection')}
      style={({ pressed }) => [styles.shopButton, { opacity: pressed ? 0.6 : 1 }]}
      hitSlop={8}
    >
      <SymbolView
        name={{ ios: 'storefront', android: 'store', web: 'store' }}
        tintColor={colors.primary}
        size={18}
      />
      <Text style={[styles.shopName, { color: colors.text }]} numberOfLines={1}>
        {currentShop?.name ?? 'Select shop'}
      </Text>
      {canSwitch && (
        <SymbolView
          name={{ ios: 'chevron.down', android: 'arrow_drop_down', web: 'arrow_drop_down' }}
          tintColor={colors.textSecondary}
          size={16}
        />
      )}
    </Pressable>
  );
}

// Right side of the shared top bar: owner-only Team shortcut plus the
// existing settings gear (/modal).
export function TopBarActions() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { isOwner } = useAuth();

  return (
    <View style={styles.actions}>
      {isOwner && (
        <Pressable
          onPress={() => router.push('/team')}
          style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, marginRight: 16 })}
          hitSlop={8}
          accessibilityLabel="Team"
        >
          <SymbolView
            name={{ ios: 'person.2', android: 'group', web: 'group' }}
            tintColor={colors.text}
            size={22}
          />
        </Pressable>
      )}
      <Pressable
        onPress={() => router.push('/modal')}
        style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, marginRight: 8 })}
        hitSlop={8}
        accessibilityLabel="Settings"
      >
        <SymbolView
          name={{ ios: 'gearshape', android: 'settings', web: 'settings' }}
          tintColor={colors.text}
          size={22}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  shopButton: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: 200,
    marginLeft: 8,
  },
  shopName: {
    fontSize: 15,
    fontWeight: '600',
    marginHorizontal: 4,
    flexShrink: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 8,
  },
});
