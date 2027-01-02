import { Module } from '@nestjs/common';
import { SessionsModule } from '../sessions/sessions.module';
import { SheetSyncController, SheetSyncService } from './sheet-sync.service';
import { SheetChangesController, SheetChangesService } from './sheet-changes.service';
import { SheetGocController, SheetGocService } from './sheet-goc.service';
import { ProfileSheetController, ProfileSheetService } from './profile-sheet.service';

@Module({ imports: [SessionsModule], controllers: [SheetSyncController, SheetChangesController, ProfileSheetController, SheetGocController], providers: [SheetSyncService, SheetChangesService, ProfileSheetService, SheetGocService], exports: [SheetSyncService] })
export class SheetsModule {}
