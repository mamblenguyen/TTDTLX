import { CallHandler, ExecutionContext, Injectable, NestInterceptor, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Observable, from, mergeMap } from 'rxjs';
import { getRequestContext } from '../common/request-context';
import { onPickupKick } from '../common/pickup-kick';
import { PickupService } from './pickup.service';

/**
 * Sau mỗi request có đổi lịch (buổi học, học viên của buổi, đợt thi), đối chiếu các chuyến rước học viên tỉnh trước khi trả kết quả:
 * gỡ + báo hủy khi buổi DAT / buổi học bị hủy, dời; báo sửa khi đổi thầy, xe. Lỗi đối chiếu không làm hỏng thao tác chính.
 */
@Injectable()
export class PickupRefreshInterceptor implements NestInterceptor, OnApplicationBootstrap, OnApplicationShutdown {
  private t: NodeJS.Timeout | null = null;
  constructor(private pickup: PickupService) {}
  onApplicationBootstrap() { onPickupKick(() => { if (this.t) clearTimeout(this.t); this.t = setTimeout(() => void this.pickup.refresh().catch(() => undefined), 3000); this.t.unref?.(); }); }
  onApplicationShutdown() { onPickupKick(null); if (this.t) clearTimeout(this.t); }
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(mergeMap((v) => from((async () => {
      const ctx = getRequestContext();
      if (ctx?.pickupDirty) { ctx.pickupDirty = false; await this.pickup.refresh().catch(() => undefined); ctx.pickupDirty = false; }
      return v;
    })())));
  }
}
