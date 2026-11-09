/**
 * Đề nghị đặt/đổi lịch của học viên – MỘT định dạng lưu và MỘT máy trạng thái duyệt cho cả ba loại:
 *   book (đặt giờ thực hành mới, trước là exchange_version 4)
 *   move (đổi giờ một buổi thực hành của mình, trước là 3)
 *   swap (đổi sang buổi khác cùng bài học, trước là 2)
 * Bản ghi cũ (2/3/4) vẫn đọc được qua normalize(); bản ghi mới ghi exchange_version 5 + kind.
 * Chỉ phần "ghi lịch chính thức" khác nhau giữa các loại nên nằm ở service từng loại.
 */

export type ProposalKind = 'book' | 'move' | 'swap';
export type ProposalStage = 'scheduler' | 'teacher' | 'teacher_source' | 'teacher_target' | 'manager';
export const PROPOSAL_VERSION = 5;
export const TERMINAL_STAGES = ['complete', 'rejected', 'withdrawn', 'infeasible'];

export interface Approval { stage: string; staff_id: number; teacher_id: number; account_id?: number; at: string; note: string }
export interface HistoryItem { at: string; event: string; note?: string }
export interface Proposal { exchange_version: number; kind: ProposalKind; approval_stage: string; approvals: Approval[]; history: HistoryItem[]; owner?: number; [k: string]: any }

const OLD_KIND: Record<number, ProposalKind> = { 2: 'swap', 3: 'move', 4: 'book' };
const OLD_STAGE: Record<string, string> = { source: 'teacher_source', target: 'teacher_target' };

/** Loại đề nghị của một proposedData (null nếu không phải đề nghị đặt/đổi lịch). */
export function kindOf(p: any): ProposalKind | null {
  if (!p || typeof p !== 'object') return null;
  if (p.exchange_version === PROPOSAL_VERSION) return ['book', 'move', 'swap'].includes(p.kind) ? p.kind : null;
  return OLD_KIND[p.exchange_version] ?? null;
}
export const isProposal = (p: any) => kindOf(p) !== null;
/** Đề nghị có khung giờ mới cụ thể (to.{giao_vien_id, xe_id,…}): đặt giờ và đổi giờ. */
export const isSlotProposal = (p: any) => { const k = kindOf(p); return k === 'book' || k === 'move'; };
export const canonicalStage = (s: unknown) => OLD_STAGE[String(s ?? '')] ?? String(s ?? '');
/** Tên bước kiểu cũ của loại swap ('source'/'target') – giữ cho API/giao diện của trang Duyệt đơn. */
export const legacyStage = (s: string) => (s === 'teacher_source' ? 'source' : s === 'teacher_target' ? 'target' : s);

/** Đưa bản ghi cũ về định dạng chung (không sửa đối tượng gốc). */
export function normalize(raw: any): Proposal | null {
  const kind = kindOf(raw);
  if (!kind) return null;
  const p: Proposal = { ...raw, kind, exchange_version: PROPOSAL_VERSION, approvals: Array.isArray(raw.approvals) ? raw.approvals.map((a: any) => ({ ...a, stage: canonicalStage(a.stage) })) : [], history: Array.isArray(raw.history) ? raw.history : [] };
  p.approval_stage = canonicalStage(raw.approval_stage ?? (kind === 'swap' ? 'source' : 'manager'));
  return p;
}

/** Các bước duyệt theo thứ tự. */
export function stagesOf(p: { kind: ProposalKind; owner?: number; source_teacher?: number; target_teacher?: number }): ProposalStage[] {
  if (p.owner && p.kind !== 'swap') return ['scheduler'];
  if (p.kind === 'book') return ['teacher', 'manager'];
  if (p.kind === 'swap') return ['teacher_source', 'teacher_target'];
  const s: ProposalStage[] = ['teacher_source'];
  if (p.target_teacher && p.target_teacher !== p.source_teacher) s.push('teacher_target');
  s.push('manager');
  return s;
}
export const firstStage = (p: Parameters<typeof stagesOf>[0]) => stagesOf(p)[0];

const LABELS: Record<ProposalStage, string> = { scheduler: 'Chờ người sắp lịch duyệt', teacher: 'Chờ giáo viên duyệt', manager: 'Chờ quản lý duyệt cuối', teacher_source: 'Chờ giáo viên phụ trách duyệt', teacher_target: 'Chờ giáo viên nhận lịch mới duyệt' };
const SWAP_LABELS: Partial<Record<ProposalStage, string>> = { teacher_source: 'Chờ giáo viên buổi gốc duyệt', teacher_target: 'Chờ giáo viên buổi nhận duyệt' };
/** Nhãn "Chờ ai duyệt" của một bước. */
export const stageLabel = (kind: ProposalKind, stage: string): string | undefined => (kind === 'swap' ? SWAP_LABELS[stage as ProposalStage] : undefined) ?? LABELS[stage as ProposalStage];
const WHO: Record<string, string> = { scheduler: 'người sắp lịch', teacher: 'giáo viên', teacher_source: 'giáo viên phụ trách', teacher_target: 'giáo viên nhận lịch mới', manager: 'quản lý' };
export const stageWho = (stage: string) => WHO[stage] ?? stage;

export interface Actor { admin: boolean; scheduler: boolean; teacher: boolean; staffId: number }
/** Người dùng có đang đến lượt duyệt không (chưa tính quyền truy cập trang). */
export function canReviewStage(p: Proposal, pendingStatus: boolean, a: Actor): boolean {
  if (!pendingStatus) return false;
  const st = p.approval_stage;
  if (p.kind === 'swap') return a.admin || (a.teacher && a.staffId === (st === 'teacher_source' ? p.source_teacher : st === 'teacher_target' ? p.target_teacher : -1));
  if (st === 'scheduler') return a.admin || (a.scheduler && p.owner === a.staffId);
  if (st === 'manager') return a.admin;
  if (st === 'teacher') return a.admin || (a.teacher && a.staffId === p.teacher);
  if (st === 'teacher_source') return a.teacher && a.staffId === p.source_teacher;
  if (st === 'teacher_target') return a.teacher && a.staffId === p.target_teacher;
  return false;
}

/** Người nhận thông báo khi đề nghị chuyển sang bước tiếp theo. */
export function nextReviewer(p: Proposal, stage: string): { role: 'admin' | 'giao_vien' | 'sap_lich'; id: number } {
  if (stage === 'manager') return { role: 'admin', id: 0 };
  if (stage === 'scheduler') return { role: 'sap_lich', id: p.owner ?? 0 };
  if (stage === 'teacher_target') return { role: 'giao_vien', id: p.target_teacher ?? 0 };
  if (stage === 'teacher_source') return { role: 'giao_vien', id: p.source_teacher ?? 0 };
  return { role: 'giao_vien', id: p.teacher ?? 0 };
}

export function newProposal(kind: ProposalKind, fields: Record<string, any>, now: string, owner?: number): Proposal {
  const base = { kind, owner: owner || undefined } as Proposal;
  const p: Proposal = { exchange_version: PROPOSAL_VERSION, kind, approval_stage: '', approvals: [], history: [{ at: now, event: 'Học viên gửi đề nghị' }], ...fields };
  if (owner) p.owner = owner; else delete p.owner;
  p.approval_stage = firstStage({ ...base, ...p });
  return p;
}

export type Outcome = { kind: 'rejected' } | { kind: 'next'; next: string } | { kind: 'final' };
/**
 * Máy trạng thái duyệt: ghi lượt duyệt/từ chối vào đề nghị (đã chuẩn hóa) và cho biết bước tiếp.
 * Quản trị viên duyệt loại swap thì chốt luôn (như bản gốc). Không đụng lịch chính thức.
 */
export function advance(p: Proposal, a: { approve: boolean; admin: boolean; staffId: number; accountId?: number; note: string; now: string }): Outcome {
  const stage = p.approval_stage;
  if (!a.approve) {
    p.approval_stage = 'rejected';
    p.history.push({ at: a.now, event: 'Từ chối ở bước ' + stageWho(stage), note: a.note });
    p.rejection = { stage, teacher_id: a.staffId, at: a.now, note: a.note };
    return { kind: 'rejected' };
  }
  p.approvals.push({ stage: p.kind === 'swap' && a.admin ? 'admin' : stage, staff_id: a.staffId, teacher_id: a.staffId, ...(a.accountId ? { account_id: a.accountId } : {}), at: a.now, note: a.note });
  p.history.push({ at: a.now, event: 'Đã duyệt ở bước ' + stageWho(stage), note: a.note });
  const stages = stagesOf(p), next = stages[stages.indexOf(stage as ProposalStage) + 1];
  if (next && !(p.kind === 'swap' && a.admin)) { p.approval_stage = next; return { kind: 'next', next }; }
  return { kind: 'final' };
}
