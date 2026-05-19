import { Injectable, NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { Response, Request } from 'express';

export interface ApiResponse<T> {
  data: T | null;
  meta?: { page?: number; pageSize?: number; total?: number; hasMore?: boolean; cursor?: string };
  error?: { code: string; message: string; details?: unknown };
  requestId: string;
}

@Injectable()
export class ResponseTransformInterceptor<T> implements NestInterceptor<T, unknown> {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const ctx = context.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { correlationId?: string }>();

    if (res.getHeader('Content-Type')?.toString().includes('stream')) {
      return next.handle();
    }

    return next.handle().pipe(
      map((data) => {
        const requestId = req.correlationId ?? '';

        if (data && typeof data === 'object' && 'data' in data && 'requestId' in data) {
          return data; // Already envelope-shaped
        }

        if (data && typeof data === 'object' && 'status' in data) {
          const { status, message, data: inner, meta, ...rest } = data as {
            status: boolean; message?: string; data?: unknown; meta?: unknown; [k: string]: unknown;
          };
          void status;
          void message;
          return {
            data: inner !== undefined ? inner : (Object.keys(rest).length ? rest : null),
            ...(meta ? { meta } : {}),
            requestId,
          };
        }

        return { data: data ?? null, requestId };
      }),
    );
  }
}
