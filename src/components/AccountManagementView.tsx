import React, { useMemo } from 'react';
import { BankAccount, CreditCard } from '../types';
import { getDaysUntilNextPayment } from '../utils/paymentUtils';
import { getBrandColorConfig, getAccessibleColorHex } from '../utils/colors';
import { formatYen } from '../utils/moneyForwardParser';
import { Plus, ChevronRight } from 'lucide-react';

interface AccountManagementViewProps {
  accounts: BankAccount[];
  cards: CreditCard[];
  isDark?: boolean;
  showAmounts?: boolean;
  onOpenAddAccount: () => void;
  onEditAccount: (account: BankAccount) => void;
  onDeleteAccount: (accountId: string) => void;
}

export const AccountManagementView: React.FC<AccountManagementViewProps> = ({
  accounts,
  cards,
  isDark = false,
  showAmounts = false,
  onOpenAddAccount,
  onEditAccount,
}) => {
  // 口座ごとに紐づくカードと、その口座の直近引き落とし予定を計算
  const accountsWithDetails = useMemo(() => {
    return accounts.map((account) => {
      const linkedCards = cards.filter((c) => c.bankAccountId === account.id);

      // 紐づくカードの中で直近の支払予定を算出
      let nearestPayment: {
        cardName: string;
        daysLeft: number;
        nextDateFormatted: string;
        isToday: boolean;
        isTomorrow: boolean;
      } | null = null;

      if (linkedCards.length > 0) {
        const schedules = linkedCards.map((c) => {
          const info = getDaysUntilNextPayment(c, new Date());
          return { cardName: c.name, ...info };
        });

        schedules.sort((a, b) => a.daysLeft - b.daysLeft);
        const top = schedules[0];
        nearestPayment = {
          cardName: top.cardName,
          daysLeft: top.daysLeft,
          nextDateFormatted: top.nextDateFormatted,
          isToday: top.isToday,
          isTomorrow: top.isTomorrow,
        };
      }

      const confirmedTotal = linkedCards.reduce((sum, c) => {
        if (c.nextPaymentAmount !== undefined && c.paymentAmountStatus !== 'unconfirmed') {
          return sum + c.nextPaymentAmount;
        }
        return sum;
      }, 0);
      const hasConfirmed = linkedCards.some(
        (c) => c.nextPaymentAmount !== undefined && c.paymentAmountStatus !== 'unconfirmed'
      );
      const shortfall =
        account.balance !== undefined && hasConfirmed && account.balance < confirmedTotal
          ? confirmedTotal - account.balance
          : 0;

      return {
        account,
        linkedCards,
        nearestPayment,
        confirmedTotal,
        hasConfirmed,
        shortfall,
      };
    });
  }, [accounts, cards]);

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* DADS セクション見出し（左 4px ソリッドバー + 追加ボタン維持） */}
      <div className="flex items-center justify-between gap-2 pb-0.5">
        <div className="dads-section-header">
          <div className="flex items-center gap-2">
            <h2 className="dads-section-title">引き落とし口座</h2>
            <span className="dads-counter-badge">全 {accounts.length} 口座</span>
          </div>
        </div>

        <button
          onClick={onOpenAddAccount}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] theme-bg-primary text-white text-xs sm:text-sm font-bold transition-all cursor-pointer shrink-0"
        >
          <Plus strokeWidth={2} className="h-4 w-4" />
          <span>口座を追加</span>
        </button>
      </div>

      {/* 口座0件のEmpty State */}
      {accounts.length === 0 ? (
        <div className="dads-card p-8 text-center space-y-3">
          <p className="text-sm sm:text-base text-[var(--dads-sumi-700)]">
            登録されている銀行口座はありません。
          </p>
          <button
            onClick={onOpenAddAccount}
            className="px-5 py-2.5 rounded-[8px] theme-bg-primary text-white text-sm font-bold cursor-pointer"
          >
            口座を登録する
          </button>
        </div>
      ) : (
        /* DADS フラットカードUI（外枠8px角丸、内側タグ・ボタン4px角丸） */
        <div className="space-y-2.5">
          {accountsWithDetails.map(({ account, linkedCards, nearestPayment, confirmedTotal, hasConfirmed, shortfall }) => {
            const accColor = getAccessibleColorHex(account.color, isDark);

            return (
              <div
                key={account.id}
                onClick={() => onEditAccount(account)}
                className="dads-card p-3.5 sm:p-4 hover:border-[var(--color-primary)] transition-colors flex flex-col gap-3 cursor-pointer group"
              >
                {/* カード上部：口座名・種別・残高・シェブロン */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    {/* 口座カラーバッジ */}
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0 mt-1"
                      style={{ backgroundColor: accColor }}
                    />
                    <div className="min-w-0 flex-1">
                      <span className="text-base sm:text-lg font-bold text-[var(--dads-sumi-900)] group-hover:text-[var(--color-primary)] block truncate w-full tracking-tight leading-snug">
                        {account.name}
                      </span>
                      <div className="flex items-center gap-1.5 text-xs text-[var(--dads-sumi-700)] mt-0.5 flex-wrap">
                        <span>{account.accountType || '普通'}預金</span>
                        <span>·</span>
                        <span>{linkedCards.length}枚連携</span>
                        {account.branchName && (
                          <>
                            <span>·</span>
                            <span className="truncate">{account.branchName}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 右端：現在残高（表示ON時）＋シンプルな線シェブロン */}
                  <div className="flex items-center gap-2 shrink-0 mt-0.5">
                    {showAmounts && (
                      <div className="text-right">
                        <div className="text-sm sm:text-base font-mono font-bold text-[var(--dads-sumi-900)] leading-tight whitespace-nowrap">
                          {account.balance !== undefined ? formatYen(account.balance) : '残高未入力'}
                        </div>
                        {account.balance !== undefined && hasConfirmed && (
                          <div
                            className={`text-[11px] font-bold leading-tight mt-0.5 whitespace-nowrap ${
                              shortfall > 0 ? 'text-[var(--dads-danger)]' : 'text-[var(--dads-success)]'
                            }`}
                          >
                            {shortfall > 0 ? `${formatYen(shortfall)} 不足` : '残高OK'}
                          </div>
                        )}
                      </div>
                    )}
                    <ChevronRight
                      strokeWidth={1.75}
                      className="h-5 w-5 text-[var(--dads-sumi-500)] group-hover:text-[var(--color-primary)] transition-colors shrink-0"
                    />
                  </div>
                </div>

                {/* カード中央：紐づくクレジットカード一覧（枠線なしの軽量チップで統一） */}
                <div>
                  {linkedCards.length === 0 ? (
                    <span className="text-xs text-[var(--dads-sumi-500)]">カード未紐付け</span>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {linkedCards.map((c) => {
                        const brandCfg = getBrandColorConfig(c.brandColor, isDark);
                        return (
                          <span
                            key={c.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] bg-[var(--dads-gray-100)] text-xs sm:text-[13px] font-bold text-[var(--dads-sumi-900)]"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: brandCfg.hex }}
                            />
                            <span className="truncate max-w-[200px] sm:max-w-none">{c.name}</span>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* カード下部：確定予定合計（表示ON時）＆ 直近引き落とし予定情報 */}
                {showAmounts && hasConfirmed && (
                  <div className="pt-2 border-t border-[var(--dads-gray-200)] flex items-center justify-between text-xs">
                    <span className="text-[var(--dads-sumi-700)] font-bold">確定引き落とし計</span>
                    <span className="font-mono font-bold text-[var(--dads-sumi-900)]">
                      {formatYen(confirmedTotal)}
                    </span>
                  </div>
                )}

                {nearestPayment && (
                  <div className="pt-2.5 border-t border-[var(--dads-gray-200)] flex items-center justify-between gap-2 text-xs sm:text-sm">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span className="text-xs font-bold text-[var(--dads-sumi-700)] shrink-0">
                        次回:
                      </span>
                      <span className="font-bold text-[var(--dads-sumi-900)] truncate">
                        {nearestPayment.cardName}
                      </span>
                    </div>
                    <span className="font-mono font-bold text-[var(--dads-sumi-900)] flex items-center gap-1 shrink-0">
                      <span>{nearestPayment.nextDateFormatted}</span>
                      <span className="text-xs text-[var(--color-primary)] font-bold">
                        ({nearestPayment.isToday ? '本日' : nearestPayment.isTomorrow ? '明日' : `あと${nearestPayment.daysLeft}日`})
                      </span>
                    </span>
                  </div>
                )}

                {account.note && (
                  <p className="text-xs text-[var(--dads-sumi-700)] border-t border-[var(--dads-gray-200)] pt-2">
                    {account.note}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
