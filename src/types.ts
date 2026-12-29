export type PaymentDayType = 'day' | 'end_of_month';

export interface BankAccount {
  id: string;
  name: string;
  branchName?: string;
  accountType?: string; // e.g. "普通", "当座"
  color?: string; // e.g. badge color tag
  note?: string;
  balance?: number;
  balanceUpdatedAt?: string;
  mfName?: string;
}

export interface CreditCard {
  id: string;
  name: string;
  paymentDayType: PaymentDayType;
  paymentDayValue?: number; // 1 - 31
  bankAccountId: string;
  closingDay?: string; // e.g. "15日締め" or "前月末締め"
  brandColor?: string; // e.g., "blue", "emerald", "amber", "purple", "rose"
  memo?: string;
  adjustForBankHolidays?: boolean; // 金融機関休業日（土日祝日）の翌営業日補正（未指定時はtrue）
  nextPaymentAmount?: number;
  paymentAmountStatus?: 'confirmed' | 'unconfirmed';
  unbilledAmount?: number;
  amountUpdatedAt?: string;
  mfName?: string;
}

export interface MfBankEntry {
  name: string;
  balance: number;
  updatedAt?: string;
}

export interface MfCardEntry {
  name: string;
  confirmedAmount?: number;
  unbilledAmount?: number;
  paymentDateText?: string;
  updatedAt?: string;
}

export interface MfImportPayload {
  banks: MfBankEntry[];
  cards: MfCardEntry[];
  importedAt?: string;
}

export type ActiveTab = 'dashboard' | 'cards' | 'accounts' | 'calendar' | 'settings';

export type ThemeAccentColor = 'blue' | 'orange' | 'green' | 'purple' | 'red' | 'slate';

export interface ThemeColorConfig {
  id: ThemeAccentColor;
  label: string;
  primaryHex: string;
  hoverHex: string;
  lightBgHex: string;
}
