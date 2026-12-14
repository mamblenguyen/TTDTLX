import { Module } from '@nestjs/common';
import { SessionsModule } from '../sessions/sessions.module';
import { SheetSyncController, SheetSyncService } from './sheet-sync.service';
import { SheetChangesController, SheetChangesService } from './sheet-changes.service';

@Module({ imports: [SessionsModule], controllers: [SheetSyncController, SheetChangesController], providers: [SheetSyncService, SheetChangesService], exports: [SheetSyncService] })
export class SheetsModule {}
