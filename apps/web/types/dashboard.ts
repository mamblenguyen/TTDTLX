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
