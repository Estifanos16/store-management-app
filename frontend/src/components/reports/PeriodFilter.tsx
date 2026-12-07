import React from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { PERIOD_LABELS, ReportPeriod } from '@/src/utils/reportDates';

const PERIODS: ReportPeriod[] = ['today', 'week', 'month', 'year', 'all', 'custom'];

interface PeriodFilterProps {
  period: ReportPeriod;
  onPeriodChange: (p: ReportPeriod) => void;
  customFrom: string;
  customTo: string;
  onCustomFromChange: (v: string) => void;
  onCustomToChange: (v: string) => void;
}

export function PeriodFilter({
  period,
  onPeriodChange,
  customFrom,
  customTo,
  onCustomFromChange,
  onCustomToChange,
}: PeriodFilterProps) {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  const chip = (p: ReportPeriod) => {
    const active = period === p;
    return (
      <TouchableOpacity
        key={p}
        onPress={() => onPeriodChange(p)}
        style={[
          styles.chip,
          {
            borderColor: active ? colors.primary : colors.border,
            backgroundColor: active ? colors.primary + '14' : colors.card,
          },
        ]}>
        <Text style={[styles.chipText, { color: active ? colors.primary : colors.textSecondary }]}>
          {PERIOD_LABELS[p]}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <View>
      <View style={styles.chipRow}>{PERIODS.filter((p) => p !== 'custom').map(chip)}</View>
      <View style={styles.chipRow}>
        {chip('custom')}
        {period === 'custom' && (
          <>
            <TextInput
              value={customFrom}
              onChangeText={onCustomFromChange}
              placeholder="From YYYY-MM-DD"
              placeholderTextColor={colors.textSecondary}
              style={[styles.dateInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.card }]}
            />
            <TextInput
              value={customTo}
              onChangeText={onCustomToChange}
              placeholder="To YYYY-MM-DD"
              placeholderTextColor={colors.textSecondary}
              style={[styles.dateInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.card }]}
            />
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  dateInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 13,
    minWidth: 130,
  },
});
