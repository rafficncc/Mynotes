import { PDFDocument } from '@cantoo/pdf-lib';
import { getRandomValues } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { buildDemoData } from '../logic/demo';
import { vaultHtml } from '../logic/vault';

/**
 * Turns the family file into a PDF that only opens with the family password, then opens the share sheet.
 * Returns false where locked PDFs can't be made (the browser preview).
 */
export async function shareLockedPdf(html: string, password: string, name = 'FamilyFin-Family-File.pdf'): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  // PDF encryption needs secure random bytes; Hermes has no Web Crypto, so lend it Expo's.
  const g = globalThis as { crypto?: { getRandomValues?: unknown } };
  if (typeof g.crypto?.getRandomValues !== 'function') g.crypto = { ...g.crypto, getRandomValues };
  const { uri } = await Print.printToFileAsync({ html });
  const printed = new File(uri);
  const locked = new File(Paths.cache, name);
  try {
    const doc = await PDFDocument.load(await printed.bytes());
    doc.encrypt({ userPassword: password, ownerPassword: password });
    if (locked.exists) locked.delete();
    locked.create();
    await locked.write(await doc.save());
  } finally {
    // The printed copy is NOT locked: never leave it on the phone, even when something fails.
    if (printed.exists) printed.delete();
  }
  // The locked copy stays until the next share replaces it: apps like Gmail may read the attachment after the share sheet closes.
  await Sharing.shareAsync(locked.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Share with my family' });
  return true;
}

/** An ordinary (unlocked) PDF with a friendly file name, e.g. the sample family file. The browser preview opens print. */
export async function sharePdf(html: string, name: string, title: string): Promise<void> {
  if (Platform.OS === 'web') return Print.printAsync({ html });
  const { uri } = await Print.printToFileAsync({ html });
  const printed = new File(uri);
  const out = new File(Paths.cache, name);
  if (out.exists) out.delete();
  out.create();
  await out.write(await printed.bytes());
  printed.delete();
  await Sharing.shareAsync(out.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title });
}

/** A sample family file from made-up details, so people can see what the Money Vault makes before they buy. */
export const shareSampleVault = (money: (n: number) => string) =>
  sharePdf(vaultHtml(buildDemoData(new Date()), money, 'Arun (sample)', new Date(), true), 'FamilyFin-Sample-Family-File.pdf', 'Sample family file').catch(() => undefined);
