import { Module } from '@nestjs/common';
import { SheetSyncController, SheetSyncService } from './sheet-sync.service';

@Module({ controllers: [SheetSyncController], providers: [SheetSyncService], exports: [SheetSyncService] })
export class SheetsModule {}
