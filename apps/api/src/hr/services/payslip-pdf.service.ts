import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { formatPaisa } from '@dokandesk/shared';

export interface PayslipPdfData {
  tenant: {
    name: string;
    currency: string;
  };
  payrollRun: {
    runNumber: string;
    status: string;
    paidAt: Date | null;
  };
  employee: {
    employeeCode: string;
    name: string;
    designation: string;
    department: string | null;
    branchName: string | null;
  };
  payslip: {
    payslipNumber: string;
    year: number;
    month: number;
    totalDaysInMonth: number;
    payableDays: number;
    presentDays: number;
    absentDays: number;
    paidLeaveDays: number;
    unpaidLeaveDays: number;
    overtimeMinutes: number;
    baseSalaryPaisa: number;
    allowancesPaisa: number;
    proratedGrossPaisa: number;
    overtimePaisa: number;
    bonusPaisa: number;
    salesRevenuePaisa: number;
    grossProfitPaisa: number;
    commissionPaisa: number;
    totalEarningsPaisa: number;
    taxDeductionPaisa: number;
    otherDeductionsPaisa: number;
    advanceRecoveryPaisa: number;
    totalDeductionsPaisa: number;
    netPayPaisa: number;
    notes: string | null;
  };
}

@Injectable()
export class PayslipPdfService {
  async generatePayslipPdfBuffer(data: PayslipPdfData): Promise<Buffer> {
    const currencyPrefix = `${data.tenant.currency} `;
    const fmt = (paisa: number) =>
      formatPaisa(paisa, { currencySymbol: currencyPrefix, showCurrency: true });

    const periodLabel = `${data.payslip.year}-${String(data.payslip.month).padStart(2, '0')}`;

    return await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 40 });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // Header
      doc.font('Helvetica-Bold').fontSize(18).text(data.tenant.name, { align: 'left' });
      doc.font('Helvetica').fontSize(10).text('EMPLOYEE PAYSLIP', { align: 'left' });
      doc.moveDown(0.5);

      doc.font('Helvetica-Bold').fontSize(11).text(`Payslip #: ${data.payslip.payslipNumber}`, 340, 42, {
        align: 'right',
      });
      doc.font('Helvetica').fontSize(9).text(`Payroll Run: ${data.payrollRun.runNumber}`, 340, 58, {
        align: 'right',
      });
      doc.text(`Pay Period: ${periodLabel}`, 340, 72, { align: 'right' });
      doc.text(`Status: ${data.payrollRun.status}`, 340, 86, { align: 'right' });

      doc.moveTo(40, 108).lineTo(555, 108).stroke('#cccccc');

      // Employee Info
      let y = 120;
      doc.font('Helvetica-Bold').fontSize(10).text('Employee Details', 40, y);
      y += 16;
      doc.font('Helvetica').fontSize(9.5);
      doc.text(`Name: ${data.employee.name} (${data.employee.employeeCode})`, 40, y);
      doc.text(`Designation: ${data.employee.designation}`, 310, y);
      y += 14;
      doc.text(`Department: ${data.employee.department ?? 'General'}`, 40, y);
      doc.text(`Branch: ${data.employee.branchName ?? 'All Branches'}`, 310, y);
      y += 18;

      // Attendance Summary
      doc.rect(40, y, 515, 36).fill('#f8fafc').stroke('#e2e8f0');
      doc.fillColor('#111111').font('Helvetica-Bold').fontSize(8.5);
      doc.text(
        `Days in Month: ${data.payslip.totalDaysInMonth}   |   Payable Days: ${data.payslip.payableDays}   |   Present: ${data.payslip.presentDays}   |   Absent: ${data.payslip.absentDays}   |   Paid Leave: ${data.payslip.paidLeaveDays}   |   Unpaid Leave: ${data.payslip.unpaidLeaveDays}   |   OT: ${data.payslip.overtimeMinutes} min`,
        50,
        y + 13,
        { width: 495 },
      );
      y += 50;

      // Earnings & Deductions Two-Column Table
      const colLeft = 40;
      const colRight = 305;
      const colWidth = 245;

      doc.rect(colLeft, y, colWidth, 20).fill('#f1f5f9');
      doc.rect(colRight, y, colWidth, 20).fill('#f1f5f9');
      doc.fillColor('#111111').font('Helvetica-Bold').fontSize(9.5);
      doc.text('Earnings', colLeft + 8, y + 6);
      doc.text('Amount', colLeft + colWidth - 88, y + 6, { width: 80, align: 'right' });
      doc.text('Deductions', colRight + 8, y + 6);
      doc.text('Amount', colRight + colWidth - 88, y + 6, { width: 80, align: 'right' });
      y += 26;

      const earningsRows: Array<[string, number]> = [
        ['Base Salary (Full)', data.payslip.baseSalaryPaisa],
        ['Allowances (Full)', data.payslip.allowancesPaisa],
        ['Prorated Salary & Allowances', data.payslip.proratedGrossPaisa],
        ['Overtime Pay', data.payslip.overtimePaisa],
        ['Bonus', data.payslip.bonusPaisa],
        ['Sales Commission', data.payslip.commissionPaisa],
      ];

      const deductionRows: Array<[string, number]> = [
        ['Tax Deduction', data.payslip.taxDeductionPaisa],
        ['Other Deductions', data.payslip.otherDeductionsPaisa],
        ['Salary Advance Recovery', data.payslip.advanceRecoveryPaisa],
      ];

      doc.font('Helvetica').fontSize(9);
      const maxRows = Math.max(earningsRows.length, deductionRows.length);
      for (let i = 0; i < maxRows; i++) {
        if (earningsRows[i]) {
          doc.text(earningsRows[i][0], colLeft + 8, y, { width: 145 });
          doc.text(fmt(earningsRows[i][1]), colLeft + colWidth - 95, y, {
            width: 87,
            align: 'right',
          });
        }
        if (deductionRows[i]) {
          doc.text(deductionRows[i][0], colRight + 8, y, { width: 145 });
          doc.text(fmt(deductionRows[i][1]), colRight + colWidth - 95, y, {
            width: 87,
            align: 'right',
          });
        }
        y += 16;
      }

      y += 6;
      doc.moveTo(40, y).lineTo(555, y).stroke('#cccccc');
      y += 10;

      doc.font('Helvetica-Bold').fontSize(9.5);
      doc.text('Total Earnings', colLeft + 8, y);
      doc.text(fmt(data.payslip.totalEarningsPaisa), colLeft + colWidth - 95, y, {
        width: 87,
        align: 'right',
      });
      doc.text('Total Deductions', colRight + 8, y);
      doc.text(fmt(data.payslip.totalDeductionsPaisa), colRight + colWidth - 95, y, {
        width: 87,
        align: 'right',
      });
      y += 28;

      // Net Pay Highlight Box
      doc.rect(40, y, 515, 38).fill('#ecfdf5').stroke('#10b981');
      doc.fillColor('#065f46').font('Helvetica-Bold').fontSize(13);
      doc.text('NET PAYABLE', 55, y + 12);
      doc.text(fmt(data.payslip.netPayPaisa), 350, y + 12, { width: 190, align: 'right' });

      y += 54;
      if (data.payslip.salesRevenuePaisa > 0 || data.payslip.grossProfitPaisa > 0) {
        doc.fillColor('#475569').font('Helvetica').fontSize(8.5);
        doc.text(
          `Commission Reference — Period Sales Revenue: ${fmt(data.payslip.salesRevenuePaisa)} | Gross Profit: ${fmt(data.payslip.grossProfitPaisa)}`,
          40,
          y,
        );
        y += 14;
      }
      if (data.payslip.notes) {
        doc.fillColor('#475569').font('Helvetica').fontSize(8.5).text(`Notes: ${data.payslip.notes}`, 40, y);
      }

      doc.end();
    });
  }
}
