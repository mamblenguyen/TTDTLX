import { Module } from '@nestjs/common';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import { CalendarController, CalendarService } from './calendar.service';

@Module({ controllers: [SessionsController, CalendarController], providers: [SessionsService, CalendarService], exports: [SessionsService] })
export class SessionsModule {}
