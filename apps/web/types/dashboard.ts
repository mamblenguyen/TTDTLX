/** Dữ liệu Tổng quan của quản trị viên (GET /api/dashboard/overview và /api/dashboard/extras). */
export interface Overview {
  counts: { students: number; classesOpen: number; classesAll: number; teachers: number };
  exam: { total: number; passed: number; rate: number };
  revenue: { labels: string[]; values: number[]; total: number; byDay: boolean; from: string; to: string; preset: string; presets: Record<string, string> };
  statusChart: Record<string, number>;
  openClasses: { id: number; name: string; licenseClass: string; teacher: string; studentCount: number; capacity: number; startDate: string }[];
}

export interface PendingItem { id: number; student: string; text: string; page: string }
export interface DashPending { total: number; items: PendingItem[]; [slug: string]: number | PendingItem[] }
export interface DashTask { n: number; label: string; page: string; kind: 'don' | 'item' | 'late' }
export interface WatchItem { id: number; text: string }
export interface Extras {
  pending: DashPending;
  idle: { teachers: number; idle: { id: number; fullName: string }[]; from: string; to: string } | null;
  finance: { from: string; to: string; tuition: number; other_income: number; vehicle: number; other_expense: number; income: number; expense: number; net: number } | null;
  tasks: DashTask[];
  late: { count: number; amount: number } | null;
  watch: { upcoming: WatchItem[]; missing: WatchItem[] } | null;
}

/** Dữ liệu Tổng quan của Giáo viên và Sắp lịch (GET /api/dashboard/mine). */
export interface MineSession {
  id: number; date: string; start: string; end: string; type: string; className: string; teacher: string; vehicle: string; place: string;
  students?: number; attended?: boolean; ended?: boolean;
  pickups?: PickupItem[]; pickupSource?: PickupItem[];   // thông tin rước: học viên thầy phải đi rước (buổi DAT) / học viên cần rước (sân thô, cảm ứng)
}
export interface MineChange extends MineSession { changedAt: string; by: string; parts: string[] }
export interface MineAlert { name: string; what: string; date: string; over: boolean }
export interface Mine {
  role: 'teacher' | 'scheduler'; today: string;
  stats: { changed: number; today: number; week: number; weekHours: number; monthHours: number; missing: number };
  todayList: MineSession[]; next: MineSession | null; missing: MineSession[]; changes: MineChange[];
  notifications: { id: number; title: string; message: string; at: string }[];
  classes?: { id: number; name: string; license: string; students: number; capacity: number; next: string }[];
  slots?: { id: number; from: string; to: string; time: string }[];
  waiting?: { id: number; student: string; text: string }[];
  pending?: { total: number; 'dang-ky-lich'?: number; 'xin-nghi'?: number; items: PendingItem[] };
  todo?: { mine: number; schedule: { id: number; name: string; need: string[] }[]; files: { id: number; name: string; status: string }[] };
  resources?: { teachers: number; teachersToday: number; vehiclesToday: number; idleWeek: { id: number; fullName: string }[] };
  gaps?: MineSession[];
  alerts?: { counts: { vehicles: number; teachers: number; students: number; unattended: number }; unattended: (MineSession & { teacher: string })[]; vehicles: MineAlert[]; teachers: MineAlert[]; students: MineAlert[] };
}
export interface Inbox { total: number; sections: { title: string; count: number }[] }import type { PickupItem } from '@/components/schedule/PickupBox';

