import { Module } from '@nestjs/common';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import { AttendanceController, AttendanceService } from './attendance.service';
import { CalendarController, CalendarService } from './calendar.service';

@Module({ controllers: [SessionsController, CalendarController, AttendanceController], providers: [SessionsService, CalendarService, AttendanceService], exports: [SessionsService] })
export class SessionsModule {}
