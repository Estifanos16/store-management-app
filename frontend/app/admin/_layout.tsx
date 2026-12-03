import { useEffect } from 'react';
import { Stack, useRouter } from 'expo-router';

import { useAuth } from '@/src/contexts/AuthContext';

export default function AdminLayout() {
  const { isSuperAdmin, isLoading } = useAuth();
  const router = useRouter();

  // Platform admin routes are SUPERADMIN-only; anyone else is sent back to
  // the shop-selection flow.
  useEffect(() => {
    if (!isLoading && !isSuperAdmin) {
      router.replace('/shop-selection');
    }
  }, [isLoading, isSuperAdmin, router]);

  return <Stack screenOptions={{ headerShown: false }} />;
}
