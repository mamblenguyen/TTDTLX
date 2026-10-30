import { handle } from '@/lib/qldt/router';

// Mỗi trang /admin/<slug> là một route handler trả HTML dựng phía máy chủ (như các tệp PHP của bản gốc).
export const dynamic = 'force-dynamic';

type Ctx = { params: { slug?: string[] } };
export const GET = (req: Request, { params }: Ctx) => handle(req, params.slug);
export const POST = (req: Request, { params }: Ctx) => handle(req, params.slug);
