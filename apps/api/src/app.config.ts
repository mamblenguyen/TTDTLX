import { ArgumentsHost, Catch, ExceptionFilter, HttpException, INestApplication, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { requestContext } from './common/request-context';

/** Trả lỗi thống nhất {message} bằng tiếng Việt; lỗi bất ngờ ghi log, không lộ chi tiết. */
@Catch()
export class AllExceptions implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (e instanceof HttpException) { const r = e.getResponse() as any; return res.status(e.getStatus()).json({ message: Array.isArray(r?.message) ? r.message.join(' ') : r?.message ?? e.message, ...(typeof r?.code === 'string' ? { code: r.code } : {}), ...(r?.suggest && typeof r.suggest === 'object' ? { suggest: r.suggest } : {}), ...(r?.loi && typeof r.loi === 'object' ? { loi: r.loi } : {}), ...(Array.isArray(r?.cac_buoi) ? { cac_buoi: r.cac_buoi } : {}) }); }
    console.error(e);
    return res.status(500).json({ message: 'Có lỗi hệ thống. Vui lòng thử lại.' });
  }
}

/** Cấu hình dùng chung cho ứng dụng thật (main.ts) và test e2e. */
export function configureApp(app: INestApplication) {
  (app as any).getHttpAdapter?.().getInstance?.().disable?.('x-powered-by');   // không lộ công nghệ máy chủ
  app.setGlobalPrefix('api');
  app.use(requestContext);
  app.use(cookieParser());
  app.enableCors({ origin: (process.env.WEB_ORIGIN || 'http://localhost:3000').split(','), credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: false, transform: true }));
  app.useGlobalFilters(new AllExceptions());
  return app;
}
