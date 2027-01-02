import { SanThoRowService } from './san-tho-row.service';
import { Global, Module } from '@nestjs/common';
import { ScopeService } from './scope.service';
import { AuditService } from './audit.service';
import { NotifyService } from './notify.service';
import { ProgressService } from './progress.service';
import { SettingsService } from './settings.service';
import { TinLamMoiService } from './tin-lam-moi.service';
import { LinkKhoaService } from './link-khoa.service';
import { PrivateFilesService } from './private-files.service';
import { BranchController, BranchService } from './branch.service';
import { PushController, PushService } from './push.service';
import { ZaloQueueController, ZaloQueueService } from './zalo-queue.service';
import { ZaloContactController, ZaloContactService } from './zalo-contact.service';
import { TestEnvController, TestEnvService } from './test-env.service';

@Global()
@Module({ controllers: [BranchController, PushController, ZaloQueueController, ZaloContactController, TestEnvController], providers: [TestEnvService, BranchService, PushService, ZaloQueueService, TinLamMoiService, ZaloContactService, ScopeService, AuditService, NotifyService, ProgressService, SettingsService, PrivateFilesService, SanThoRowService, LinkKhoaService], exports: [TestEnvService, BranchService, PushService, ZaloQueueService, TinLamMoiService, ZaloContactService, ScopeService, AuditService, NotifyService, ProgressService, SettingsService, PrivateFilesService, LinkKhoaService] })
export class CommonModule {}
