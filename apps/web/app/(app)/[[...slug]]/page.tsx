'use client';
import { Attendance, Board, BookingReview, Leave, WeekCalendar } from '@/components/pages-schedule';
import { Dashboard, Students, Vehicles } from '@/components/pages-core';
import { Classes, CourseDetail, Courses, StaffPage } from '@/components/pages-catalog';
import { AuditLogs, Exams, NotYet, Notifications, Payments } from '@/components/pages-misc';
import { DocSettings, Enrollment, StudentDetail } from '@/components/pages-students';
import { useMe } from '@/lib/me';

/** slug trang (giữ nguyên slug của bản PHP cũ) → màn hình. */
export default function Page({ params }: { params: { slug?: string[] } }) {
  const me = useMe();
  const slug = params.slug?.[0] ?? 'dashboard';
  switch (slug) {
    case 'dashboard': return <Dashboard />;
    case 'hoc-vien': return Number(params.slug?.[1]) > 0 ? <StudentDetail id={Number(params.slug![1])} /> : <Students />;
    case 'ghi-danh': return <Enrollment />;
    case 'cai-dat-giay-to': return <DocSettings />;
    case 'lop-hoc': return <Classes />;
    case 'noi-dung-website': return Number(params.slug?.[1]) > 0 ? <CourseDetail id={Number(params.slug![1])} /> : <Courses />;
    case 'nhan-vien': return <StaffPage />;
    case 'xe-tap-lai': return <Vehicles />;
    case 'lich-tong': return <Board />;
    case 'lich-ca-nhan': return <WeekCalendar />;
    case 'lich-hoc': return <Attendance />;
    case 'dang-ky-lich': case 'lich-nghiep-vu': return <BookingReview />;
    case 'xin-nghi': return <Leave />;
    case 'hoc-phi': return <Payments />;
    case 'sat-hach': return <Exams />;
    case 'thong-bao': return <Notifications />;
    case 'nhat-ky': return <AuditLogs />;
    default: return me.isStudent && slug === 'yeu-cau' ? <WeekCalendar /> : <NotYet slug={slug} />;
  }
}
