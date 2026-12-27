import { Module } from '@nestjs/common';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import { AttendanceController, AttendanceService } from './attendance.service';
import { GioDayController, GioDayService } from './gio-day.service';
import { TheoryController, TheoryService } from './theory.service';
import { PracticeController, PracticeMeController, PracticeService } from './practice.service';
import { CalendarController, CalendarService } from './calendar.service';
import { PickupController, PickupService } from './pickup.service';
import { AutoRunController, AutoRunService } from './auto-run.service';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { PickupRefreshInterceptor } from './pickup-refresh.interceptor';
import { PickupRouteController, PickupRouteService } from './pickup-route.service';

@Module({ controllers: [SessionsController, TheoryController, PracticeController, PracticeMeController, PickupController, PickupRouteController, AutoRunController, CalendarController, AttendanceController, GioDayController], providers: [SessionsService, TheoryService, PracticeService, PickupService, PickupRouteService, PickupRefreshInterceptor, { provide: APP_INTERCEPTOR, useExisting: PickupRefreshInterceptor }, AutoRunService, CalendarService, AttendanceService, GioDayService], exports: [SessionsService, TheoryService, PracticeService, PickupService, PickupRouteService, AttendanceService] })
export class SessionsModule {}
