import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useAuth } from '../src/contexts/AuthContext';
import Colors from '../constants/Colors';
import { useColorScheme } from '../components/useColorScheme';
import { Card, Button } from '../src/components/common';

export default function SuspendedScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    router.replace('/login');
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Card style={styles.card}>
          <SymbolView
            name={{ ios: 'lock.fill', android: 'lock', web: 'lock' }}
            tintColor={colors.error}
            size={64}
          />
          <Text style={[styles.title, { color: colors.text }]}>
            Account Unavailable
          </Text>
          <Text style={[styles.message, { color: colors.textSecondary }]}>
            Your account has been suspended or archived by the administrator.
            You cannot access any shops or features until it is reactivated.
          </Text>
          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            If you believe this is a mistake, please contact your administrator.
          </Text>
          <View style={styles.buttonWrap}>
            <Button
              title="Log Out"
              onPress={handleLogout}
              variant="primary"
            />
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    padding: 32,
    alignItems: 'center',
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    marginTop: 20,
    marginBottom: 12,
  },
  message: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
  },
  hint: {
    fontSize: 13,
    textAlign: 'center',
    marginTop: 16,
    lineHeight: 18,
  },
  buttonWrap: {
    marginTop: 28,
    alignSelf: 'stretch',
  },
});
