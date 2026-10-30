import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { StudentsService } from './students.service';
import { StudentFormService } from './student-form.service';
import { CurrentUser, OfficeOnly, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';

@Controller('students')
export class StudentFormController {
  constructor(private f: StudentFormService) {}
  @Post('operation-token') @OfficeOnly() token(@CurrentUser() u: AuthUser) { return this.f.operationToken(u); }
  @Get(':id/form') @OfficeOnly() form(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.f.formValues(u, id); }
  @Get(':id/detail') @StaffOnly() detail(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.f.detail(u, id); }
  @Get(':id/print') @StaffOnly() print(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.f.printData(u, id); }
  @Post('save') @OfficeOnly() create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.f.save(u, null, b); }
  @Post(':id/save') @OfficeOnly() update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.f.save(u, id, b); }
}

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
