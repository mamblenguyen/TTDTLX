import { N8nRuocController, N8nRuocService, N8nViTriDonController } from './n8n-ruoc.controller';
import { Module } from '@nestjs/common';
import { SessionsModule } from '../sessions/sessions.module';
import { JobsModule } from '../jobs/jobs.service';
import { BookingModule } from '../booking/booking.module';
import { N8nModule } from './n8n.module';
import { N8nApiController, N8nApiService, N8nKeyGuard, N8nRulesController } from './n8n-api.service';
import { N8nExtraService } from './n8n-extra.service';
import { BaoTayService } from './bao-tay.service';
import { N8nTuHuyController, N8nTuHuyService } from './n8n-tu-huy.service';
import { N8nTomTatController, N8nTomTatService } from './n8n-tom-tat.service';
import { GhepRuocDatController, GhepRuocDatN8nController, GhepRuocDatService } from './ghep-ruoc-dat.service';
import { N8nXacNhanService } from './n8n-xac-nhan.service';
import { N8nKhoaService } from './n8n-khoa.service';
import { KhoaTinController, KhoaTinService } from './khoa-tin.service';
import { N8nGuiThuController, N8nGuiThuService } from './n8n-gui-thu.service';
import { DieuKienTinService, TinHocVienService, TinZaloController } from './tin-zalo.service';
import { N8nPreviewService, N8nStatusController, N8nStatusService } from './n8n-status.service';

/** API cho n8n gọi vào (đặc tả "tích hợp với n8n"): /api/n8n/… xác thực bằng x-schedule-key. */
@Module({ imports: [SessionsModule, JobsModule, BookingModule, N8nModule], controllers: [N8nApiController, N8nRulesController, N8nStatusController, N8nTuHuyController, N8nGuiThuController, N8nTomTatController, GhepRuocDatN8nController, GhepRuocDatController, N8nRuocController, N8nViTriDonController, TinZaloController, KhoaTinController], providers: [KhoaTinService, TinHocVienService, DieuKienTinService, N8nApiService, N8nRuocService, N8nExtraService, BaoTayService, N8nStatusService, N8nPreviewService, N8nTuHuyService, N8nXacNhanService, N8nKhoaService, N8nGuiThuService, N8nTomTatService, GhepRuocDatService, N8nKeyGuard] })
export class N8nApiModule {}
