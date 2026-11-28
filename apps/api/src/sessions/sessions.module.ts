import { Module } from '@nestjs/common';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import { AttendanceController, AttendanceService } from './attendance.service';
import { GioDayController, GioDayService } from './gio-day.service';
import { TheoryController, TheoryService } from './theory.service';
import { PracticeController, PracticeMeController, PracticeService } from './practice.service';
import { CalendarController, CalendarService } from './calendar.service';

@Module({ controllers: [SessionsController, TheoryController, PracticeController, PracticeMeController, CalendarController, AttendanceController, GioDayController], providers: [SessionsService, TheoryService, PracticeService, CalendarService, AttendanceService, GioDayService], exports: [SessionsService, TheoryService, PracticeService, AttendanceService] })
export class SessionsModule {}
