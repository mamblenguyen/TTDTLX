import { GhepRuocPublicController, GhepRuocPublicService } from './ghep-ruoc-public.service';
import { Body, Controller, Get, Module, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { BookingService, SETTINGS } from './booking.service';
import { SanThoLinkController, SanThoPublicController, SanThoPublicService } from './san-tho-public.service';
import { SessionsModule } from '../sessions/sessions.module';
import { CurrentUser, StaffOnly, StudentOnly } from '../auth/decorators';
import { AuthUser, canAccess, isOffice } from '../auth/access';
import { ForbiddenException } from '@nestjs/common';

@Controller('booking')
export class BookingController {
  constructor(private s: BookingService) {}
  @Get('settings') @StudentOnly() settings() { return SETTINGS; }
  @Get('items') @StudentOnly() items(@CurrentUser() u: AuthUser) { return this.s.items(u.entityId); }
  @Get('slots') @StudentOnly() slots(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.slots(u, q); }
  @Get('panel') @StudentOnly() panel(@CurrentUser() u: AuthUser) { return this.s.panel(u); }
  @Get('mine') @StudentOnly() mine(@CurrentUser() u: AuthUser) { return this.s.mine(u); }
  @Post('book') @StudentOnly() book(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.createBooking(u, b); }
  @Post('move') @StudentOnly() move(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.createMove(u, b); }
  @Post(':id/withdraw') @StudentOnly() withdraw(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.withdraw(u, id); }
  @Get('staff') @StaffOnly() staff(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.between(u, q); }
  @Get('waiting') @StaffOnly() waiting(@CurrentUser() u: AuthUser) { return this.s.waiting(u); }
  @Get('auto') @StaffOnly() autoPlaced(@CurrentUser() u: AuthUser) { return this.s.autoPlaced(u); }
  @Get('auto/:id/options') @StaffOnly() autoOptions(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.autoOptions(u, id); }
  @Post('auto/:id/change') @StaffOnly() autoChange(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.autoChange(u, id, b ?? {}); }
  @Post('auto/:id/cancel') @StaffOnly() autoCancel(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.autoCancel(u, id); }
  @Get(':id/options') @StaffOnly() options(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.options(u, id); }
  @Post(':id/review') @StaffOnly() review(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.review(u, id, b); }
}
@Module({ imports: [SessionsModule], controllers: [BookingController, SanThoPublicController, SanThoLinkController, GhepRuocPublicController], providers: [BookingService, SanThoPublicService, GhepRuocPublicService], exports: [BookingService, SanThoPublicService, GhepRuocPublicService] })
export class BookingModule {}
