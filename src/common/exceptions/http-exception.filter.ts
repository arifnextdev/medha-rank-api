import { ExceptionFilter, Catch, ArgumentsHost, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Request, Response } from 'express';
import { Prisma } from '../../generated/prisma/client';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request & { correlationId?: string }>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'server/internal_error';
    let message = 'Internal server error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
        code = `http/${status}`;
      } else if (typeof body === 'object' && body !== null) {
        message = (body as Record<string, string>).message || exception.message;
        code = (body as Record<string, string>).code || `http/${status}`;
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2002': status = HttpStatus.CONFLICT;    code = 'db/duplicate_entry';  message = 'Unique constraint violation'; break;
        case 'P2025': status = HttpStatus.NOT_FOUND;   code = 'db/record_not_found'; message = 'Record not found'; break;
        case 'P2003': status = HttpStatus.BAD_REQUEST; code = 'db/fk_constraint';    message = 'Foreign key constraint violation'; break;
        default:      status = HttpStatus.BAD_REQUEST; code = 'db/error';            message = 'Database error'; break;
      }
    } else if (exception instanceof Prisma.PrismaClientValidationError) {
      status = HttpStatus.BAD_REQUEST;
      code = 'db/validation';
      message = 'Invalid data provided';
    }

    this.logger.error(
      { requestId: request.correlationId, method: request.method, url: request.url, status },
      exception instanceof Error ? exception.stack : String(exception),
    );

    response.status(status).json({
      data: null,
      error: {
        code,
        message,
        ...(process.env.NODE_ENV === 'development' && exception instanceof Error ? { details: exception.stack } : {}),
      },
      requestId: request.correlationId ?? '',
    });
  }
}
