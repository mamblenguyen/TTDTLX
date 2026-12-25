import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { SessionsService, SessionInput } from './sessions.service';
import { CurrentUser } from '../auth/decorators';
import { AuthUser } from '../auth/access';

@Controller('sessions')
export class SessionsController {
  constructor(private s: SessionsService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.list(u, q); }
  @Get(':id') get(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.get(u, id); }
  @Post() create(@CurrentUser() u: AuthUser, @Body() b: SessionInput) { return this.s.create(u, b); }
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: SessionInput) { return this.s.update(u, id, b); }
  @Delete(':id') remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Query('khong_bao') kb?: string) { return this.s.remove(u, id, { khongBao: kb === '1' || kb === 'true' }); }
  @Get(':id/attendance') att(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.attendanceOf(u, id); }
  @Post(':id/attendance') saveAtt(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: { entries: any[] }) { return this.s.attendance(u, id, b.entries ?? []); }
}
