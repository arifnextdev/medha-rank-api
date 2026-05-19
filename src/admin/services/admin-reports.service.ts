import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import * as fs from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';
import PDFDocument from 'pdfkit';

type ReportFormat = 'CSV' | 'XLSX' | 'PDF';

const EXT_MAP: Record<ReportFormat, string> = {
  CSV: 'csv',
  XLSX: 'xlsx',
  PDF: 'pdf',
};

const MIME_MAP: Record<ReportFormat, string> = {
  CSV: 'text/csv',
  XLSX: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  PDF: 'application/pdf',
};

@Injectable()
export class AdminReportsService {
  private readonly logger = new Logger(AdminReportsService.name);
  private readonly storagePath = path.join(process.cwd(), 'storage', 'reports');

  constructor(private readonly prisma: PrismaService) {
    if (!fs.existsSync(this.storagePath)) {
      fs.mkdirSync(this.storagePath, { recursive: true });
    }
  }

  private get db(): any {
    return this.prisma as any;
  }

  async createReport(adminId: string, dto: {
    type: string;
    format: ReportFormat;
    filters?: any;
    columns?: string[];
  }) {
    const report = await this.db.report.create({
      data: {
        type: dto.type,
        format: dto.format,
        filters: dto.filters as any,
        columns: dto.columns ?? [],
        status: 'PENDING',
        createdBy: adminId,
      },
    });

    // Run generation asynchronously
    this.processReport(report.id).catch(err => {
      this.logger.error(`Report ${report.id} failed: ${err.message}`);
    });

    return { jobId: report.id, status: 'PENDING', estimatedRows: 0 };
  }

  private async processReport(reportId: string) {
    const report = await this.db.report.findUnique({ where: { id: reportId } });
    if (!report) return;

    // Mark as running
    await this.db.report.update({
      where: { id: reportId },
      data: { status: 'RUNNING' },
    });

    try {
      const data = await this.fetchData(report.type, report.filters);
      const format: ReportFormat = report.format as ReportFormat;
      const ext = EXT_MAP[format] ?? 'csv';
      const fileName = `${report.type.toLowerCase()}_${reportId}_${Date.now()}.${ext}`;
      const filePath = path.join(this.storagePath, fileName);

      let fileSize = 0;

      if (format === 'CSV') {
        const csv = this.convertToCsv(data);
        fs.writeFileSync(filePath, csv);
        fileSize = csv.length;

      } else if (format === 'XLSX') {
        const ws = XLSX.utils.json_to_sheet(this.sanitizeForExcel(data));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, report.type);
        const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        fs.writeFileSync(filePath, buffer);
        fileSize = buffer.length;

      } else if (format === 'PDF') {
        fileSize = await this.generatePdf(filePath, report.type, data);
      }

      const downloadKey = `storage/reports/${fileName}`;

      await this.db.report.update({
        where: { id: reportId },
        data: {
          status: 'READY',
          downloadKey,
          rowCount: data.length,
          fileSize,
          completedAt: new Date(),
        },
      });

      this.logger.log(`Report ${reportId} [${format}] ready — ${data.length} rows`);

    } catch (error) {
      this.logger.error(`Report ${reportId} failed: ${error.message}`, error.stack);
      await this.db.report.update({
        where: { id: reportId },
        data: {
          status: 'FAILED',
          errorMessage: error.message,
        },
      });
    }
  }

  /** Generate a simple tabular PDF and return file size */
  private generatePdf(filePath: string, title: string, data: any[]): Promise<number> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4', layout: 'landscape' });
      const chunks: Buffer[] = [];

      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => {
        const buffer = Buffer.concat(chunks);
        fs.writeFileSync(filePath, buffer);
        resolve(buffer.length);
      });
      doc.on('error', reject);

      // Title
      doc.fontSize(16).font('Helvetica-Bold').text(`${title} Export`, { align: 'center' });
      doc.fontSize(9).font('Helvetica').fillColor('#888888')
        .text(`Generated: ${new Date().toISOString()}`, { align: 'center' });
      doc.moveDown(1.5);

      if (data.length === 0) {
        doc.fontSize(11).fillColor('#000000').text('No data available for this report.');
        doc.end();
        return;
      }

      const headers = Object.keys(data[0]);
      const colWidth = Math.max(60, Math.floor((doc.page.width - 80) / Math.min(headers.length, 10)));
      const visibleHeaders = headers.slice(0, 10); // limit columns for readability

      // Table header
      let x = 40;
      const headerY = doc.y;
      doc.fontSize(8).font('Helvetica-Bold').fillColor('#ffffff');
      visibleHeaders.forEach((h) => {
        doc.rect(x, headerY, colWidth, 18).fill('#3b82f6');
        doc.fillColor('#ffffff').text(h.toUpperCase(), x + 3, headerY + 4, { width: colWidth - 6, ellipsis: true });
        x += colWidth;
      });
      doc.moveDown(0.1);

      // Table rows
      data.slice(0, 200).forEach((row, i) => { // limit to 200 rows for PDF
        const rowY = headerY + 20 + i * 16;
        if (rowY > doc.page.height - 60) return; // skip overflow

        x = 40;
        const bg = i % 2 === 0 ? '#f8fafc' : '#ffffff';
        doc.rect(40, rowY, colWidth * visibleHeaders.length, 15).fill(bg);

        doc.fontSize(7).font('Helvetica').fillColor('#1e293b');
        visibleHeaders.forEach((h) => {
          const val = row[h];
          let display = '';
          if (val instanceof Date) display = val.toISOString().substring(0, 10);
          else if (val === null || val === undefined) display = '';
          else if (typeof val === 'object') display = JSON.stringify(val).slice(0, 30);
          else display = String(val);

          doc.text(display, x + 3, rowY + 3, { width: colWidth - 6, ellipsis: true });
          x += colWidth;
        });
      });

      if (data.length > 200) {
        doc.moveDown(2).fontSize(9).fillColor('#666666')
          .text(`Note: PDF limited to 200 rows. Download CSV or XLSX for the full ${data.length} rows.`);
      }

      doc.end();
    });
  }

  private async fetchData(type: string, filters: any) {
    const range = filters?.range || 'all';
    let from: Date | undefined;

    if (range !== 'all') {
      from = new Date();
      if (range === '24h') from.setHours(from.getHours() - 24);
      else if (range === '7d') from.setDate(from.getDate() - 7);
      else if (range === '30d') from.setDate(from.getDate() - 30);
      else if (range === '90d') from.setDate(from.getDate() - 90);
    }

    const where = from ? { createdAt: { gte: from } } : {};

    switch (type) {
      case 'USERS':
        return this.prisma.user.findMany({ where, take: 1000, select: {
          id: true, email: true, name: true, status: true,
          isEmailVerified: true, createdAt: true, lastLoginAt: true,
        }});
      case 'PAYMENTS':
        return this.prisma.payment.findMany({ where, take: 1000 });
      case 'SUBSCRIPTIONS':
        return this.prisma.subscription.findMany({ where, take: 1000 });
      case 'AUDIT_LOGS':
        return this.prisma.auditLog.findMany({ where, take: 1000 });
      default:
        return [];
    }
  }

  private convertToCsv(data: any[]): string {
    if (data.length === 0) return '';
    const headers = Object.keys(data[0]);
    const rows = data.map(obj =>
      headers.map(header => {
        const val = obj[header];
        if (val instanceof Date) return val.toISOString();
        if (val === null || val === undefined) return '';
        if (typeof val === 'object') return JSON.stringify(val).replace(/"/g, '""');
        return String(val).replace(/"/g, '""');
      }).map(v => `"${v}"`).join(',')
    );
    return [headers.join(','), ...rows].join('\n');
  }

  private sanitizeForExcel(data: any[]): any[] {
    return data.map(row => {
      const clean: Record<string, any> = {};
      for (const [k, v] of Object.entries(row)) {
        if (v instanceof Date) clean[k] = v.toISOString();
        else if (v === null || v === undefined) clean[k] = '';
        else if (typeof v === 'object') clean[k] = JSON.stringify(v);
        else clean[k] = v;
      }
      return clean;
    });
  }

  /** Returns MIME type for download endpoint */
  getMimeType(format: string): string {
    return MIME_MAP[format as ReportFormat] ?? 'application/octet-stream';
  }

  async getStats(adminId: string, isSuperAdmin: boolean, range?: string) {
    let from: Date | undefined;
    
    if (range && range !== 'all') {
      from = new Date();
      if (range === '24h') from.setHours(from.getHours() - 24);
      else if (range === '7d') from.setDate(from.getDate() - 7);
      else if (range === '30d') from.setDate(from.getDate() - 30);
      else if (range === '90d') from.setDate(from.getDate() - 90);
    }

    const where: any = {
      ...(isSuperAdmin ? {} : { createdBy: adminId }),
      ...(from ? { createdAt: { gte: from } } : {}),
    };

    const [total, pending, running, ready, failed] = await this.prisma.$transaction([
      this.db.report.count({ where }),
      this.db.report.count({ where: { ...where, status: 'PENDING' } }),
      this.db.report.count({ where: { ...where, status: 'RUNNING' } }),
      this.db.report.count({ where: { ...where, status: 'READY' } }),
      this.db.report.count({ where: { ...where, status: 'FAILED' } }),
    ]);

    let successRate = 0;
    const completedOrFailed = ready + failed;
    if (completedOrFailed > 0) {
      successRate = Math.round((ready / completedOrFailed) * 100);
    }

    return {
      total,
      pending: pending + running, // Combine pending and running as "pending jobs" for the UI
      failed,
      successRate,
    };
  }

  async findAll(
    adminId: string,
    isSuperAdmin: boolean,
    query: { status?: string; type?: string; page?: string; limit?: string }
  ) {
    const pageNum = parseInt(query.page ?? '1', 10) || 1;
    const limitNum = parseInt(query.limit ?? '10', 10) || 10;
    const skip = (pageNum - 1) * limitNum;

    const where: any = {
      ...(isSuperAdmin ? {} : { createdBy: adminId }),
      ...(query.status && query.status !== 'all' ? { status: query.status as any } : {}),
      ...(query.type && query.type !== 'all' ? { type: query.type } : {}),
    };

    const [data, total] = await this.prisma.$transaction([
      this.db.report.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limitNum,
      }),
      this.db.report.count({ where }),
    ]);

    return {
      data,
      meta: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    };
  }

  async findOne(id: string, adminId: string, isSuperAdmin: boolean) {
    const report = await this.db.report.findUnique({ where: { id } });
    if (!report) throw new NotFoundException('Report not found');
    if (!isSuperAdmin && report.createdBy !== adminId) throw new NotFoundException('Report not found');
    return report;
  }

  async deleteReport(id: string, adminId: string, isSuperAdmin: boolean) {
    const report = await this.findOne(id, adminId, isSuperAdmin);
    if (report.downloadKey) {
      const filePath = path.join(process.cwd(), report.downloadKey);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
    await this.db.report.delete({ where: { id } });
    return { message: 'Report deleted' };
  }
}
