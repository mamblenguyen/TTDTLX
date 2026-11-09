import { Module } from '@nestjs/common';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import { AttendanceController, AttendanceService } from './attendance.service';
import { GioDayController, GioDayService } from './gio-day.service';
import { CalendarController, CalendarService } from './calendar.service';

@Module({ controllers: [SessionsController, CalendarController, AttendanceController, GioDayController], providers: [SessionsService, CalendarService, AttendanceService, GioDayService], exports: [SessionsService, AttendanceService] })
export class SessionsModule {}
