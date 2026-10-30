import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { StudentsService } from './students.service';
import { CurrentUser, OfficeOnly, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';

@Controller('students')
@StaffOnly()
export class StudentsController {
  constructor(private s: StudentsService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.list(u, q); }
  @Get('options') @OfficeOnly() options(@CurrentUser() u: AuthUser) { return this.s.options(u); }
  @Get(':id') get(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.get(u, id); }
  @Post() create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.create(u, b); }
  @Post('bulk-owner') bulk(@CurrentUser() u: AuthUser, @Body() b: { ids: number[]; ownerId?: number | null }) { return this.s.bulkOwner(u, b.ids ?? [], b.ownerId ?? null); }
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.update(u, id, b); }
  @Post(':id/archive') archiveWithReason(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.archiveWithReason(u, id, b); }
  @Delete(':id') archive(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.archive(u, id); }
}
