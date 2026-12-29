import type { BankAccount, CreditCard, MfBankEntry, MfCardEntry, MfImportPayload } from '../types';

const BANK_SECTION_HEADERS = new Set(['銀行', '銀行・信用金庫']);
const CARD_SECTION_HEADERS = new Set(['カード', 'クレジットカード']);
const STOP_SECTION_HEADERS = new Set([
  'ポイント',
  '電子マネー',
  '電子マネー・プリペイド',
  '証券',
  '年金',
  '通販',
  '携帯',
  '暗号資産',
  'その他',
  'カンタン入力',
  '最新の入出金',
  'よくあるご質問',
]);

const SKIP_NAME_PATTERNS = [
  /^銀行/,
  /^カード/,
  /^ステータス[:：]/,
  /^編集[\s\u00a0]*更新$/,
  /^編集$/,
  /^更新$/,
  /^引き落とし/,
  /^利用残高/,
  /^ポイント/,
  /^取得日時/,
  /^金融機関の管理へ$/,
  /^登録金融機関$/,
  /^一括更新$/,
  /^新規登録$/,
];

const parseYenInteger = (raw: string): number | undefined => {
  const cleaned = raw.normalize('NFKC').replace(/[,¥￥円\s]/g, '').replace(/[−–—]/g, '-');
  if (!/^[+-]?\d+$/.test(cleaned)) return undefined;
  const num = Number.parseInt(cleaned, 10);
  return Number.isFinite(num) ? num : undefined;
};

const cleanInstitutionName = (raw: string): string => {
  return raw
    .replace(/\u00a0/g, ' ')
    .replace(/[\uE000-\uF8FF]/g, '')
    .trim();
};

const normalizeForMatch = (value: string): string => {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/vpassid/g, '')
    .replace(/[\s　()（）[\]【】・\-_/]/g, '');
};

/**
 * マネーフォワード Web版（ssnb.x.moneyforward.com / moneyforward.com）のテキストを解析して
 * 銀行残高とクレジットカード請求額（確定・利用残高）を抽出する
 */
export function parseMoneyForwardText(rawText: string): MfImportPayload {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\u00a0/g, ' ').trim());

  const banks: MfBankEntry[] = [];
  const cards: MfCardEntry[] = [];

  type Section = 'none' | 'bank' | 'card' | 'other';
  let section: Section = 'none';

  const findInstitutionNameBefore = (index: number): string => {
    for (let j = index - 1; j >= 0 && j >= index - 4; j--) {
      const candidate = cleanInstitutionName(lines[j]);
      if (!candidate) continue;
      if (BANK_SECTION_HEADERS.has(candidate) || CARD_SECTION_HEADERS.has(candidate)) break;
      if (SKIP_NAME_PATTERNS.some((re) => re.test(candidate))) continue;
      return candidate;
    }
    return '';
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;

    if (BANK_SECTION_HEADERS.has(line)) {
      section = 'bank';
      continue;
    }
    if (CARD_SECTION_HEADERS.has(line)) {
      section = 'card';
      continue;
    }
    if (
      STOP_SECTION_HEADERS.has(line) ||
      line.startsWith('よくあるご質問') ||
      line.startsWith('© Money Forward')
    ) {
      if (section === 'bank' || section === 'card') {
        section = 'other';
      }
      continue;
    }

    if (section !== 'bank' && section !== 'card') continue;

    const normalizedLine = line.normalize('NFKC');
    const updatedMatch = normalizedLine.match(/^取得日時\(([^)]+)\)/);
    if (!updatedMatch) continue;

    const name = findInstitutionNameBefore(i);
    if (!name) continue;
    const updatedAt = updatedMatch[1].trim();

    // 次の取得日時またはセクション見出しまでを1金融機関のブロックとして収集
    const blockLines: string[] = [];
    for (let k = i + 1; k < lines.length; k++) {
      const next = lines[k];
      if (!next) continue;
      if (
        BANK_SECTION_HEADERS.has(next) ||
        CARD_SECTION_HEADERS.has(next) ||
        STOP_SECTION_HEADERS.has(next) ||
        next.startsWith('よくあるご質問')
      ) {
        break;
      }
      const nextNorm = next.normalize('NFKC');
      if (/^取得日時\(([^)]+)\)/.test(nextNorm)) {
        // 直前の金融機関名は次のブロックのものなので除外
        if (blockLines.length > 0) blockLines.pop();
        break;
      }
      if (/^ステータス[:：]/.test(nextNorm) || /^編集\s*更新$/.test(nextNorm)) {
        break;
      }
      blockLines.push(next);
    }

    if (section === 'bank') {
      let balance: number | undefined;
      for (const bl of blockLines) {
        const norm = bl.normalize('NFKC');
        if (norm.startsWith('ポイント')) continue;
        const m = norm.match(/^([+-]?[\d,]+)円$/);
        if (m) {
          balance = parseYenInteger(m[1]);
          break;
        }
      }
      if (balance !== undefined) {
        banks.push({ name, balance, updatedAt });
      }
    } else if (section === 'card') {
      let confirmedAmount: number | undefined;
      let unbilledAmount: number | undefined;
      let paymentDateText: string | undefined;
      let isUnconfirmed = false;

      for (const bl of blockLines) {
        const norm = bl.normalize('NFKC');
        if (norm.includes('引き落とし額未確定')) {
          isUnconfirmed = true;
          continue;
        }
        const unbilledMatch = norm.match(/^利用残高[:：]\s*([+-]?[\d,]+)円/);
        if (unbilledMatch) {
          const parsed = parseYenInteger(unbilledMatch[1]);
          if (parsed !== undefined) unbilledAmount = Math.abs(parsed);
          continue;
        }
        const payDateMatch = norm.match(/^引き落とし日[:：]\s*\(?([0-9/]+)\)?/);
        if (payDateMatch) {
          paymentDateText = payDateMatch[1];
          continue;
        }
        if (norm.startsWith('ポイント')) continue;

        const amountMatch = norm.match(/^([+-]?[\d,]+)円$/);
        if (amountMatch && !isUnconfirmed && confirmedAmount === undefined) {
          const parsed = parseYenInteger(amountMatch[1]);
          if (parsed !== undefined) confirmedAmount = Math.abs(parsed);
        }
      }

      if (isUnconfirmed) {
        confirmedAmount = undefined;
      }

      cards.push({
        name,
        confirmedAmount,
        unbilledAmount,
        paymentDateText,
        updatedAt,
      });
    }
  }

  return {
    banks,
    cards,
    importedAt: new Date().toISOString(),
  };
}

/**
 * URL ハッシュ（#mf=...）から取り込みデータを安全にデコードする
 */
export function parseMfHashPayload(hash: string): MfImportPayload | null {
  if (!hash || !hash.includes('mf=')) return null;
  try {
    const raw = hash.replace(/^#/, '');
    const match = raw.match(/(?:^|&)mf=([^&]+)/);
    if (!match) return null;
    const decoded = JSON.parse(decodeURIComponent(match[1]));
    if (!decoded || typeof decoded !== 'object') return null;

    const banks: MfBankEntry[] = Array.isArray(decoded.b)
      ? decoded.b
          .filter((item: unknown): item is [string, number, string?] => Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'number' && Number.isFinite(item[1]))
          .map(([name, balance, updatedAt]: [string, number, string?]) => ({
            name,
            balance,
            updatedAt: typeof updatedAt === 'string' ? updatedAt : undefined,
          }))
      : [];

    const cards: MfCardEntry[] = Array.isArray(decoded.c)
      ? decoded.c
          .filter((item: unknown): item is [string, number | null, number | null, string?, string?] => Array.isArray(item) && typeof item[0] === 'string')
          .map(([name, confirmed, unbilled, paymentDateText, updatedAt]: [string, number | null, number | null, string?, string?]) => ({
            name,
            confirmedAmount: typeof confirmed === 'number' && Number.isFinite(confirmed) ? confirmed : undefined,
            unbilledAmount: typeof unbilled === 'number' && Number.isFinite(unbilled) ? unbilled : undefined,
            paymentDateText: typeof paymentDateText === 'string' && paymentDateText ? paymentDateText : undefined,
            updatedAt: typeof updatedAt === 'string' && updatedAt ? updatedAt : undefined,
          }))
      : [];

    if (banks.length === 0 && cards.length === 0) return null;
    return { banks, cards, importedAt: new Date().toISOString() };
  } catch {
    return null;
  }
}

/**
 * マネーフォワード Web版で1タップ転送するためのブックマークレットを生成する
 * ハッシュフラグメント（#mf=...）で遷移するため、サーバーに金額データは一切送信されない
 */
export function buildMoneyForwardBookmarklet(appUrl: string): string {
  const safeAppUrl = JSON.stringify(appUrl.split('#')[0]);
  const code = `(function(){if(location.hostname.indexOf('moneyforward.com')===-1){alert('マネーフォワード Web版（ssnb.x.moneyforward.com 等）を開いた状態で実行してください。');return;}var ls=document.body.innerText.replace(/\\r\\n/g,'\\n').split('\\n').map(function(s){return s.replace(/\\u00a0/g,' ').trim();});var b=[],c=[],sec='',BH={'銀行':1,'銀行・信用金庫':1},CH={'カード':1,'クレジットカード':1},SH={'ポイント':1,'電子マネー':1,'電子マネー・プリペイド':1,'証券':1,'年金':1,'通販':1,'携帯':1,'暗号資産':1,'その他':1,'カンタン入力':1,'最新の入出金':1,'よくあるご質問':1};var sk=/^(銀行|カード|ステータス[:：]|編集\\s*更新$|編集$|更新$|引き落とし|利用残高|ポイント|取得日時|金融機関の管理へ|登録金融機関|一括更新|新規登録)/;var pn=function(s){var t=s.normalize('NFKC').replace(/[,¥￥円\\s]/g,'');return /^[+-]?\\d+$/.test(t)?parseInt(t,10):null;};for(var i=0;i<ls.length;i++){var l=ls[i];if(!l)continue;if(BH[l]){sec='b';continue;}if(CH[l]){sec='c';continue;}if(SH[l]||l.indexOf('よくあるご質問')===0){if(sec==='b'||sec==='c')sec='x';continue;}if(sec!=='b'&&sec!=='c')continue;var um=l.normalize('NFKC').match(/^取得日時\\(([^)]+)\\)/);if(!um)continue;var nm='';for(var j=i-1;j>=0&&j>=i-4;j--){var x=ls[j].replace(/[\\uE000-\\uF8FF]/g,'').trim();if(!x)continue;if(BH[x]||CH[x])break;if(sk.test(x))continue;nm=x;break;}if(!nm)continue;var dt=um[1].trim(),bl=[];for(var k=i+1;k<ls.length;k++){var nx=ls[k];if(!nx)continue;if(BH[nx]||CH[nx]||SH[nx]||nx.indexOf('よくあるご質問')===0)break;var nn=nx.normalize('NFKC');if(/^取得日時\\(/.test(nn)){if(bl.length)bl.pop();break;}if(/^ステータス[:：]/.test(nn)||/^編集\\s*更新$/.test(nn))break;bl.push(nn);}if(sec==='b'){var bal=null;for(var p=0;p<bl.length;p++){if(bl[p].indexOf('ポイント')===0)continue;var am=bl[p].match(/^([+-]?[\\d,]+)円$/);if(am){bal=pn(am[1]);break;}}if(bal!==null)b.push([nm,bal,dt]);}else{var cf=null,ub=null,pd='',uc=false;for(var q=0;q<bl.length;q++){var y=bl[q];if(y.indexOf('引き落とし額未確定')!==-1){uc=true;continue;}var u=y.match(/^利用残高[:：]\\s*([+-]?[\\d,]+)円/);if(u){var uv=pn(u[1]);if(uv!==null)ub=Math.abs(uv);continue;}var d=y.match(/^引き落とし日[:：]\\s*\\(?([0-9/]+)\\)?/);if(d){pd=d[1];continue;}if(y.indexOf('ポイント')===0)continue;var m2=y.match(/^([+-]?[\\d,]+)円$/);if(m2&&!uc&&cf===null){var cv=pn(m2[1]);if(cv!==null)cf=Math.abs(cv);}}if(uc)cf=null;c.push([nm,cf,ub,pd,dt]);}}if(!b.length&&!c.length){alert('銀行・カード情報が見つかりませんでした。マネーフォワードのホーム画面（左側に登録金融機関が表示されている画面）で実行してください。');return;}location.href=${safeAppUrl}+'#mf='+encodeURIComponent(JSON.stringify({b:b,c:c}));})();`;
  return `javascript:${code}`;
}

const CARD_ALIAS_RULES: Array<{ mfKeywords: string[]; cardKeywords: string[] }> = [
  { mfKeywords: ['viewcard', 'ビューカード'], cardKeywords: ['suica', 'ビュー', 'view', 'jre'] },
  { mfKeywords: ['三菱ufjカード', 'mufg'], cardKeywords: ['mufg', '三菱ufj', '三菱'] },
  { mfKeywords: ['三井住友カード', 'smbc', 'olive'], cardKeywords: ['三井住友', 'olive', 'smbc'] },
  { mfKeywords: ['jalカード', 'jal'], cardKeywords: ['jal'] },
  { mfKeywords: ['楽天カード', 'rakuten'], cardKeywords: ['楽天', 'rakuten'] },
  { mfKeywords: ['paypay', 'ペイペイ'], cardKeywords: ['paypay', 'ペイペイ'] },
];

const BANK_ALIAS_RULES: Array<{ mfKeywords: string[]; accountKeywords: string[] }> = [
  { mfKeywords: ['楽天銀行', 'rakuten'], accountKeywords: ['楽天銀行', 'jrebank', 'rakuten'] },
  { mfKeywords: ['paypay銀行', 'ペイペイ銀行'], accountKeywords: ['paypay', 'ペイペイ'] },
  { mfKeywords: ['三井住友銀行', 'smbc'], accountKeywords: ['三井住友', 'smbc', 'olive'] },
  { mfKeywords: ['三菱ufj銀行', 'mufg'], accountKeywords: ['三菱ufj', 'mufg'] },
  { mfKeywords: ['住信sbi'], accountKeywords: ['sbi', 'ドコモsmtb'] },
];

export function findBestAccountMatch(mfName: string, accounts: BankAccount[]): string {
  const normMf = normalizeForMatch(mfName);
  if (!normMf) return '';

  // 1. 前回記憶した mfName の一致
  const saved = accounts.find((a) => a.mfName && normalizeForMatch(a.mfName) === normMf);
  if (saved) return saved.id;

  // 2. 正規化名の完全一致
  const exact = accounts.find((a) => normalizeForMatch(a.name) === normMf);
  if (exact) return exact.id;

  // 3. 部分一致（例: 楽天銀行 ⇔ JREBANK（楽天銀行））
  const contains = accounts.find((a) => {
    const normAcc = normalizeForMatch(a.name);
    return normAcc.includes(normMf) || normMf.includes(normAcc);
  });
  if (contains) return contains.id;

  // 4. 代表銀行別名辞書
  for (const rule of BANK_ALIAS_RULES) {
    if (rule.mfKeywords.some((kw) => normMf.includes(normalizeForMatch(kw)))) {
      const matched = accounts.find((a) => {
        const normAcc = normalizeForMatch(a.name);
        return rule.accountKeywords.some((kw) => normAcc.includes(normalizeForMatch(kw)));
      });
      if (matched) return matched.id;
    }
  }

  return '';
}

export function findBestCardMatch(mfName: string, cards: CreditCard[]): string {
  const normMf = normalizeForMatch(mfName);
  if (!normMf) return '';

  // 1. 前回記憶した mfName の一致
  const saved = cards.find((c) => c.mfName && normalizeForMatch(c.mfName) === normMf);
  if (saved) return saved.id;

  // 2. 正規化名の完全一致
  const exact = cards.find((c) => normalizeForMatch(c.name) === normMf);
  if (exact) return exact.id;

  // 3. 部分一致（登録カード名がMF名を含む方を優先、次にMF名がカード名を含む方）
  const candIncludesMf = cards.find((c) => normalizeForMatch(c.name).includes(normMf));
  if (candIncludesMf) return candIncludesMf.id;

  const mfIncludesCand = cards.find((c) => {
    const normCard = normalizeForMatch(c.name);
    return normCard.length >= 2 && normMf.includes(normCard);
  });
  if (mfIncludesCand) return mfIncludesCand.id;

  // 4. 代表ブランド別名辞書
  for (const rule of CARD_ALIAS_RULES) {
    if (rule.mfKeywords.some((kw) => normMf.includes(normalizeForMatch(kw)))) {
      const matched = cards.find((c) => {
        const normCard = normalizeForMatch(c.name);
        return rule.cardKeywords.some((kw) => normCard.includes(normalizeForMatch(kw)));
      });
      if (matched) return matched.id;
    }
  }

  return '';
}

export function formatYen(amount: number): string {
  return `¥${Math.round(amount).toLocaleString('ja-JP')}`;
}
