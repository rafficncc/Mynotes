import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { priceRises } from '../logic/coach';
import { currentCycleKey, shiftMonthKey } from '../logic/dates';
import { monthlyReportHtml } from '../logic/reports';
import type { AppData } from '../logic/types';

/** Builds last cycle's monthly money report as a PDF and opens the share sheet (print dialog on web). */
export async function shareMonthlyReport(data: AppData, money: (n: number) => string, on = new Date()) {
  const sd = data.settings.cycleStartDay ?? 1;
  const key = shiftMonthKey(currentCycleKey(on, sd), -1);
  const html = monthlyReportHtml(data, key, sd, money, { rises: priceRises(data.transactions, on) });
  if (Platform.OS === 'web') return Print.printAsync({ html });
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Share monthly money report', UTI: 'com.adobe.pdf' });
}
