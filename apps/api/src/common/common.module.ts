import { Global, Module } from '@nestjs/common';
import { ScopeService } from './scope.service';
import { AuditService } from './audit.service';
import { NotifyService } from './notify.service';
import { ProgressService } from './progress.service';
import { SettingsService } from './settings.service';
import { PrivateFilesService } from './private-files.service';
import { BranchController, BranchService } from './branch.service';
import { PushController, PushService } from './push.service';

@Global()
@Module({ controllers: [BranchController, PushController], providers: [BranchService, PushService, ScopeService, AuditService, NotifyService, ProgressService, SettingsService, PrivateFilesService], exports: [BranchService, PushService, ScopeService, AuditService, NotifyService, ProgressService, SettingsService, PrivateFilesService] })
export class CommonModule {}
