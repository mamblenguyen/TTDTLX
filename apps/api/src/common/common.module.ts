import { Global, Module } from '@nestjs/common';
import { ScopeService } from './scope.service';
import { AuditService } from './audit.service';
import { NotifyService } from './notify.service';
import { ProgressService } from './progress.service';
import { SettingsService } from './settings.service';
import { PrivateFilesService } from './private-files.service';

@Global()
@Module({ providers: [ScopeService, AuditService, NotifyService, ProgressService, SettingsService, PrivateFilesService], exports: [ScopeService, AuditService, NotifyService, ProgressService, SettingsService, PrivateFilesService] })
export class CommonModule {}
