import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Copy,
  Check,
  ExternalLink,
  ClipboardPaste,
  RefreshCw,
  Landmark,
  CreditCard as CardIcon,
  ShieldCheck,
} from 'lucide-react';
import { BankAccount, CreditCard, MfImportPayload } from '../types';
import {
  buildMoneyForwardBookmarklet,
  findBestAccountMatch,
  findBestCardMatch,
  formatYen,
  parseMoneyForwardText,
} from '../utils/moneyForwardParser';

export interface AmountBatchUpdates {
  accounts: Array<{
    id: string;
    balance?: number;
    balanceUpdatedAt?: string;
    mfName?: string;
  }>;
  cards: Array<{
    id: string;
    nextPaymentAmount?: number;
    paymentAmountStatus?: 'confirmed' | 'unconfirmed';
    unbilledAmount?: number;
    amountUpdatedAt?: string;
    mfName?: string;
  }>;
}

interface MoneyForwardSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: BankAccount[];
  cards: CreditCard[];
  initialPayload?: MfImportPayload | null;
  onApplyUpdates: (updates: AmountBatchUpdates) => void;
}

interface PreviewBankRow {
  mfName: string;
  targetAccountId: string;
  balanceInput: string;
  updatedAt?: string;
}

interface PreviewCardRow {
  mfName: string;
  targetCardId: string;
  amountInput: string;
  isUnconfirmed: boolean;
  unbilledAmount?: number;
  paymentDateText?: string;
  updatedAt?: string;
}

type ModalTab = 'preview' | 'manual' | 'setup';

export const MoneyForwardSyncModal: React.FC<MoneyForwardSyncModalProps> = ({
  isOpen,
  onClose,
  accounts,
  cards,
  initialPayload,
  onApplyUpdates,
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>('setup');
  const [pasteText, setPasteText] = useState('');
  const [parseError, setParseError] = useState('');
  const [copied, setCopied] = useState(false);
  const [useUnbilledAsEstimate, setUseUnbilledAsEstimate] = useState(false);

  const [previewBanks, setPreviewBanks] = useState<PreviewBankRow[]>([]);
  const [previewCards, setPreviewCards] = useState<PreviewCardRow[]>([]);

  const [manualBalances, setManualBalances] = useState<Record<string, string>>({});
  const [manualCardAmounts, setManualCardAmounts] = useState<Record<string, string>>({});
  const [manualCardConfirmed, setManualCardConfirmed] = useState<Record<string, boolean>>({});

  const appUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}${window.location.pathname}`;
  }, []);

  const bookmarkletCode = useMemo(() => {
    return buildMoneyForwardBookmarklet(appUrl || 'https://you2521.github.io/card-payment-manager/');
  }, [appUrl]);

  const loadPayloadToPreview = (payload: MfImportPayload) => {
    setPreviewBanks(
      payload.banks.map((b) => ({
        mfName: b.name,
        targetAccountId: findBestAccountMatch(b.name, accounts),
        balanceInput: String(b.balance),
        updatedAt: b.updatedAt,
      }))
    );
    setPreviewCards(
      payload.cards.map((c) => ({
        mfName: c.name,
        targetCardId: findBestCardMatch(c.name, cards),
        amountInput: c.confirmedAmount !== undefined ? String(c.confirmedAmount) : '',
        isUnconfirmed: c.confirmedAmount === undefined,
        unbilledAmount: c.unbilledAmount,
        paymentDateText: c.paymentDateText,
        updatedAt: c.updatedAt,
      }))
    );
    setUseUnbilledAsEstimate(false);
    setParseError('');
    setActiveTab('preview');
  };

  useEffect(() => {
    if (!isOpen) return;

    const initBalances: Record<string, string> = {};
    accounts.forEach((a) => {
      initBalances[a.id] = a.balance !== undefined ? String(a.balance) : '';
    });
    setManualBalances(initBalances);

    const initCardAmounts: Record<string, string> = {};
    const initCardConfirmed: Record<string, boolean> = {};
    cards.forEach((c) => {
      initCardAmounts[c.id] = c.nextPaymentAmount !== undefined ? String(c.nextPaymentAmount) : '';
      initCardConfirmed[c.id] = c.paymentAmountStatus !== 'unconfirmed';
    });
    setManualCardAmounts(initCardAmounts);
    setManualCardConfirmed(initCardConfirmed);
    setCopied(false);
    setParseError('');
    setPasteText('');

    if (initialPayload && (initialPayload.banks.length > 0 || initialPayload.cards.length > 0)) {
      loadPayloadToPreview(initialPayload);
    } else {
      setPreviewBanks([]);
      setPreviewCards([]);
      setActiveTab('setup');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialPayload]);

  if (!isOpen) return null;

  const handleCopyBookmarklet = async () => {
    try {
      await navigator.clipboard.writeText(bookmarkletCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = bookmarkletCode;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleParsePastedText = () => {
    if (!pasteText.trim()) {
      setParseError('マネーフォワード画面のコピー内容を貼り付けてください。');
      return;
    }
    const parsed = parseMoneyForwardText(pasteText);
    if (parsed.banks.length === 0 && parsed.cards.length === 0) {
      setParseError(
        '銀行・カード情報が見つかりませんでした。「銀行」や「カード」の見出しから「取得日時(...)」を含む範囲をコピーしてください。'
      );
      return;
    }
    loadPayloadToPreview(parsed);
  };

  const handleApplyPreview = () => {
    const accountUpdates: AmountBatchUpdates['accounts'] = [];
    const cardUpdates: AmountBatchUpdates['cards'] = [];

    previewBanks.forEach((row) => {
      if (!row.targetAccountId) return;
      const trimmed = row.balanceInput.replace(/[,¥￥円\s]/g, '');
      const balanceNum = trimmed === '' ? undefined : Number.parseInt(trimmed, 10);
      if (trimmed !== '' && !Number.isFinite(balanceNum)) return;
      accountUpdates.push({
        id: row.targetAccountId,
        balance: balanceNum,
        balanceUpdatedAt: row.updatedAt,
        mfName: row.mfName,
      });
    });

    previewCards.forEach((row) => {
      if (!row.targetCardId) return;
      const trimmed = row.amountInput.replace(/[,¥￥円\s]/g, '');
      const manualConfirmedNum = trimmed === '' ? undefined : Number.parseInt(trimmed, 10);
      const hasValidConfirmed = trimmed !== '' && Number.isFinite(manualConfirmedNum);

      if (hasValidConfirmed) {
        cardUpdates.push({
          id: row.targetCardId,
          nextPaymentAmount: Math.abs(manualConfirmedNum!),
          paymentAmountStatus: 'confirmed',
          unbilledAmount: row.unbilledAmount,
          amountUpdatedAt: row.updatedAt,
          mfName: row.mfName,
        });
      } else if (useUnbilledAsEstimate && row.unbilledAmount !== undefined) {
        cardUpdates.push({
          id: row.targetCardId,
          nextPaymentAmount: row.unbilledAmount,
          paymentAmountStatus: 'unconfirmed',
          unbilledAmount: row.unbilledAmount,
          amountUpdatedAt: row.updatedAt,
          mfName: row.mfName,
        });
      } else {
        cardUpdates.push({
          id: row.targetCardId,
          nextPaymentAmount: undefined,
          paymentAmountStatus: 'unconfirmed',
          unbilledAmount: row.unbilledAmount,
          amountUpdatedAt: row.updatedAt,
          mfName: row.mfName,
        });
      }
    });

    onApplyUpdates({ accounts: accountUpdates, cards: cardUpdates });
    onClose();
  };

  const handleApplyManual = () => {
    const nowLabel = `${new Date().getMonth() + 1}/${new Date().getDate()} ${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`;
    const accountUpdates: AmountBatchUpdates['accounts'] = accounts.map((acc) => {
      const trimmed = (manualBalances[acc.id] ?? '').replace(/[,¥￥円\s]/g, '');
      const num = trimmed === '' ? undefined : Number.parseInt(trimmed, 10);
      return {
        id: acc.id,
        balance: trimmed !== '' && Number.isFinite(num) ? num : undefined,
        balanceUpdatedAt: trimmed !== '' ? (acc.balance === num ? acc.balanceUpdatedAt : nowLabel) : undefined,
      };
    });

    const cardUpdates: AmountBatchUpdates['cards'] = cards.map((card) => {
      const trimmed = (manualCardAmounts[card.id] ?? '').replace(/[,¥￥円\s]/g, '');
      const num = trimmed === '' ? undefined : Number.parseInt(trimmed, 10);
      const isConfirmed = manualCardConfirmed[card.id] !== false;
      return {
        id: card.id,
        nextPaymentAmount: trimmed !== '' && Number.isFinite(num) ? Math.abs(num!) : undefined,
        paymentAmountStatus: trimmed !== '' ? (isConfirmed ? 'confirmed' : 'unconfirmed') : undefined,
        amountUpdatedAt: trimmed !== '' ? (card.nextPaymentAmount === num ? card.amountUpdatedAt : nowLabel) : undefined,
      };
    });

    onApplyUpdates({ accounts: accountUpdates, cards: cardUpdates });
    onClose();
  };

  const hasPreviewData = previewBanks.length > 0 || previewCards.length > 0;
  const matchedCount =
    previewBanks.filter((b) => b.targetAccountId).length +
    previewCards.filter((c) => c.targetCardId).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 animate-fadeIn">
      <div className="relative w-full max-w-xl rounded-[8px] border border-[var(--dads-gray-300)] bg-[var(--dads-white)] overflow-hidden text-[var(--dads-sumi-900)] animate-scaleIn flex flex-col max-h-[90vh]">
        {/* ヘッダー */}
        <div className="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-3.5 border-b border-[var(--dads-gray-200)] bg-[var(--dads-white)] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <RefreshCw strokeWidth={1.75} className="h-5 w-5 text-[var(--color-primary)] shrink-0" />
            <h2 className="text-base sm:text-lg font-bold truncate">残高・支払い額の更新</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-[4px] text-[var(--dads-sumi-500)] hover:bg-[var(--dads-gray-100)] hover:text-[var(--dads-sumi-900)] transition-colors cursor-pointer shrink-0"
            title="閉じる"
          >
            <X strokeWidth={2} className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* タブ */}
        <div className="grid grid-cols-3 border-b border-[var(--dads-gray-200)] bg-[var(--dads-gray-100)] shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('setup')}
            className={`py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'setup'
                ? 'border-[var(--color-primary)] text-[var(--color-primary)] bg-[var(--dads-white)]'
                : 'border-transparent text-[var(--dads-sumi-700)]'
            }`}
          >
            MF連携
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('manual')}
            className={`py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'manual'
                ? 'border-[var(--color-primary)] text-[var(--color-primary)] bg-[var(--dads-white)]'
                : 'border-transparent text-[var(--dads-sumi-700)]'
            }`}
          >
            一括手入力
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            disabled={!hasPreviewData}
            className={`py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              activeTab === 'preview'
                ? 'border-[var(--color-primary)] text-[var(--color-primary)] bg-[var(--dads-white)]'
                : 'border-transparent text-[var(--dads-sumi-700)]'
            }`}
          >
            確認{hasPreviewData ? ` (${previewBanks.length + previewCards.length})` : ''}
          </button>
        </div>

        {/* 本文 */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
          {parseError && (
            <div className="p-3 rounded-[4px] bg-[var(--dads-danger-bg)] border border-[var(--dads-danger)] text-[var(--dads-danger)] text-xs font-bold">
              {parseError}
            </div>
          )}

          {/* ---------- タブ1: MF連携 ---------- */}
          {activeTab === 'setup' && (
            <div className="space-y-4">
              {/* 1タップ転送（ブックマークレット） */}
              <div className="space-y-2.5">
                <div className="dads-section-header">
                  <h3 className="text-sm sm:text-base font-bold text-[var(--dads-sumi-900)]">
                    1タップ転送（おすすめ）
                  </h3>
                </div>
                <p className="text-xs text-[var(--dads-sumi-700)] leading-relaxed">
                  マネーフォワード Web版（for ドコモSMTBネット銀行など）で専用ブックマークをタップすると、口座残高・カード額がこのアプリへ一括転送されます。
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleCopyBookmarklet}
                    className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-[4px] theme-bg-primary text-white text-xs sm:text-sm font-bold cursor-pointer transition-colors"
                  >
                    {copied ? <Check strokeWidth={2.5} className="h-4 w-4" /> : <Copy strokeWidth={1.75} className="h-4 w-4" />}
                    <span>{copied ? 'コピーしました' : '転送コードをコピー'}</span>
                  </button>
                  <a
                    href="https://ssnb.x.moneyforward.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-[4px] border border-[var(--color-primary)] bg-[var(--dads-white)] hover:bg-[var(--color-primary-subtle)] dark:hover:bg-[var(--color-primary-subtle-dark)] text-[var(--color-primary)] text-xs sm:text-sm font-bold transition-colors"
                  >
                    <span>MF Web版を開く</span>
                    <ExternalLink strokeWidth={1.75} className="h-3.5 w-3.5" />
                  </a>
                </div>

                <ol className="list-decimal list-inside space-y-1 text-xs text-[var(--dads-sumi-700)] bg-[var(--dads-gray-100)] p-3 rounded-[4px] leading-relaxed">
                  <li>Chromeで適当なページをブックマークし、編集で<strong>名前を「mf」</strong>・<strong>URL欄にコピーしたコード</strong>を貼り付けて保存</li>
                  <li>マネーフォワード Web版のホーム画面（左に銀行・カードが見える状態）を開く</li>
                  <li>アドレスバーに「<strong>mf</strong>」と入力し、候補のブックマーク（★）をタップ</li>
                </ol>

                <div className="flex items-center gap-1.5 text-[11px] text-[var(--dads-sumi-700)]">
                  <ShieldCheck strokeWidth={1.75} className="h-3.5 w-3.5 text-[var(--dads-success)] shrink-0" />
                  <span>URLの <code>#</code> 以降を使ってブラウザ内だけで受け渡すため、外部サーバーに金額は送信されません。</span>
                </div>
              </div>

              {/* コピペ取り込み */}
              <div className="space-y-2.5 pt-3 border-t border-[var(--dads-gray-200)]">
                <div className="dads-section-header">
                  <h3 className="text-sm sm:text-base font-bold text-[var(--dads-sumi-900)]">
                    画面テキストを貼り付けて取り込み
                  </h3>
                </div>
                <textarea
                  rows={4}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="マネーフォワード Web版の画面を全選択コピーして、ここに貼り付けてください"
                  className="w-full rounded-[4px] bg-[var(--dads-white)] border border-[var(--dads-gray-300)] px-3 py-2 text-xs text-[var(--dads-sumi-900)] placeholder-[var(--dads-sumi-500)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] resize-none"
                />
                <button
                  type="button"
                  onClick={handleParsePastedText}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-[4px] border border-[var(--color-primary)] bg-[var(--dads-white)] hover:bg-[var(--color-primary-subtle)] dark:hover:bg-[var(--color-primary-subtle-dark)] text-[var(--color-primary)] text-xs sm:text-sm font-bold cursor-pointer transition-colors"
                >
                  <ClipboardPaste strokeWidth={1.75} className="h-4 w-4" />
                  <span>読み取って確認画面へ</span>
                </button>
              </div>
            </div>
          )}

          {/* ---------- タブ2: 一括手入力 ---------- */}
          {activeTab === 'manual' && (
            <div className="space-y-4">
              {/* 口座残高 */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--dads-sumi-900)]">
                  <Landmark strokeWidth={1.75} className="h-4 w-4 text-[var(--color-primary)]" />
                  <span>銀行口座の現在残高</span>
                </div>
                {accounts.length === 0 ? (
                  <p className="text-xs text-[var(--dads-sumi-500)]">登録済みの口座はありません。</p>
                ) : (
                  <div className="divide-y divide-[var(--dads-gray-200)] border border-[var(--dads-gray-300)] rounded-[4px]">
                    {accounts.map((acc) => (
                      <div key={acc.id} className="p-2.5 flex items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-bold truncate flex-1 min-w-0">
                          {acc.name}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-xs font-bold text-[var(--dads-sumi-700)]">¥</span>
                          <input
                            type="number"
                            inputMode="numeric"
                            value={manualBalances[acc.id] ?? ''}
                            onChange={(e) =>
                              setManualBalances((prev) => ({ ...prev, [acc.id]: e.target.value }))
                            }
                            placeholder="未入力"
                            className="w-28 rounded-[4px] bg-[var(--dads-white)] border border-[var(--dads-gray-300)] px-2 py-1.5 text-right text-sm font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* カード支払い額 */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--dads-sumi-900)]">
                  <CardIcon strokeWidth={1.75} className="h-4 w-4 text-[var(--color-primary)]" />
                  <span>カードの次回支払い額</span>
                </div>
                {cards.length === 0 ? (
                  <p className="text-xs text-[var(--dads-sumi-500)]">登録済みのカードはありません。</p>
                ) : (
                  <div className="divide-y divide-[var(--dads-gray-200)] border border-[var(--dads-gray-300)] rounded-[4px]">
                    {cards.map((card) => {
                      const isConfirmed = manualCardConfirmed[card.id] !== false;
                      return (
                        <div key={card.id} className="p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs sm:text-sm font-bold truncate flex-1 min-w-0">
                              {card.name}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setManualCardConfirmed((prev) => ({
                                  ...prev,
                                  [card.id]: !isConfirmed,
                                }))
                              }
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-[4px] cursor-pointer shrink-0 ${
                                isConfirmed
                                  ? 'bg-[var(--dads-success-bg)] text-[var(--dads-success)]'
                                  : 'bg-[var(--dads-gray-100)] text-[var(--dads-sumi-700)]'
                              }`}
                            >
                              {isConfirmed ? '確定' : '未確定'}
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <span className="text-xs font-bold text-[var(--dads-sumi-700)]">¥</span>
                              <input
                                type="number"
                                inputMode="numeric"
                                min="0"
                                value={manualCardAmounts[card.id] ?? ''}
                                onChange={(e) =>
                                  setManualCardAmounts((prev) => ({
                                    ...prev,
                                    [card.id]: e.target.value,
                                  }))
                                }
                                placeholder="未入力"
                                className="w-24 rounded-[4px] bg-[var(--dads-white)] border border-[var(--dads-gray-300)] px-2 py-1.5 text-right text-sm font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ---------- タブ3: 取り込み確認 ---------- */}
          {activeTab === 'preview' && (
            <div className="space-y-4">
              <p className="text-xs text-[var(--dads-sumi-700)]">
                マネーフォワードから読み取った内容です。反映先の口座・カードを確認して「この内容で反映する」を押してください（選択した紐付けは次回から自動記憶されます）。
              </p>

              {/* 銀行リスト */}
              {previewBanks.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--dads-sumi-900)]">
                    <Landmark strokeWidth={1.75} className="h-4 w-4 text-[var(--color-primary)]" />
                    <span>銀行口座（{previewBanks.length}件）</span>
                  </div>
                  <div className="space-y-2">
                    {previewBanks.map((row, idx) => (
                      <div
                        key={`${row.mfName}-${idx}`}
                        className="p-3 rounded-[4px] border border-[var(--dads-gray-300)] bg-[var(--dads-gray-100)] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs sm:text-sm font-bold truncate">{row.mfName}</span>
                          {row.updatedAt && (
                            <span className="text-[11px] text-[var(--dads-sumi-500)] shrink-0">
                              {row.updatedAt}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-[1fr_110px] gap-2 items-center">
                          <select
                            value={row.targetAccountId}
                            onChange={(e) =>
                              setPreviewBanks((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, targetAccountId: e.target.value } : r
                                )
                              )
                            }
                            className="w-full rounded-[4px] bg-[var(--dads-white)] border border-[var(--dads-gray-300)] px-2 py-1.5 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]"
                          >
                            <option value="">（反映しない）</option>
                            {accounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-bold text-[var(--dads-sumi-700)]">¥</span>
                            <input
                              type="number"
                              inputMode="numeric"
                              value={row.balanceInput}
                              onChange={(e) =>
                                setPreviewBanks((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, balanceInput: e.target.value } : r
                                  )
                                )
                              }
                              className="w-full rounded-[4px] bg-[var(--dads-white)] border border-[var(--dads-gray-300)] px-2 py-1.5 text-right text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* カードリスト */}
              {previewCards.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--dads-sumi-900)]">
                      <CardIcon strokeWidth={1.75} className="h-4 w-4 text-[var(--color-primary)]" />
                      <span>クレジットカード（{previewCards.length}件）</span>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs text-[var(--dads-sumi-700)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useUnbilledAsEstimate}
                        onChange={(e) => setUseUnbilledAsEstimate(e.target.checked)}
                        className="accent-[var(--color-btn-bg)]"
                      />
                      <span>未確定は利用残高を仮反映</span>
                    </label>
                  </div>
                  <div className="space-y-2">
                    {previewCards.map((row, idx) => (
                      <div
                        key={`${row.mfName}-${idx}`}
                        className="p-3 rounded-[4px] border border-[var(--dads-gray-300)] bg-[var(--dads-gray-100)] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs sm:text-sm font-bold truncate">{row.mfName}</span>
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded-[3px] shrink-0 ${
                                row.isUnconfirmed
                                  ? 'bg-[var(--dads-white)] text-[var(--dads-sumi-700)] border border-[var(--dads-gray-300)]'
                                  : 'bg-[var(--dads-success-bg)] text-[var(--dads-success)]'
                              }`}
                            >
                              {row.isUnconfirmed ? '未確定' : '確定'}
                            </span>
                          </div>
                          {row.updatedAt && (
                            <span className="text-[11px] text-[var(--dads-sumi-500)] shrink-0">
                              {row.updatedAt}
                            </span>
                          )}
                        </div>
                        {(row.paymentDateText || row.unbilledAmount !== undefined) && (
                          <div className="flex items-center gap-3 text-[11px] text-[var(--dads-sumi-700)] flex-wrap">
                            {row.paymentDateText && <span>引落日: {row.paymentDateText}</span>}
                            {row.unbilledAmount !== undefined && (
                              <span>利用残高: {formatYen(row.unbilledAmount)}</span>
                            )}
                          </div>
                        )}
                        <div className="grid grid-cols-[1fr_110px] gap-2 items-center">
                          <select
                            value={row.targetCardId}
                            onChange={(e) =>
                              setPreviewCards((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, targetCardId: e.target.value } : r
                                )
                              )
                            }
                            className="w-full rounded-[4px] bg-[var(--dads-white)] border border-[var(--dads-gray-300)] px-2 py-1.5 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]"
                          >
                            <option value="">（反映しない）</option>
                            {cards.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-bold text-[var(--dads-sumi-700)]">¥</span>
                            <input
                              type="number"
                              inputMode="numeric"
                              min="0"
                              value={row.amountInput}
                              onChange={(e) =>
                                setPreviewCards((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, amountInput: e.target.value } : r
                                  )
                                )
                              }
                              placeholder={
                                useUnbilledAsEstimate && row.unbilledAmount !== undefined
                                  ? String(row.unbilledAmount)
                                  : '未確定'
                              }
                              className="w-full rounded-[4px] bg-[var(--dads-white)] border border-[var(--dads-gray-300)] px-2 py-1.5 text-right text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* フッター */}
        <div className="flex items-center justify-end gap-2 px-4 py-3 sm:px-5 border-t border-[var(--dads-gray-200)] bg-[var(--dads-white)] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-[4px] border border-[var(--dads-gray-300)] bg-[var(--dads-white)] text-xs sm:text-sm font-bold text-[var(--dads-sumi-900)] hover:bg-[var(--dads-gray-100)] cursor-pointer transition-colors"
          >
            閉じる
          </button>
          {activeTab === 'manual' && (
            <button
              type="button"
              onClick={handleApplyManual}
              className="px-5 py-2 rounded-[4px] theme-bg-primary text-white text-xs sm:text-sm font-bold cursor-pointer transition-colors"
            >
              金額を保存
            </button>
          )}
          {activeTab === 'preview' && (
            <button
              type="button"
              onClick={handleApplyPreview}
              disabled={matchedCount === 0}
              className="px-5 py-2 rounded-[4px] theme-bg-primary text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50 transition-colors"
            >
              この内容で反映する（{matchedCount}件）
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
