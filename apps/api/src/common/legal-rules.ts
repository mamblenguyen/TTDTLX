import { existsSync, readFileSync, statSync } from 'fs';
import { resolve } from 'path';
import { LegalRules } from './documents';

const FILE = () => process.env.LEGAL_RULES_PATH || resolve(__dirname, '../../../../docs/legal-rules.json');
let cache: { path: string; mtime: number; rules: LegalRules | null } | null = null;

/** Nạp quy tắc pháp lý từ file cấu hình (tự nạp lại khi file đổi). Không có file/sai định dạng → null (không cảnh báo luật). */
export function loadLegalRules(): LegalRules | null {
  const path = FILE();
  if (!existsSync(path)) return null;
  const mtime = statSync(path).mtimeMs;
  if (cache && cache.path === path && cache.mtime === mtime) return cache.rules;
  let rules: LegalRules | null = null;
  try {
    const j = JSON.parse(readFileSync(path, 'utf8'));
    if (j && typeof j.rules === 'object' && j.rules) {
      rules = { _meta: j._meta, rules: {} };
      for (const [hang, r] of Object.entries<any>(j.rules)) {
        const age = Number(r?.minAge);
        rules.rules[hang] = { minAge: Number.isFinite(age) && age > 0 ? age : null, upgradeFrom: Object.fromEntries(Object.entries<any>(r?.upgradeFrom ?? {}).filter(([, y]) => Number(y) > 0).map(([k, y]) => [k, Number(y)])), legalBasis: r?.legalBasis ? String(r.legalBasis) : undefined, requiresCurrentLicense: Array.isArray(r?.requiresCurrentLicense) ? r.requiresCurrentLicense.map(String) : [], requiredDocuments: Array.isArray(r?.requiredDocuments) ? r.requiredDocuments.filter((d: any) => d?.type).map((d: any) => ({ type: String(d.type), label: d.label ? String(d.label) : undefined, maxAgeMonths: Number(d.maxAgeMonths) > 0 ? Number(d.maxAgeMonths) : null })) : [], note: r?.note ? String(r.note) : undefined };
      }
    }
  } catch { rules = null; }
  cache = { path, mtime, rules };
  return rules;
}
