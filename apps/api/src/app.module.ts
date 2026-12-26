import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { CommonModule } from './common/common.module';
import { AuthModule } from './auth/auth.module';
import { PrivateFilesController, StudentFormController, StudentsController } from './students/students.controller';
import { StudentDocsService } from './students/student-docs.service';
import { DocScanController, DocScanService } from './students/doc-scan.service';
import { StudentFormService } from './students/student-form.service';
import { SchoolsController, SchoolsService } from './students/schools.service';
import { StudentDeleteController, StudentDeleteService } from './students/student-delete.service';
import { StudentsService } from './students/students.service';
import { PublicRegisterController, PublicRegisterService, StudentImportController, StudentImportService } from './students/student-import.service';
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
import { JobsModule } from './jobs/jobs.service';
import { SheetsModule } from './sheets/sheets.module';
import { N8nModule } from './n8n/n8n.module';
import { N8nApiModule } from './n8n/n8n-api.module';
import { DocumentsHubController } from './documents/documents-hub.controller';
import { DocumentsHubService } from './documents/documents-hub.service';
import { DocSettingsController, DocSettingsService } from './documents/doc-settings';
import { ClassFormController, ClassFormService } from './classes/class-form.service';
import { CourseFormController, CourseFormService } from './courses/course-form.service';
import { StaffFormController, StaffFormService } from './staff/staff-form.service';
import { EnrollmentController, EnrollmentService } from './students/enrollment.service';
import { TrainingOpsController, TrainingOpsService } from './students/training-ops.service';
import { HocPhiController, HocPhiService } from './finance/hoc-phi.service';
import { TienDoController, TienDoService } from './students/tien-do.service';
import { ExamController, ExamService } from './students/exam.service';
import { ExamReadinessService } from './students/exam-readiness.service';
import { LedgerController, LedgerService } from './finance/ledger.service';
import { AccountingController, AccountingService } from './finance/accounting.service';
import { ContractController, ContractService } from './students/contract.service';
import { TeacherHubController, TeacherHubService } from './sessions/teacher-hub.service';
import { ReportsController, ReportsService } from './misc/reports.service';
import { RequestsController, RequestsService } from './students/requests.service';
import { PortalController, PortalService } from './students/portal.service';

@Module({
  imports: [PrismaModule, CommonModule, SheetsModule, N8nModule, N8nApiModule, AuthModule, ClassesModule, CoursesModule, StaffModule, VehiclesModule, SessionsModule, BookingModule, SlotsModule, BoardModule, MiscModule, JobsModule],
  controllers: [SchoolsController, DocScanController, StudentImportController, PublicRegisterController, PortalController, RequestsController, ReportsController, TeacherHubController, ContractController, AccountingController, LedgerController, ExamController, TienDoController, HocPhiController, TrainingOpsController, EnrollmentController, StaffFormController, CourseFormController, ClassFormController, DocSettingsController, DocumentsHubController, StudentFormController, StudentDeleteController, StudentsController, StudentExtraController, PrivateFilesController],
  providers: [SchoolsService, DocScanService, StudentImportService, PublicRegisterService, StudentDeleteService, PortalService, RequestsService, ReportsService, TeacherHubService, ContractService, AccountingService, LedgerService, ExamService, ExamReadinessService, TienDoService, HocPhiService, TrainingOpsService, EnrollmentService, StaffFormService, CourseFormService, ClassFormService, DocSettingsService, DocumentsHubService, StudentsService, StudentExtraService, StudentFormService, StudentDocsService],
})
export class AppModule {}
