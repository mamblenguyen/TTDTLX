import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { CommonModule } from './common/common.module';
import { AuthModule } from './auth/auth.module';
import { StudentsController } from './students/students.controller';
import { StudentsService } from './students/students.service';
import { StudentExtraController, StudentExtraService } from './students/students-extra';
import { ClassesModule } from './classes/classes.module';
import { CoursesModule } from './courses/courses.module';
import { StaffModule } from './staff/staff.module';
import { VehiclesModule } from './vehicles/vehicles.module';
import { SessionsModule } from './sessions/sessions.module';
import { BookingModule } from './booking/booking.module';
import { SlotsModule } from './slots/slots.module';
import { BoardModule } from './board/board.module';
import { MiscModule } from './misc/misc.module';

@Module({
  imports: [PrismaModule, CommonModule, AuthModule, ClassesModule, CoursesModule, StaffModule, VehiclesModule, SessionsModule, BookingModule, SlotsModule, BoardModule, MiscModule],
  controllers: [StudentsController, StudentExtraController],
  providers: [StudentsService, StudentExtraService],
})
export class AppModule {}
